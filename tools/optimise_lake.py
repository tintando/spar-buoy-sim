"""Optimise the lake buoy: foam discs and rod on fixed hardware, lens at 1.00 m.

The hardware is what is actually on the bench:

* a 2.5 kg steel ball,
* 25 x 1.5 mm PVC pipe, at most 1.80 m, flooded up to the top of the foam and
  sealed (air-filled) above it,
* 3 cm XPS discs -- their count, diameter and position are the design,
* a stick of at least 23 cm that weighs 126 g at any length and is never counted on
  for buoyancy (it soaks), and which must stay clear of the water so it stays 126 g,
* a 204 g, 12 cm camera whose optical centre is 10 cm above its bottom.

Free: the disc count ``n``, their diameter ``d``, where the stack starts up the pipe
``at``, and ``rod_len``.  The pipe length is not free: for every candidate it is
bisected so that the lens sits 1.00 m above still water, and a candidate that needs
more than 1.80 m of pipe for that is rejected.

Margins come first, as hard constraints: the design must still float on its pipe
with ``--reserve`` kg (150 g) added at the camera -- hardware nobody weighed, a disc
cut undersize, a soaked edge -- and heel no more than ``--heel-max`` degrees (10) in
a steady ``--heel-wind`` m/s (6) beam wind.  A leaking seal is *not* guarded against:
the sealed run is assumed to stay sealed.

Every candidate is screened on hydrostatics (free), and a spread of the survivors
across the pipe-length / GM plane is simulated in calm-air ``light-chop``.  The score is
:class:`spar.design.Weights` with the length term charged on the *pipe*, so that when
two designs move alike the one with less pipe wins.  A finer grid is then run round
the best point, and the top few are re-checked in ``breezy``.

    uv run python tools/optimise_lake.py            # ~4 minutes on 16 cores
    uv run python tools/optimise_lake.py --reserve 0 --heel-max 90   # motion only
    uv run python tools/optimise_lake.py --quick    # a smoke test
"""

from __future__ import annotations

import argparse
import math
import os
import time
from dataclasses import replace
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from spar.body import Body, Design
from spar.components import FOAM_STEP, MATERIALS, CameraSpec, FoamStack
from spar.design import Candidate, Criteria, Weights, evaluate_many, screen
from spar.hydrostatics import solve_equilibrium, wind_heel
from spar.waves import WaveField

LENS_TARGET = 1.00  # m of optical centre above still water
LENS_TOL = 0.005  # m
PIPE_MAX = 1.80  # m
ROD_MIN = 0.23  # m

BASE = Design(
    m_ballast=2.5,
    rho_ballast=MATERIALS["steel"],
    pipe_d=0.025,
    pipe_wall_mm=1.5,
    pipe_flooded=False,
    pipe_seal_above_foam=True,
    rho_pipe=MATERIALS["pvc"],
    rho_foam=MATERIALS["foam_xps"],
    foam_absorption=0.0,
    rod_d=0.023,
    rod_mass=0.126,
    camera=CameraSpec(mass=0.204, height=0.12, lens_at=0.10),
    n_strips=160,
)

CRITERIA = Criteria(
    tp=1.4,  # light-chop
    gm_min=0.05,
    period_ratio=2.0,
    camera_clearance_min=LENS_TARGET - LENS_TOL,
    waterline_on=("pipe",),
    foam_depth_min=0.10,
    rod_clearance_min=0.10,
    reserve_mass=0.150,
    heel_max_deg=10.0,
    heel_wind=6.0,
)

WEIGHTS = Weights()


def make(n: int, d: float, at: float, rod_len: float, pipe_len: float) -> Design:
    """The candidate, with ``foam_h``/``foam_d`` matching the stack the way the presets do."""
    return BASE.with_(
        pipe_len=pipe_len,
        foam_stacks=(FoamStack(at=at, d=d, n=n),),
        foam_h=n * FOAM_STEP,
        foam_d=d,
        rod_len=rod_len,
    )


def lens_height(design: Design) -> float:
    """Optical centre above still water; -inf if it sinks, +inf if nothing is wet."""
    hyd = solve_equilibrium(Body(design))
    if not hyd.floats:
        return -math.inf if hyd.note.startswith("sinks") else math.inf
    return hyd.camera_height


def solve_pipe(n: int, d: float, at: float, rod_len: float) -> Design | None:
    """Bisect ``pipe_len`` so the lens lands at 1.00 m, to the millimetre of pipe.

    More pipe above the foam is more sealed tube: it lifts the top by its own length
    and sinks the stack by far less, so the lens height rises monotonically with it.
    """
    lo = at + n * FOAM_STEP  # the foam top at the pipe top: no sealed run at all
    hi = PIPE_MAX
    if lo >= hi:
        return None
    if lens_height(make(n, d, at, rod_len, hi)) < LENS_TARGET - LENS_TOL:
        return None
    if lens_height(make(n, d, at, rod_len, lo)) > LENS_TARGET:
        return None
    while hi - lo > 5e-4:
        mid = 0.5 * (lo + hi)
        if lens_height(make(n, d, at, rod_len, mid)) < LENS_TARGET:
            lo = mid
        else:
            hi = mid
    pipe = round(0.5 * (lo + hi), 3)
    design = make(n, d, at, rod_len, pipe)
    if abs(lens_height(design) - LENS_TARGET) > LENS_TOL:
        return None
    return design


