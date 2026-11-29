"""Design search: screen cheaply, simulate what survives, then refine.

A full 150 s simulation costs tens of seconds, so a brute-force grid over six
variables is out of reach.  What makes the search practical is that the binding
constraints -- does it float, is B above G, are the natural periods clear of the
wave band -- are all *hydrostatic*, and hydrostatics is essentially free.  So every
candidate is screened first, and only the survivors are ever simulated.
"""

from __future__ import annotations

import math
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass, field, replace

import numpy as np

from .body import Body, Design
from .components import FOAM_STEP, FoamStack
from .hydrostatics import Hydrostatics, solve_equilibrium, trim_ballast, wind_heel
from .metrics import CameraMetrics, camera_metrics
from .morison import Environment
from .sim import simulate
from .waves import WaveField


@dataclass
class Criteria:
    """What counts as an acceptable design."""

    tp: float = 1.4  # peak wave period of the design condition
    gm_min: float = 0.05  # m
    period_ratio: float = 2.0  # natural periods must be >= this times Tp
    # A metre, not a hand's width.  The rod displaces nothing, so a design with
    # little clearance is one the surface is about to climb: past the pipe there is
    # nothing left to stop it until the camera itself goes under, and a waterline on
    # the camera is not a design.  One metre is also what the hardware gives -- a
    # 114 cm rod puts the lens 1.5 m up -- so it costs nothing to insist on.
    camera_clearance_min: float = 1.0  # m of the camera above still water
    #: Which member the surface may cross.  The rod is *not* in this tuple and
    #: cannot be: with zero displacement it can never carry a floating waterline.
    waterline_on: tuple[str, ...] | None = ("pipe",)
    max_draft: float = 2.0  # m, so the thing is still launchable
    max_mass: float = 8.0  # kg
    #: Metres the top of the highest foam run must sit *below* still water, or None.
    #: Chop that reaches the foam swaps the pipe's small waterplane for the discs'
    #: large one, and the heave period collapses with it.
    foam_depth_min: float | None = None
    #: Metres the top of the pipe -- the bottom of the rod -- must sit *above* still
    #: water, or None.  A rod that never gets wet keeps the mass it was weighed at.
    rod_clearance_min: float | None = None
    #: kg that can be added at the camera -- the worst place for it, since it both
    #: sinks the buoy and lifts G -- with the surface still on the pipe and GM still
    #: positive, or None.  Above the waterline only the pipe can float anything (the
    #: rod displaces nothing), so this is a floor on sealed pipe above the water:
    #: unmodelled hardware, an undersize disc or a soaked edge all spend it.
    reserve_mass: float | None = None
    #: Static heel limit, degrees, in a steady beam wind of ``heel_wind`` m/s, or None.
    heel_max_deg: float | None = None
    heel_wind: float = 6.0

    def check(self, body: Body, hyd: Hydrostatics) -> list[str]:
        """Constraint violations, as readable strings.  Empty means feasible."""
        v: list[str] = []
        if not hyd.floats:
            return [hyd.note or "does not float"]
        if hyd.gm < self.gm_min:
            v.append(f"GM {hyd.gm * 100:.1f} cm < {self.gm_min * 100:.0f} cm")
        if not math.isfinite(hyd.t_heave) or hyd.t_heave < self.period_ratio * self.tp:
            v.append(f"T_heave {hyd.t_heave:.2f} s < {self.period_ratio:g}*Tp")
        if not math.isfinite(hyd.t_pitch) or hyd.t_pitch < self.period_ratio * self.tp:
            v.append(f"T_pitch {hyd.t_pitch:.2f} s < {self.period_ratio:g}*Tp")
        if hyd.camera_height < self.camera_clearance_min:
            v.append(f"camera only {hyd.camera_height * 100:.0f} cm above water")
        if self.waterline_on and hyd.waterline_component not in self.waterline_on:
            v.append(f"waterline on the {hyd.waterline_component}, not {'/'.join(self.waterline_on)}")
        if hyd.draft > self.max_draft:
            v.append(f"draft {hyd.draft:.2f} m > {self.max_draft:.2f} m")
        if hyd.mass_struct > self.max_mass:
            v.append(f"mass {hyd.mass_struct:.2f} kg > {self.max_mass:.2f} kg")
        foam_top = hyd.freeboard.get("foam")
        if self.foam_depth_min is not None and foam_top is not None and -foam_top < self.foam_depth_min:
            v.append(f"foam top only {-foam_top * 100:.1f} cm below water < {self.foam_depth_min * 100:.0f} cm")
        if self.reserve_mass is not None:
            d = body.design
            loaded = d.with_(camera=replace(d.camera, mass=d.camera.mass + self.reserve_mass))
            h2 = solve_equilibrium(Body(loaded))
            if not h2.floats or h2.waterline_component != "pipe" or h2.gm <= 0:
                where = h2.waterline_component if h2.floats else "nothing"
                v.append(f"+{self.reserve_mass * 1e3:.0f} g drowns it (waterline on the {where})")
        if self.heel_max_deg is not None:
            heel = wind_heel(body, hyd, self.heel_wind)
            if not math.isfinite(heel) or heel > self.heel_max_deg:
                v.append(f"heel {heel:.1f} deg at {self.heel_wind:g} m/s > {self.heel_max_deg:g} deg")
        pipe_top = hyd.freeboard.get("pipe")
        if self.rod_clearance_min is not None and pipe_top is not None and pipe_top < self.rod_clearance_min:
            v.append(f"rod bottom only {pipe_top * 100:.1f} cm above water < {self.rod_clearance_min * 100:.0f} cm")
        return v


