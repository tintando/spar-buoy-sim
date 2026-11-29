"""Command line: ``spar sim | rao | decay | sweep | solve | report``.

Every subcommand shares the same design and wave flags, so a design can be carried
from ``report`` into ``rao`` into ``sweep`` without restating it.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from dataclasses import replace
from pathlib import Path

import numpy as np

from .body import Body, Design, foam_layout
from .components import FOAM_STEP, PVC_NOMINAL, ROD_PRESETS, FoamStack
from .design import (
    TRIM_VARIABLES,
    VARIABLES,
    Candidate,
    Criteria,
    Weights,
    build_design,
    evaluate,
    grid_sweep,
    screen,
    solve,
)
from .hydrostatics import report_text, solve_equilibrium, trim_ballast, wind_heel
from .metrics import camera_metrics, rao_sweep, run_design
from .morison import Environment
from .presets import DESIGN_PRESETS
from .sim import decay_period, free_decay, simulate
from .waves import PRESETS, WaveField, fetch_limited

OUT = Path("out")


# -- argument plumbing -------------------------------------------------------


#: Design flags whose defaults are *not* written here.  Every one of them defaults
#: to ``None``, meaning "whatever ``--design`` says", and only the ones actually
#: typed are applied on top of the chosen preset.  That is what makes
#: ``--design camera-1m5 --rod-len 1.3`` mean what it reads as -- and it also removes
#: a second copy of every number, which used to sit here shadowing the dataclass
#: defaults in ``body.py`` and drift from them silently.
DESIGN_FLAGS: tuple[tuple[str, str], ...] = (
    ("ballast", "m_ballast"),
    ("ballast_rho", "rho_ballast"),
    ("pipe_len", "pipe_len"),
    ("pipe_d", "pipe_d"),
    ("pipe_wall", "pipe_wall_mm"),
    ("flooded", "pipe_flooded"),
    ("seal_above_foam", "pipe_seal_above_foam"),
    ("foam_h", "foam_h"),
    ("foam_d", "foam_d"),
    ("foam_rho", "rho_foam"),
    ("foam_absorption", "foam_absorption"),
    ("rod_len", "rod_len"),
    ("rod_d", "rod_d"),
    ("rod_material", "rod_material"),
    ("rod_kg_per_m", "rod_lin_density"),
    ("rod_mass", "rod_mass"),
    ("strips", "n_strips"),
)

FROM_DESIGN = "default: from --design"


def foam_stack_arg(text: str) -> FoamStack:
    """``AT:D:N`` -- metres up the pipe, metres of diameter, whole 3 cm discs."""
    parts = text.split(":")
    if len(parts) != 3:
        raise argparse.ArgumentTypeError(f"expected AT:D:N (e.g. 0.131:0.1195:8), got {text!r}")
    try:
        at, d, n = float(parts[0]), float(parts[1]), int(parts[2])
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"{text!r}: {exc}") from exc
    if n <= 0:
        raise argparse.ArgumentTypeError(f"{text!r}: a stack needs at least one disc")
    return FoamStack(at=at, d=d, n=n)


def add_design_args(p: argparse.ArgumentParser) -> None:
    g = p.add_argument_group("design (metres and kilograms unless stated)")
    g.add_argument("--design", choices=sorted(DESIGN_PRESETS), default=None,
                   help="named design to start from (default: the engine's field defaults); "
                        "every flag below overrides it")
    g.add_argument("--ballast", type=float, default=None, help=f"ballast mass, kg ({FROM_DESIGN})")
    g.add_argument("--ballast-rho", type=float, default=None, help=f"ballast density, kg/m^3 ({FROM_DESIGN})")
    g.add_argument("--pipe-len", type=float, default=None,
                   help=f"total pipe length, m -- the foam is threaded onto it, not stacked above it ({FROM_DESIGN})")
    g.add_argument("--pipe-d", type=float, default=None, help=f"pipe outer diameter, m ({FROM_DESIGN})")
    g.add_argument("--pipe-wall", type=float, default=None, help="wall thickness, mm (default: nominal table)")
    g.add_argument("--flooded", action=argparse.BooleanOptionalAction, default=None,
                   help=f"pipe is open to the water ({FROM_DESIGN})")
    g.add_argument("--seal-above-foam", action=argparse.BooleanOptionalAction, default=None,
                   help=f"flood the pipe up to the top of the foam and seal it above; overrides "
                        f"--flooded when there is foam ({FROM_DESIGN})")
    g.add_argument("--foam-h", type=float, default=None,
                   help=f"foam height, m -- snapped to whole 3 cm slabs, capped at the pipe length ({FROM_DESIGN})")
    g.add_argument("--foam-d", type=float, default=None, help=f"foam diameter, m ({FROM_DESIGN})")
    g.add_argument("--foam-stack", metavar="AT:D:N", type=foam_stack_arg, action="append", default=None,
                   help="a run of N discs of diameter D starting AT metres up from the BOTTOM of the "
                        "pipe; repeatable, and any use of it replaces --foam-h/--foam-d entirely")
    g.add_argument("--foam-rho", type=float, default=None, help=f"foam density, kg/m^3 ({FROM_DESIGN})")
    g.add_argument("--foam-absorption", type=float, default=None, help=f"soaked fraction, 0-1 ({FROM_DESIGN})")
    g.add_argument("--rod-len", type=float, default=None, help=FROM_DESIGN)
    g.add_argument("--rod-d", type=float, default=None, help=FROM_DESIGN)
    g.add_argument("--rod-material", default=None, choices=sorted(ROD_PRESETS), help=FROM_DESIGN)
    g.add_argument("--rod-kg-per-m", type=float, default=None, help="overrides the material preset")
    g.add_argument("--rod-mass", type=float, default=None,
                   help="whole-rod mass, kg, at any length; overrides --rod-kg-per-m and the material")
    g.add_argument("--cam-mass", type=float, default=None, help=FROM_DESIGN)
    g.add_argument("--strips", type=int, default=None, help=f"strip count along the body ({FROM_DESIGN})")
    g.add_argument("--trim", metavar="FRAC", type=float, default=None,
                   help="solve ballast so the waterline sits FRAC along the pipe (0-1)")


def add_wave_args(p: argparse.ArgumentParser) -> None:
    g = p.add_argument_group("waves")
    g.add_argument("--preset", choices=sorted(PRESETS), default=None)
    g.add_argument("--hs", type=float, default=None, help="significant height, m")
    g.add_argument("--tp", type=float, default=None, help="peak period, s")
    g.add_argument("--regular", nargs=2, type=float, metavar=("H", "T"), default=None)
    g.add_argument("--wind-speed", type=float, default=0.0, help="U10, m/s (wind loads on the mast)")
    g.add_argument("--fetch", type=float, default=None, help="m; with --wind-speed, derives Hs and Tp")
    g.add_argument("--gust", type=float, default=0.0, help="gust intensity, fraction of the mean")
    g.add_argument("--depth", type=float, default=5.0)
    g.add_argument("--components", type=int, default=32)
    g.add_argument("--spectrum", choices=("jonswap", "pm"), default="jonswap")
    g.add_argument("--seed", type=int, default=12345)


def add_sim_args(p: argparse.ArgumentParser) -> None:
    g = p.add_argument_group("simulation")
    g.add_argument("--t-end", type=float, default=120.0, help="run length, s")
    g.add_argument("--t-start", type=float, default=None, help="start of the scoring window, s")
    g.add_argument("--dt", type=float, default=0.005)
    g.add_argument("--integrator", choices=("rk4", "rk45"), default="rk4")


def design_from(args) -> Design:
    """The chosen preset with the flags that were actually typed applied on top."""
    name = getattr(args, "design", None)
    d = Design.from_preset(name) if name else Design()
    patch = {}
    for flag, field in DESIGN_FLAGS:
        value = getattr(args, flag, None)
        if value is not None:
            patch[field] = value
    if getattr(args, "foam_stack", None):
        patch["foam_stacks"] = tuple(args.foam_stack)
    # A rod priced per metre, or by material, is no longer the fixed-mass stick.
    if patch.get("rod_mass") is None and ("rod_lin_density" in patch or "rod_material" in patch):
        patch["rod_mass"] = None
    if getattr(args, "cam_mass", None) is not None:
        patch["camera"] = replace(d.camera, mass=args.cam_mass)
    d = d.with_(**patch)
    if getattr(args, "trim", None) is not None:
        # The pipe, not the rod: the rod displaces nothing, so no ballast puts a
        # floating waterline on it and a bisection asked to try converges on the
        # cliff between "floating on the foam" and "drowned".
        m = trim_ballast(d, "pipe", args.trim)
        if m is None:
            sys.exit(
                f"could not trim ballast to put the waterline {args.trim:.0%} along the pipe; "
                "the foam is too small or too large for this stack"
            )
        print(f"trimmed ballast to {m * 1e3:.0f} g so the waterline sits {args.trim:.0%} along the pipe")
        d = d.with_(m_ballast=m)
    return d


def wave_from(args) -> WaveField:
    if args.regular:
        return WaveField.regular(args.regular[0], args.regular[1], args.depth)
    kw = dict(depth=args.depth, n=args.components, seed=args.seed, spectrum=args.spectrum)
    if args.fetch and args.wind_speed:
        return WaveField.from_wind(args.wind_speed, args.fetch, **kw)
    if args.hs and args.tp:
        f = WaveField.irregular(args.hs, args.tp, **kw)
        return f
    return WaveField.from_preset(args.preset or "light-chop", **kw)


def _tp_of(wave: WaveField) -> float:
    return wave.tp or 1.4


def _progress(done, total, msg):
    """Overwrite one line on a terminal; print milestones when piped to a file."""
    if msg:
        print(f"  {msg}")
        return
    if not total:
        return
    pct = 100.0 * done / total
    if sys.stdout.isatty():
        print(f"\r  simulating {done}/{total} ({pct:.0f}%)", end="", flush=True)
        if done == total:
            print()
    elif done == total or done % max(1, total // 4) == 0:
        print(f"  simulating {done}/{total} ({pct:.0f}%)")


# -- metric printing ---------------------------------------------------------


def print_metrics(m) -> None:
    print("  camera motion")
    print(f"    tilt        RMS {m.tilt_rms_deg:7.3f} deg     peak {m.tilt_peak_deg:7.3f} deg")
    print(f"    tilt rate   RMS {m.tilt_rate_rms_dps:7.2f} deg/s   peak {m.tilt_rate_peak_dps:7.2f} deg/s")
    print(f"    sway        RMS {m.sway_rms_cm:7.2f} cm      peak {m.sway_peak_cm:7.2f} cm")
    print(f"    heave       RMS {m.heave_rms_cm:7.2f} cm      peak {m.heave_peak_cm:7.2f} cm")
    if math.isfinite(m.f_tilt_peak):
        print(f"    dominant    tilt {m.f_tilt_peak:.2f} Hz ({1 / m.f_tilt_peak:.2f} s)   "
              f"rate {m.f_rate_peak:.2f} Hz   sway {m.f_sway_peak:.2f} Hz")
    if math.isfinite(m.drift_speed_cm_s):
        print(f"    drift       {m.drift_speed_cm_s:7.2f} cm/s downwave (free-floating, excluded from sway)")
    print(f"    clearance   {m.clearance_min_cm:.1f} cm above the crest at worst"
          + ("" if m.submerged_fraction == 0 else f"  (submerged {m.submerged_fraction:.1%} of the time)"))


# -- subcommands -------------------------------------------------------------


def cmd_hydro(args) -> int:
    design = design_from(args)
    body = Body(design)
    wave = wave_from(args)
    hyd = solve_equilibrium(body)
    print(f"\n{wave.summary()}\n")
    print(report_text(body, hyd, tp=_tp_of(wave)))
    if args.wind_speed:
        print(f"  static heel in {args.wind_speed:.1f} m/s of wind: {wind_heel(body, hyd, args.wind_speed):.2f} deg")
    if args.plot:
        from .plots import plot_profile

        print(f"\n  wrote {plot_profile(body, hyd, OUT / 'profile.png')}")
    return 0


def cmd_sim(args) -> int:
    design = design_from(args)
    wave = wave_from(args)
    body = Body(design)
    hyd = solve_equilibrium(body)
    print(f"\n{wave.summary()}\n")
    print(report_text(body, hyd, tp=_tp_of(wave)))
    if not hyd.floats:
        return 1
    print(f"\n  integrating {args.t_end:.0f} s at dt = {args.dt * 1e3:.0f} ms ({args.integrator}) ...")
    env = Environment(wave, wind_speed=args.wind_speed, gust_intensity=args.gust)
    res = simulate(body, env, t_end=args.t_end, dt=args.dt, t_start=args.t_start, integrator=args.integrator)
    m = camera_metrics(res)
    print()
    print_metrics(m)
    if args.plot:
        from .plots import plot_psd, plot_timeseries

        print()
        print(f"  wrote {plot_timeseries(res, m, OUT / 'timeseries.png')}")
        print(f"  wrote {plot_psd(res, m, OUT / 'psd.png')}")
    return 0


def cmd_rao(args) -> int:
    design = design_from(args)
    body = Body(design)
    hyd = solve_equilibrium(body)
    if not hyd.floats:
        print(report_text(body, hyd))
        return 1
    periods = np.linspace(args.tmin, args.tmax, args.n)
    print(f"\n  sweeping {args.n} regular-wave periods from {args.tmin:.2f} to {args.tmax:.2f} s "
          f"at H = {args.height * 100:.0f} cm ...")
    rao = rao_sweep(design, periods, height=args.height, depth=args.depth,
                    progress=lambda i, n, tp: _progress(i, n, ""))
    tw, tv = rao.worst()
    print(f"\n  worst tilt response: {tv:.1f} deg per m of amplitude at T = {tw:.2f} s")
    wave = wave_from(args)
    tp = _tp_of(wave)
    i_band = np.argmin(np.abs(periods - tp))
    print(f"  at the design peak period Tp = {tp:.2f} s: tilt {rao.tilt_per_amp[i_band]:.1f} deg/m, "
          f"sway {rao.sway_per_amp[i_band]:.2f} m/m, wave slope {rao.wave_slope[i_band]:.1f} deg/m")

    OUT.mkdir(exist_ok=True)
    with open(OUT / "rao.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["period_s", "tilt_deg_per_m", "rate_dps_per_m", "sway_m_per_m", "heave_m_per_m", "wave_slope_deg_per_m"])
        for i in range(periods.size):
            w.writerow([f"{periods[i]:.4f}", f"{rao.tilt_per_amp[i]:.5f}", f"{rao.rate_per_amp[i]:.5f}",
                        f"{rao.sway_per_amp[i]:.5f}", f"{rao.heave_per_amp[i]:.5f}", f"{rao.wave_slope[i]:.5f}"])
    print(f"  wrote {OUT / 'rao.csv'}")
    if args.plot:
        from .plots import plot_rao

        print(f"  wrote {plot_rao(rao, hyd, tp, OUT / 'rao.png')}")
    return 0


def cmd_decay(args) -> int:
    design = design_from(args)
    body = Body(design)
    hyd = solve_equilibrium(body)
    print()
    print(report_text(body, hyd))
    if not hyd.floats:
        return 1
    results = {}
    print("\n  free decay in still water")
    for mode, offset, col, scale, analytic, unit in (
        ("heave", 0.03, 1, 100.0, hyd.t_heave, "cm"),
        ("pitch", math.radians(4.0), 2, math.degrees(1.0), hyd.t_pitch, "deg"),
    ):
        res = free_decay(body, mode, offset, t_end=max(40.0, 14 * analytic if math.isfinite(analytic) else 40.0), dt=args.dt)
        sig = (res.y[:, col] - res.y[:, col][-int(0.2 * res.t.size):].mean()) * scale
        T, zeta = decay_period(res.t, sig)
        results[mode] = (res.t, sig, T, zeta, analytic)
        err = 100.0 * (T / analytic - 1.0) if math.isfinite(analytic) else float("nan")
        print(f"    {mode:6s} measured {T:6.3f} s   analytic {analytic:6.3f} s   ({err:+.1f}%)   zeta = {zeta:.4f}")
    if args.plot:
        from .plots import plot_decay

        print(f"\n  wrote {plot_decay(results, OUT / 'decay.png')}")
    return 0


def warn_if_stacked(base: Design) -> None:
    """Say so when the searches are about to ignore half the design.

    ``VARIABLES``/``TRIM_VARIABLES`` reflect over the *scalar* fields, so a base
    design carrying explicit stacks keeps them through every candidate and a swept
    ``foam_h``/``foam_d`` quietly does nothing -- unless ``foam_at`` is being swept
    too, which rebuilds the stack from those two on every sample and so takes the
    base's stacks over rather than keeping them.  Either way the silence is the trap.
    """
    if base.foam_stacks:
        print("\n  note: this design places its foam explicitly (--foam-stack), which overrides")
        print("        foam_h/foam_d. Sweep foam_at to search disc position -- it rebuilds the")
        print("        stack from foam_h/foam_d and replaces these. Without it the stacks are")
        print("        held fixed and sweeping either of those two variables will not move them.")


def cmd_sweep(args) -> int:
    base = design_from(args)
    warn_if_stacked(base)
    wave = wave_from(args)
    tp = _tp_of(wave)
    crit = Criteria(tp=tp, period_ratio=args.period_ratio,
                    waterline_on=None if args.any_waterline else ("pipe",))
    table = {**VARIABLES, **TRIM_VARIABLES}
    # Friendly aliases, so the obvious short name works.
    alias = {"ballast": "m_ballast", "pipe_diameter": "pipe_d", "foam_height": "foam_h",
             "foam_diameter": "foam_d", "rod": "rod_len", "pipe": "pipe_len",
             "waterline": "wl_fraction", "foam_position": "foam_at", "position": "foam_at"}
    names = [alias.get(v.strip(), v.strip()) for v in args.vars.split(",") if v.strip()]
    for n in names:
        if n not in table:
            sys.exit(f"unknown variable {n!r}; choose from {', '.join(sorted(table))}")
    axes = {n: np.linspace(table[n][0], table[n][1], args.n) for n in names}
    total = int(np.prod([a.size for a in axes.values()]))
    print(f"\n{wave.summary()}")
    print(f"\n  sweeping {' x '.join(f'{n}[{axes[n].size}]' for n in names)} = {total} designs")
    sweep = grid_sweep(base, wave, axes, crit, Weights(), workers=args.workers,
                       progress=_progress, t_end=args.t_end, t_start=args.t_start or 20.0, dt=args.dt)
    feas = sweep.feasible_mask()
    print(f"  {feas.sum()}/{total} feasible")
    counts = sweep.violation_counts()
    if counts:
        print("\n  what rules designs out (a design can fail more than one test):")
        for reason, n in counts[:6]:
            print(f"    {n:4d}  {reason}")
    if not feas.any():
        print("\n  Nothing in this grid qualifies. The heatmaps still show how the")
        print("  hydrostatics vary, so they show which way to push; the usual fix is to")
        print("  shrink the foam until the waterline moves off it onto the pipe,")
        print("  or to sweep --vars foam_d,wl_fraction with the ballast trimmed.")

    OUT.mkdir(exist_ok=True)
    rows = [c.row() for c in sweep.candidates]
    keys = sorted({k for r in rows for k in r})
    with open(OUT / "sweep.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=keys)
        w.writeheader()
        w.writerows(rows)
    print(f"  wrote {OUT / 'sweep.csv'}")

    best = sweep.best()
    if best:
        print("\n  best in the grid:")
        print_design(best)
    if args.plot and len(names) == 2:
        from .plots import plot_sweep

        bpos = None
        if best:
            bpos = (getattr(best.design, names[0], None), getattr(best.design, names[1], None))
            if None in bpos:
                bpos = None
        maps = [("t_heave_s", "heave natural period, s"), ("gm_cm", "GM, cm")]
        if feas.any():
            maps = [("tilt_rms_deg", "camera tilt RMS, deg"),
                    ("sway_rms_cm", "camera sway RMS, cm")] + maps
        for key, label in maps:
            p = plot_sweep(sweep, key, OUT / f"sweep_{key}.png", label=label, best=bpos)
            print(f"  wrote {p}")
    elif args.plot:
        print("  (heatmaps need exactly two --vars; skipped)")
    return 0


def foam_runs(d: Design) -> list[tuple[float, float, float]]:
    """``(at, height, diameter)`` per foam run, as :func:`foam_layout` normalises it."""
    return [(s0, s1 - s0, dia) for kind, s0, s1, dia in foam_layout(d) if kind == "foam"]


def print_foam(d: Design) -> None:
    """One line per stack, plus the bare pipe left between and around them."""
    runs = foam_runs(d)
    bare = sum(s1 - s0 for kind, s0, s1, _ in foam_layout(d) if kind == "pipe")
    print(f"    pipe bare    {bare * 1e2:6.1f} cm of it, outside the foam")
    if not runs:
        print("    foam         none")
        return
    for at, h, dia in runs:
        print(f"    foam         {h * 1e2:6.1f} cm tall ({round(h / FOAM_STEP)} x 3 cm), {dia * 1e3:.1f} mm dia, "
              f"drilled over the pipe {at * 1e2:.1f} cm up from its bottom")


def foam_flags(d: Design) -> str:
    """The command-line flags that rebuild this design's foam exactly."""
    if d.foam_stacks:
        return " ".join(f"--foam-stack {s.at:.3f}:{s.d:.4f}:{s.n}" for s in d.foam_stacks)
    runs = foam_runs(d)
    height = runs[0][1] if runs else 0.0
    return f"--foam-h {height:.3f} --foam-d {d.foam_d:.4f}"