def _set_criteria(criteria: Criteria) -> None:
    global CRITERIA
    CRITERIA = criteria


def reserve_of(design: Design) -> float:
    """kg that can go on the camera before the surface leaves the pipe or GM goes."""
    def ok(m: float) -> bool:
        h = solve_equilibrium(Body(design.with_(camera=replace(design.camera, mass=design.camera.mass + m))))
        return h.floats and h.waterline_component == "pipe" and h.gm > 0
    lo, hi = 0.0, 1.0
    if not ok(lo):
        return 0.0
    while hi - lo > 1e-3:
        mid = 0.5 * (lo + hi)
        lo, hi = (mid, hi) if ok(mid) else (lo, mid)
    return lo


def _screen_one(params) -> Candidate | None:
    design = solve_pipe(*params)
    if design is None:
        return None
    cand = screen(design, CRITERIA)
    return cand if cand.feasible else None


def screen_grid(grid: list[tuple], workers: int) -> list[Candidate]:
    with ProcessPoolExecutor(max_workers=workers, initializer=_set_criteria, initargs=(CRITERIA,)) as ex:
        out = list(ex.map(_screen_one, grid, chunksize=64))
    return [c for c in out if c is not None]


def shortlist(cands: list[Candidate], k: int) -> list[Candidate]:
    """A spread over the pipe-length / GM plane rather than the k shortest.

    Motion is not a hydrostatic quantity, so ranking the survivors by pipe length
    alone would spend every simulation on the stiffest short designs.  Binning on
    pipe length (5 cm) and GM (1 cm) and taking the shortest pipe from each bin keeps
    both ends of the trade-off in the running.
    """
    bins: dict[tuple[int, int], Candidate] = {}
    for c in cands:
        key = (int(c.design.pipe_len / 0.05), int(c.hyd.gm / 0.01))
        if key not in bins or c.design.pipe_len < bins[key].design.pipe_len:
            bins[key] = c
    picked = sorted(bins.values(), key=lambda c: (c.design.pipe_len, c.hyd.gm))
    if len(picked) > k:
        idx = np.linspace(0, len(picked) - 1, k).round().astype(int)
        picked = [picked[i] for i in sorted(set(idx))]
    return picked


def simulate(cands: list[Candidate], wave: WaveField, workers: int, t_end: float) -> list[Candidate]:
    sims = evaluate_many(
        [c.design for c in cands], wave, CRITERIA, WEIGHTS, workers,
        t_end=t_end, t_start=0.3 * t_end,
    )
    out = []
    for c in sims:
        if c.metrics is None or not c.feasible:
            continue
        # The length term on the pipe, not on the whole stack: the stack's height is
        # pinned by the lens target, so only the pipe is left to be short.
        c.score = WEIGHTS.score(c.metrics, c.hyd, c.design.pipe_len)
        out.append(c)
    return sorted(out, key=lambda c: c.score)


def describe(c: Candidate) -> str:
    d, h, m = c.design, c.hyd, c.metrics
    st = d.foam_stacks[0]
    s = (f"pipe {d.pipe_len * 100:5.1f} cm | {st.n:2d} x {st.d * 1e3:3.0f} mm from {st.at * 100:5.1f} cm"
         f" | rod {d.rod_len * 100:4.1f} cm | GM {h.gm * 100:4.1f} cm | T_heave {h.t_heave:4.2f} s"
         f" | T_pitch {h.t_pitch:4.2f} s | lens {h.camera_height * 100:5.1f} cm"
         f" | foam top {-h.freeboard['foam'] * 100:4.1f} cm under | pipe top {h.freeboard['pipe'] * 100:4.1f} cm up")
    body = Body(d)
    s += (f"\n      reserve {reserve_of(d) * 1e3:.0f} g | heel {wind_heel(body, h, 5.0):.1f} deg at 5 m/s,"
          f" {wind_heel(body, h, 6.0):.1f} at 6, {wind_heel(body, h, 8.0):.1f} at 8")
    if m:
        s += (f"\n      tilt {m.tilt_rms_deg:.2f} deg RMS, rate {m.tilt_rate_rms_dps:.2f} deg/s,"
              f" sway {m.sway_rms_cm:.2f} cm | score {c.score:.3f}")
    return s