@dataclass
class Weights:
    """Objective weights, matching the stated priorities: motion first, then size."""

    tilt: float = 1.0  # per deg RMS
    tilt_rate: float = 0.10  # per deg/s RMS
    sway: float = 0.08  # per cm RMS
    mass: float = 0.15  # per kg
    length: float = 0.40  # per m of overall length

    def score(self, m: CameraMetrics, hyd: Hydrostatics, total_len: float) -> float:
        return (
            self.tilt * m.tilt_rms_deg
            + self.tilt_rate * m.tilt_rate_rms_dps
            + self.sway * m.sway_rms_cm
            + self.mass * hyd.mass_struct
            + self.length * total_len
        )


@dataclass
class Candidate:
    design: Design
    hyd: Hydrostatics | None = None
    metrics: CameraMetrics | None = None
    violations: list[str] = field(default_factory=list)
    score: float = float("inf")
    total_len: float = 0.0

    @property
    def feasible(self) -> bool:
        return not self.violations

    def row(self) -> dict:
        d = self.design
        r = {
            "ballast_kg": d.m_ballast,
            "pipe_len_m": d.pipe_len,
            "pipe_d_mm": d.pipe_d * 1e3,
            "pipe_flooded": d.pipe_flooded,
            "foam_h_m": d.foam_h,
            "foam_d_mm": d.foam_d * 1e3,
            "rod_len_m": d.rod_len,
            "feasible": self.feasible,
            "score": self.score,
        }
        if self.hyd and self.hyd.floats:
            r.update(
                draft_m=self.hyd.draft,
                gm_cm=self.hyd.gm * 100,
                t_heave_s=self.hyd.t_heave,
                t_pitch_s=self.hyd.t_pitch,
                mass_kg=self.hyd.mass_struct,
                waterline=self.hyd.waterline_component,
            )
        if self.metrics:
            r.update(
                tilt_rms_deg=self.metrics.tilt_rms_deg,
                tilt_peak_deg=self.metrics.tilt_peak_deg,
                tilt_rate_rms_dps=self.metrics.tilt_rate_rms_dps,
                sway_rms_cm=self.metrics.sway_rms_cm,
                f_tilt_peak_hz=self.metrics.f_tilt_peak,
            )
        r["violations"] = "; ".join(self.violations)
        return r


#: The free variables, with the ranges the searches sweep over.
VARIABLES: dict[str, tuple[float, float, str]] = {
    "m_ballast": (0.2, 4.0, "ballast mass, kg"),
    "pipe_len": (0.3, 1.8, "pipe length, m"),
    "pipe_d": (0.032, 0.063, "pipe outer diameter, m"),
    "foam_h": (0.05, 0.50, "foam height, m"),
    "foam_d": (0.070, 0.160, "foam diameter, m"),  # must clear the pipe it is drilled over
    "rod_len": (0.10, 1.50, "rod length, m"),
}