def print_design(c: Candidate) -> None:
    d, h, m = c.design, c.hyd, c.metrics
    d_ball = (6.0 * d.m_ballast / d.rho_ballast / math.pi) ** (1.0 / 3.0) if d.m_ballast > 0 else 0.0
    print(f"    ballast      {d.m_ballast * 1e3:6.0f} g, a {d_ball * 1e3:.0f} mm ball "
          f"({d.rho_ballast:.0f} kg/m3)")
    print(f"    pipe         {d.pipe_len * 1e2:6.1f} cm long, {d.pipe_d * 1e3:.0f} mm OD"
          + (" (flooded to the foam top, sealed above)" if d.pipe_seal_above_foam
             else " (flooded)" if d.pipe_flooded else ""))
    print_foam(d)
    print(f"    rod          {d.rod_len * 1e2:6.1f} cm long, {d.rod_d * 1e3:.0f} mm dia")
    print(f"    overall      {c.total_len * 1e2:6.1f} cm, {h.mass_struct * 1e3:.0f} g")
    if h:
        print(f"    draft {h.draft * 1e2:.1f} cm on the {h.waterline_component}, "
              f"GM {h.gm * 1e2:.1f} cm, T_heave {h.t_heave:.2f} s, T_pitch {h.t_pitch:.2f} s")
    if m:
        print(f"    tilt RMS {m.tilt_rms_deg:.2f} deg, rate RMS {m.tilt_rate_rms_dps:.1f} deg/s, "
              f"sway RMS {m.sway_rms_cm:.1f} cm   (score {c.score:.3f})")
    if c.violations:
        print(f"    VIOLATIONS: {'; '.join(c.violations)}")