def main() -> int:
    global CRITERIA
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--quick", action="store_true", help="tiny grids and short runs")
    ap.add_argument("--workers", type=int, default=os.cpu_count())
    ap.add_argument("--reserve", type=float, default=CRITERIA.reserve_mass, help="kg at the camera it must survive")
    ap.add_argument("--heel-max", type=float, default=CRITERIA.heel_max_deg, help="deg of static heel allowed")
    ap.add_argument("--heel-wind", type=float, default=CRITERIA.heel_wind, help="m/s beam wind for --heel-max")
    args = ap.parse_args()
    CRITERIA = replace(CRITERIA, reserve_mass=args.reserve or None,
                       heel_max_deg=args.heel_max, heel_wind=args.heel_wind)
    print(f"criteria: reserve {args.reserve * 1e3:.0f} g, heel <= {args.heel_max:g} deg at {args.heel_wind:g} m/s")
    w = args.workers
    t_end = 40.0 if args.quick else 90.0
    n_sim = 16 if args.quick else 160
    t0 = time.time()

    chop = WaveField.from_preset("light-chop", n=32, seed=12345)
    breezy = WaveField.from_preset("breezy", n=32, seed=12345)

    # -- coarse ---------------------------------------------------------------
    ns = range(4, 15, 3 if args.quick else 1)
    ds = np.arange(0.030, 0.2001, 0.020 if args.quick else 0.010)
    ats = np.arange(0.0, 1.5001, 0.10 if args.quick else 0.05)
    rods = [ROD_MIN, 0.30, 0.40, 0.50, 0.60, 0.80]
    grid = [(n, round(float(d), 3), round(float(a), 3), r) for n in ns for d in ds for a in ats for r in rods]
    ok = screen_grid(grid, w)
    print(f"coarse: {len(ok)}/{len(grid)} candidates meet the criteria ({time.time() - t0:.0f} s)")
    if not ok:
        print("nothing feasible")
        return 1
    ranked = simulate(shortlist(ok, n_sim), chop, w, t_end)
    print(f"coarse: simulated {len(ranked)} ({time.time() - t0:.0f} s)")
    best = ranked[0]
    print("  best: " + describe(best))

    # -- fine -----------------------------------------------------------------
    st = best.design.foam_stacks[0]
    fine = []
    for n in range(max(4, st.n - 1), min(14, st.n + 1) + 1):
        for dd in np.arange(-0.006, 0.0061, 0.001 if not args.quick else 0.003):
            d = round(st.d + dd, 3)
            if not 0.030 <= d <= 0.200:
                continue
            for da in np.arange(-0.04, 0.0401, 0.005 if not args.quick else 0.02):
                a = round(st.at + da, 3)
                if a < 0:
                    continue
                for dr in (-0.10, -0.05, 0.0, 0.05, 0.10):
                    r = round(best.design.rod_len + dr, 3)
                    if r >= ROD_MIN:
                        fine.append((n, d, a, r))
    ok_fine = screen_grid(fine, w)
    print(f"fine: {len(ok_fine)}/{len(fine)} candidates meet the criteria ({time.time() - t0:.0f} s)")
    ranked_fine = simulate(shortlist(ok_fine, n_sim), chop, w, t_end)
    ranked = sorted(ranked + ranked_fine, key=lambda c: c.score)

    # -- breezy re-check ------------------------------------------------------
    top = ranked[:5]
    rechecked = evaluate_many([c.design for c in top], breezy, CRITERIA, WEIGHTS, w,
                              t_end=t_end, t_start=0.3 * t_end, force=True)
    print(f"\ntop {len(top)} in light-chop, re-checked in breezy ({time.time() - t0:.0f} s):")
    for i, (c, b) in enumerate(zip(top, rechecked)):
        print(f"  #{i + 1} " + describe(c))
        if b.metrics:
            print(f"      breezy: tilt {b.metrics.tilt_rms_deg:.2f} deg RMS, rate "
                  f"{b.metrics.tilt_rate_rms_dps:.2f} deg/s, sway {b.metrics.sway_rms_cm:.2f} cm")

    # -- trade-off: the best design at each pipe length ----------------------
    print("\npipe length vs motion (best score in each 5 cm band, light-chop):")
    print(f"  {'pipe cm':>7} {'tilt deg':>8} {'sway cm':>7} {'T_heave s':>9} {'GM cm':>6} {'heel@6':>6}  stack")
    bands: dict[int, Candidate] = {}
    for c in ranked:
        k = int(c.design.pipe_len / 0.05)
        if k not in bands or c.score < bands[k].score:
            bands[k] = c
    for k in sorted(bands):
        c = bands[k]
        s = c.design.foam_stacks[0]
        heel = wind_heel(Body(c.design), c.hyd, 6.0)
        print(f"  {c.design.pipe_len * 100:7.1f} {c.metrics.tilt_rms_deg:8.2f} {c.metrics.sway_rms_cm:7.2f}"
              f" {c.hyd.t_heave:9.2f} {c.hyd.gm * 100:6.1f} {heel:6.1f}  {s.n} x {s.d * 1e3:.0f} mm at {s.at * 100:.1f} cm,"
              f" rod {c.design.rod_len * 100:.0f} cm")

    win = ranked[0]
    s = win.design.foam_stacks[0]
    print("\nwinner:")
    print("  " + describe(win))
    print(f"  Design(pipe_len={win.design.pipe_len}, rod_len={win.design.rod_len}, "
          f"foam_stacks=(FoamStack(at={s.at}, d={s.d}, n={s.n}),))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