#: The same design space, but with ballast trimmed to place the waterline instead
#: of sampled independently.  ``wl_fraction`` is where along the piercing member
#: the surface should sit, 0 at its bottom and 1 at its top.  That member is the
#: pipe: the rod displaces nothing, so it can never be the one the surface crosses.
TRIM_VARIABLES: dict[str, tuple[float, float, str]] = {
    "pipe_len": (0.3, 1.8, "pipe length, m"),
    "pipe_d": (0.032, 0.063, "pipe outer diameter, m"),
    "foam_h": (0.05, 0.50, "foam height, m"),
    "foam_d": (0.070, 0.160, "foam diameter, m"),  # must clear the pipe it is drilled over
    "rod_len": (0.20, 1.50, "rod length, m"),
    "wl_fraction": (0.15, 0.80, "waterline position along the pipe, 0-1"),
    # Where the discs sit, as a fraction of the room they have on the pipe: 0 at the
    # keel end, 1 butted against the top.  A fraction and not a length because
    # ``pipe_len`` is swept alongside it, so metres would mean a different thing in
    # every sample and most of them would fall off the end of the tube.
    #
    # The solver could not express this at all until the rod stopped displacing, and
    # did not have to: the rod was a second surface-piercing member, so designs with
    # the foam butted against the pipe top -- the only place ``foam_h`` can put it --
    # could still be trimmed to a waterline.  They cannot now.  Above the discs there
    # is only rod, the rod displaces nothing, and a sampled space that cannot move the
    # discs off the pipe top is a space in which almost nothing floats where it should:
    # 711 of 800 samples could not be trimmed to any waterline at all, and none of the
    # rest was feasible.  Which is findings §1 arriving as a hard constraint rather
    # than as advice -- where the foam sits was always the whole design.
    "foam_at": (0.0, 1.0, "disc position, fraction of the room on the pipe, 0-1"),
}


def total_length(design: Design) -> float:
    return Body(design).s_top


def build_design(base: Design, params: dict, trim_component: str = "pipe") -> Design | None:
    """Turn a dict of search variables into a Design.

    ``wl_fraction`` is the switch: when present, ballast mass is not a free
    variable but is solved for, so that the waterline lands where asked.  That
    turns the knife-edge feasible set of a surface-piercing spar into a solid
    region the sampler can actually find.  Returns ``None`` when no ballast works.
    """
    p = dict(params)
    frac = p.pop("wl_fraction", None)
    at = p.pop("foam_at", None)
    design = base.with_(**p)
    if at is not None:
        design = _place_foam(design, float(at))
    if frac is None:
        return design
    m = trim_ballast(design, trim_component, float(frac))
    if m is None:
        return None
    return design.with_(m_ballast=m)


def _place_foam(design: Design, at_fraction: float) -> Design:
    """Turn the swept ``foam_h``/``foam_d`` into one placed run of discs.

    The shorthand always butts the discs against the top of the pipe; this puts the
    same amount of foam somewhere along it instead.  ``at_fraction`` is scaled by the
    room the stack actually has -- ``pipe_len - height`` -- so every value in [0, 1]
    lands a stack that fits, with 1 reproducing the shorthand exactly.

    ``foam_h``/``foam_d`` are left in place beside the stack that overrides them, the
    way the presets do it, so a design stripped of its stacks still carries the same
    amount of foam.
    """
    n = max(int(round(design.foam_h / FOAM_STEP)), 0)
    height = n * FOAM_STEP
    room = max(design.pipe_len - height, 0.0)
    if n == 0 or room <= 0:
        return design  # nothing to place, or it fills the tube: the shorthand will do
    at = min(max(at_fraction, 0.0), 1.0) * room
    return design.with_(foam_stacks=(FoamStack(at=at, d=design.foam_d, n=n),))


def foam_at_of(design: Design) -> float:
    """``foam_at`` read back off a design, the inverse of :func:`_place_foam`."""
    if not design.foam_stacks:
        return 1.0  # the shorthand is the stack butted against the pipe top
    st = design.foam_stacks[0]
    room = max(design.pipe_len - st.n * FOAM_STEP, 0.0)
    return min(max(st.at / room, 0.0), 1.0) if room > 0 else 1.0