def cmd_solve(args) -> int:
    base = design_from(args)
    warn_if_stacked(base)
    wave = wave_from(args)
    tp = _tp_of(wave)
    crit = Criteria(tp=tp, period_ratio=args.period_ratio, gm_min=args.gm_min,
                    waterline_on=None if args.any_waterline else ("pipe",),
                    max_mass=args.max_mass)
    print(f"\n{wave.summary()}")
    print(f"  criteria: GM >= {args.gm_min * 100:.0f} cm, natural periods >= {args.period_ratio:g} x Tp "
          f"({args.period_ratio * tp:.2f} s), mass <= {args.max_mass:.1f} kg")
    print(f"  objective: minimise {args.minimize}\n")
    best, ranked = solve(
        base, wave, crit, Weights(), n_sample=args.samples, n_simulate=args.simulate,
        refine=not args.no_refine, workers=args.workers, progress=_progress,
        t_end=args.t_end, t_start=args.t_start or 20.0, minimize=args.minimize,
    )
    print("\n  ranked candidates")
    for i, c in enumerate(ranked[: args.top], 1):
        print(f"\n  #{i}")
        print_design(c)
    print("\n  === recommended ===")
    print_design(best)

    OUT.mkdir(exist_ok=True)
    rows = [c.row() for c in ranked]
    keys = sorted({k for r in rows for k in r})
    with open(OUT / "solve.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=keys)
        w.writeheader()
        w.writerows(rows)
    print(f"\n  wrote {OUT / 'solve.csv'}")
    print("\n  reproduce this design with:")
    d = best.design
    print(f"    uv run spar report --ballast {d.m_ballast:.3f} --pipe-len {d.pipe_len:.3f} "
          f"--pipe-d {d.pipe_d:.4f} {foam_flags(d)} "
          f"--rod-len {d.rod_len:.3f} --preset {args.preset or 'light-chop'}")
    return 0


def cmd_report(args) -> int:
    from .plots import plot_profile, plot_psd, plot_rao, plot_timeseries

    design = design_from(args)
    body = Body(design)
    wave = wave_from(args)
    tp = _tp_of(wave)
    hyd = solve_equilibrium(body)
    OUT.mkdir(exist_ok=True)

    print("\n" + "=" * 72)
    print("  SPAR BUOY REPORT")
    print("=" * 72)
    print(f"\n  {wave.summary()}")
    print(f"  peak wavelength {wave.wavelength:.2f} m against a {body.s_top:.2f} m body "
          f"({body.s_top / wave.wavelength:.2f} wavelengths)\n")
    print("  -- geometry --")
    for seg in body.segments:
        print(f"    {seg.name:9s} {seg.s0 * 1e2:6.1f} - {seg.s1 * 1e2:6.1f} cm   "
              f"{seg.d_outer * 1e3:5.1f} mm {'ball' if seg.is_sphere else '  OD'}   {seg.mass * 1e3:6.0f} g"
              + ("   flooded" if seg.flooded else ""))
    print("\n  -- still water --")
    print(report_text(body, hyd, tp=tp))
    if not hyd.floats:
        return 1
    if args.wind_speed:
        print(f"  static heel in {args.wind_speed:.1f} m/s of wind: {wind_heel(body, hyd, args.wind_speed):.2f} deg")

    print(f"\n  -- {args.t_end:.0f} s in this seaway --")
    env = Environment(wave, wind_speed=args.wind_speed, gust_intensity=args.gust)
    res = simulate(body, env, t_end=args.t_end, dt=args.dt, t_start=args.t_start)
    m = camera_metrics(res)
    print_metrics(m)

    paths = [plot_profile(body, hyd, OUT / "profile.png", title=f"{body.s_top * 100:.0f} cm stack"),
             plot_timeseries(res, m, OUT / "timeseries.png"),
             plot_psd(res, m, OUT / "psd.png")]

    if not args.no_rao:
        print(f"\n  -- RAO sweep {args.tmin:.1f} to {args.tmax:.1f} s --")
        periods = np.linspace(args.tmin, args.tmax, args.n_rao)
        rao = rao_sweep(design, periods, height=args.height, depth=args.depth,
                        progress=lambda i, n, t: _progress(i, n, ""))
        tw, tv = rao.worst()
        print(f"    worst tilt {tv:.1f} deg per m of amplitude at T = {tw:.2f} s")
        i = int(np.argmin(np.abs(periods - tp)))
        print(f"    at Tp = {tp:.2f} s: tilt {rao.tilt_per_amp[i]:.1f} deg/m vs a wave slope of "
              f"{rao.wave_slope[i]:.1f} deg/m  ({rao.tilt_per_amp[i] / rao.wave_slope[i]:.2f} of the surface)")
        paths.append(plot_rao(rao, hyd, tp, OUT / "rao.png"))

    print("\n  -- verdict --")
    verdict = []
    if hyd.t_heave >= 2 * tp and hyd.t_pitch >= 2 * tp:
        verdict.append("both natural periods are clear of the wave band")
    else:
        bad = [n for n, t in (("heave", hyd.t_heave), ("pitch", hyd.t_pitch)) if not (t >= 2 * tp)]
        verdict.append(f"{' and '.join(bad)} {'period is' if len(bad) == 1 else 'periods are'} too close to the waves")
    verdict.append(f"the waterline sits on the {hyd.waterline_component}")
    if hyd.waterline_component == "foam":
        verdict.append("which is the failure mode: a fat waterplane drags the buoy up the wave face")
    elif hyd.waterline_component == "camera":
        verdict.append("which is not a design: the rod displaces nothing, so the buoy has sunk "
                       "past it until the camera itself is what floats")
    verdict.append(f"camera tilt is {m.tilt_rms_deg:.2f} deg RMS, "
                   f"{'excellent' if m.tilt_rms_deg < 1 else 'usable' if m.tilt_rms_deg < 3 else 'poor'}")
    for v in verdict:
        print(f"    - {v}")
    print()
    for p in paths:
        print(f"  wrote {p}")
    return 0


# -- entry point -------------------------------------------------------------


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="spar", description=__doc__.splitlines()[0])
    ap.add_argument("--no-plot", dest="plot", action="store_false", help="skip PNG output")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("hydro", help="still-water equilibrium, stability and natural periods")
    add_design_args(p); add_wave_args(p)
    p.set_defaults(func=cmd_hydro)

    p = sub.add_parser("sim", help="simulate in a seaway and report camera motion")
    add_design_args(p); add_wave_args(p); add_sim_args(p)
    p.set_defaults(func=cmd_sim)

    p = sub.add_parser("rao", help="response amplitude operators over a range of wave periods")
    add_design_args(p); add_wave_args(p)
    p.add_argument("--tmin", type=float, default=0.5)
    p.add_argument("--tmax", type=float, default=4.0)
    p.add_argument("--n", type=int, default=24)
    p.add_argument("--height", type=float, default=0.06, help="regular wave height, m")
    p.set_defaults(func=cmd_rao)

    p = sub.add_parser("decay", help="free-decay test against the analytic natural periods")
    add_design_args(p); add_wave_args(p); add_sim_args(p)
    p.set_defaults(func=cmd_decay)

    p = sub.add_parser("sweep", help="grid sweep over design variables, with feasibility heatmaps")
    add_design_args(p); add_wave_args(p); add_sim_args(p)
    p.add_argument("--vars", default="m_ballast,pipe_len", help="comma-separated design variables")
    p.add_argument("--n", type=int, default=9, help="grid points per variable")
    p.add_argument("--workers", type=int, default=None)
    p.add_argument("--period-ratio", type=float, default=2.0)
    p.add_argument("--gm-min", type=float, default=0.05)
    p.add_argument("--any-waterline", action="store_true", help="drop the waterline-on-the-pipe constraint")
    p.set_defaults(func=cmd_sweep, t_end=60.0, strips=100)

    p = sub.add_parser("solve", help="search for the smallest design meeting the criteria")
    add_design_args(p); add_wave_args(p); add_sim_args(p)
    p.add_argument("--samples", type=int, default=800)
    p.add_argument("--simulate", type=int, default=40, help="how many survivors to simulate")
    p.add_argument("--top", type=int, default=5)
    p.add_argument("--minimize", choices=("score", "mass", "length"), default="score")
    p.add_argument("--workers", type=int, default=None)
    p.add_argument("--period-ratio", type=float, default=2.0)
    p.add_argument("--gm-min", type=float, default=0.05)
    p.add_argument("--max-mass", type=float, default=8.0)
    p.add_argument("--any-waterline", action="store_true")
    p.add_argument("--no-refine", action="store_true",
                   help="skip the serial Nelder-Mead polish; much faster, slightly worse")
    # The search runs hundreds of simulations, and 100 strips is inside the 3%
    # discretisation band the tests measure -- the resolution is spent on the
    # report, not on ranking candidates.
    p.set_defaults(func=cmd_solve, t_end=70.0, strips=100)

    p = sub.add_parser("report", help="one-page report on a single design, with plots")
    add_design_args(p); add_wave_args(p); add_sim_args(p)
    p.add_argument("--tmin", type=float, default=0.5)
    p.add_argument("--tmax", type=float, default=4.0)
    p.add_argument("--n-rao", type=int, default=20)
    p.add_argument("--height", type=float, default=0.06)
    p.add_argument("--no-rao", action="store_true")
    p.set_defaults(func=cmd_report)

    args = ap.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