def screen(design: Design, criteria: Criteria) -> Candidate:
    """Hydrostatics only -- no simulation.  Cheap enough to run on every grid point."""
    try:
        body = Body(design)
        hyd = solve_equilibrium(body)
    except Exception as exc:  # pragma: no cover - guards silly geometry
        return Candidate(design=design, violations=[f"invalid geometry: {exc}"])
    return Candidate(
        design=design,
        hyd=hyd,
        violations=criteria.check(body, hyd),
        total_len=body.s_top,
    )


def evaluate(
    design: Design,
    wave: WaveField,
    criteria: Criteria,
    weights: Weights | None = None,
    t_end: float = 90.0,
    t_start: float = 25.0,
    dt: float = 0.005,
    wind_speed: float = 0.0,
    force: bool = False,
) -> Candidate:
    """Screen, then simulate if the design survives (or if ``force``)."""
    weights = weights or Weights()
    cand = screen(design, criteria)
    if cand.violations and not force:
        return cand
    if cand.hyd is None or not cand.hyd.floats:
        return cand
    body = Body(design)
    res = simulate(body, Environment(wave, wind_speed=wind_speed), t_end=t_end, dt=dt, t_start=t_start)
    cand.metrics = camera_metrics(res)
    cand.score = weights.score(cand.metrics, cand.hyd, cand.total_len)
    if cand.violations:
        cand.score += 1e3  # keep infeasible points rankable but never preferred
    return cand


# -- parallel driver ---------------------------------------------------------


_JOB: dict = {}


def _init(wave, criteria, weights, sim_kw):
    _JOB.update(wave=wave, criteria=criteria, weights=weights, sim_kw=sim_kw)


def _work(design: Design) -> Candidate:
    c = evaluate(design, _JOB["wave"], _JOB["criteria"], _JOB["weights"], **_JOB["sim_kw"])
    c.metrics = c.metrics if c.metrics is None else _strip(c.metrics)
    return c


def _strip(m: CameraMetrics) -> CameraMetrics:
    m.spectra = {}  # spectra do not survive pickling cheaply and are not needed here
    return m


def evaluate_many(
    designs: list[Design],
    wave: WaveField,
    criteria: Criteria,
    weights: Weights | None = None,
    workers: int | None = None,
    progress=None,
    **sim_kw,
) -> list[Candidate]:
    """Screen everything, then simulate the survivors, in parallel where possible."""
    weights = weights or Weights()
    screened = [screen(d, criteria) for d in designs]
    todo = [i for i, c in enumerate(screened) if c.feasible and c.hyd and c.hyd.floats]
    if progress:
        progress(0, len(todo), "screened %d/%d feasible" % (len(todo), len(designs)))
    if not todo:
        return screened

    if workers == 1 or len(todo) == 1:
        for n, i in enumerate(todo):
            screened[i] = evaluate(designs[i], wave, criteria, weights, **sim_kw)
            if progress:
                progress(n + 1, len(todo), "")
    else:
        with ProcessPoolExecutor(
            max_workers=workers, initializer=_init, initargs=(wave, criteria, weights, sim_kw)
        ) as ex:
            futures = {ex.submit(_work, designs[i]): i for i in todo}
            done = 0
            from concurrent.futures import as_completed

            for fut in as_completed(futures):
                i = futures[fut]
                screened[i] = fut.result()
                done += 1
                if progress:
                    progress(done, len(todo), "")
    return screened


# -- grid sweep --------------------------------------------------------------


@dataclass
class SweepResult:
    var_names: list[str]
    axes: list[np.ndarray]
    candidates: list[Candidate]
    shape: tuple[int, ...]

    def field(self, key: str) -> np.ndarray:
        """A grid of one quantity, NaN where it does not exist.

        Deliberately *not* gated on feasibility: the hydrostatic quantities are
        defined wherever the design floats, and seeing how ``T_heave`` varies
        across a grid on which nothing qualifies is exactly how you work out which
        way to push.  Infeasibility is shown by the hatching instead.
        """
        out = np.full(self.shape, np.nan)
        flat = out.reshape(-1)
        for i, c in enumerate(self.candidates):
            row = c.row()
            val = row.get(key)
            if val is not None and isinstance(val, (int, float)) and not isinstance(val, bool):
                flat[i] = val
        return out

    def violation_counts(self) -> list[tuple[str, int]]:
        """Which constraint bites, and how often -- the answer when nothing is feasible."""
        from collections import Counter

        counter: Counter[str] = Counter()
        for c in self.candidates:
            for v in c.violations:
                # Strip the numbers so "T_heave 1.05 s < 2*Tp" groups with its siblings.
                key = v.split(" ")[0]
                if key in ("sinks:", "no"):
                    key = "does not float"
                elif key == "waterline":
                    key = f"waterline on the {v.split('the ')[1].split(',')[0]}"
                counter[key] += 1
        return counter.most_common()

    def feasible_mask(self) -> np.ndarray:
        out = np.zeros(self.shape, dtype=bool)
        out.reshape(-1)[:] = [c.feasible for c in self.candidates]
        return out

    def best(self) -> Candidate | None:
        ok = [c for c in self.candidates if c.feasible and c.metrics]
        return min(ok, key=lambda c: c.score) if ok else None


def grid_sweep(
    base: Design,
    wave: WaveField,
    variables: dict[str, np.ndarray],
    criteria: Criteria,
    weights: Weights | None = None,
    workers: int | None = None,
    progress=None,
    **sim_kw,
) -> SweepResult:
    """Cartesian sweep over one or two (or more) named design variables."""
    names = list(variables)
    axes = [np.asarray(variables[n], dtype=float) for n in names]
    mesh = np.meshgrid(*axes, indexing="ij")
    shape = mesh[0].shape
    trim_component = sim_kw.pop("trim_component", "pipe")
    designs = []
    for idx in range(mesh[0].size):
        kw = {n: float(m.reshape(-1)[idx]) for n, m in zip(names, mesh)}
        d = build_design(base, kw, trim_component)
        designs.append(d if d is not None else base.with_(foam_d=1e-3))  # placeholder, will fail screening
    cands = evaluate_many(designs, wave, criteria, weights, workers, progress, **sim_kw)
    return SweepResult(names, axes, cands, shape)


# -- global search + local refine -------------------------------------------


def latin_hypercube(n: int, bounds: dict[str, tuple[float, float]], seed: int = 3) -> list[dict]:
    """Stratified sample: one point per stratum per variable, shuffled independently."""
    rng = np.random.default_rng(seed)
    keys = list(bounds)
    cols = []
    for _ in keys:
        strata = (np.arange(n) + rng.uniform(size=n)) / n
        rng.shuffle(strata)
        cols.append(strata)
    out = []
    for i in range(n):
        out.append({k: lo + (hi - lo) * cols[j][i] for j, (k, (lo, hi)) in enumerate(bounds.items())})
    return out


def solve(
    base: Design,
    wave: WaveField,
    criteria: Criteria,
    weights: Weights | None = None,
    bounds: dict[str, tuple[float, float]] | None = None,
    n_sample: int = 600,
    n_simulate: int = 48,
    refine: bool = True,
    trim: bool = True,
    trim_component: str = "pipe",
    workers: int | None = None,
    progress=None,
    t_end: float = 70.0,
    t_start: float = 20.0,
    refine_t_end: float = 80.0,
    minimize: str = "score",
) -> tuple[Candidate, list[Candidate]]:
    """Find the smallest/lightest design that meets the criteria.

    Three stages: a Latin-hypercube sample screened on hydrostatics alone, a
    simulation of the most promising survivors, then a Nelder-Mead polish of the
    best one.  ``minimize`` selects the pre-simulation ranking -- ``"mass"`` or
    ``"length"`` to bias the shortlist towards small designs, ``"score"`` to spread
    it evenly over the feasible set.
    """
    weights = weights or Weights()
    if bounds is None:
        table = TRIM_VARIABLES if trim else VARIABLES
        bounds = {k: (v[0], v[1]) for k, v in table.items()}
    samples = latin_hypercube(n_sample, bounds)
    designs = [d for d in (build_design(base, s, trim_component) for s in samples) if d is not None]
    if progress and len(designs) < n_sample:
        progress(0, 0, f"{n_sample - len(designs)}/{n_sample} samples could not be trimmed to a waterline")

    screened = [screen(d, criteria) for d in designs]
    feasible = [c for c in screened if c.feasible]
    if progress:
        progress(0, 0, f"{len(feasible)}/{n_sample} sampled designs are hydrostatically feasible")
    if not feasible:
        raise RuntimeError(
            "no feasible design in the sampled space -- relax the criteria "
            "(period_ratio, waterline_on) or widen the bounds"
        )

    # Shortlist: cheapest by the requested proxy, so the simulations are spent on
    # the small end of the feasible set, which is where the answer is wanted.
    if minimize == "mass":
        key = lambda c: c.hyd.mass_struct
    elif minimize == "length":
        key = lambda c: c.total_len
    else:
        key = lambda c: 0.15 * c.hyd.mass_struct + 0.40 * c.total_len
    feasible.sort(key=key)
    shortlist = feasible[: max(1, n_simulate)]

    sims = evaluate_many(
        [c.design for c in shortlist], wave, criteria, weights, workers, progress,
        t_end=t_end, t_start=t_start,
    )
    ranked = sorted([c for c in sims if c.metrics], key=lambda c: c.score)
    if not ranked:
        raise RuntimeError("every shortlisted design failed to simulate")
    best = ranked[0]

    if refine:
        best = _refine(
            best, wave, criteria, weights, bounds, t_end=refine_t_end,
            progress=progress, base=base, trim=trim, trim_component=trim_component,
        )
        ranked = sorted(ranked + [best], key=lambda c: c.score)
    return ranked[0], ranked


def _refine(
    seed: Candidate,
    wave: WaveField,
    criteria: Criteria,
    weights: Weights,
    bounds: dict[str, tuple[float, float]],
    t_end: float = 80.0,
    progress=None,
    base: Design | None = None,
    trim: bool = True,
    trim_component: str = "pipe",
) -> Candidate:
    """Nelder-Mead polish around the best grid point, in normalised coordinates."""
    from scipy.optimize import minimize as sp_minimize

    base = base or seed.design
    keys = list(bounds)
    lo = np.array([bounds[k][0] for k in keys])
    hi = np.array([bounds[k][1] for k in keys])
    seed_hyd = seed.hyd
    x0 = []
    for k in keys:
        if k == "wl_fraction":
            body = Body(seed.design)
            span = body.component_span(trim_component)
            if span is None:
                x0.append(0.5)
            else:
                lo, hi = span
                x0.append((seed_hyd.draft - lo) / (hi - lo) if hi > lo else 0.5)
        elif k == "foam_at":
            x0.append(foam_at_of(seed.design))
        else:
            x0.append(getattr(seed.design, k))
    u0 = np.clip((np.array(x0) - lo) / (hi - lo), 0.0, 1.0)
    calls = {"n": 0}

    def unpack(u):
        x = lo + np.clip(u, 0.0, 1.0) * (hi - lo)
        return build_design(seed.design, {k: float(v) for k, v in zip(keys, x)}, trim_component)

    def obj(u):
        calls["n"] += 1
        d = unpack(u)
        if d is None:
            return 1e6
        c = evaluate(d, wave, criteria, weights, t_end=t_end, t_start=0.3 * t_end)
        penalty = 1e3 * len(c.violations)
        if progress and calls["n"] % 5 == 0:
            progress(calls["n"], 0, f"refine call {calls['n']}, score {c.score:.3f}")
        return (c.score if math.isfinite(c.score) else 1e6) + penalty

    # Nelder-Mead is serial, so every extra evaluation is wall-clock the grid stage
    # does not pay: the grid runs 12-wide. Keep the polish short.
    res = sp_minimize(obj, u0, method="Nelder-Mead", options={"maxfev": 45, "xatol": 0.015, "fatol": 0.01})
    final = unpack(res.x)
    if final is None:
        return seed
    best = evaluate(final, wave, criteria, weights, t_end=t_end, t_start=0.3 * t_end)
    return best if best.feasible and best.score < seed.score else seed
