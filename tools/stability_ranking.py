"""Rank the design's features by how much they actually move its stability.

The question this answers is "what should I get right?", so it is asked the way a
builder would ask it: change one dimension, *re-trim the ballast* to put the
waterline back where it was, and see what happened.  Re-trimming is what makes the
comparison fair.  Without it, lengthening the pipe does two things at once -- it
changes the shape and it changes how deep the thing floats -- and the second effect
swamps the first, so the ranking would really be a ranking of "how much does this
variable disturb the flotation", which is not a design question because you fix it
with a handful of lead shot.

Three numbers are reported per feature, because "stability" is three different
things here and they do not rank the same way:

``GM``
    The static margin.  Whether it stands up at all.
``T_pitch``
    Where the pitch mode sits relative to the waves.  A design can have plenty of
    GM and still be useless because it resonates.
``tilt RMS``
    What the camera sees.  The one that pays.

Elasticity -- d(ln output)/d(ln input), from a symmetric +/-10% pair -- is what
makes features with different units comparable: "a 1% change in this gives an x%
change in that".  Signs matter and are kept.
"""

from __future__ import annotations

import argparse
import math
from concurrent.futures import ProcessPoolExecutor

from spar.body import Body, Design
from spar.hydrostatics import solve_equilibrium, trim_ballast
from spar.metrics import camera_metrics
from spar.morison import Environment
from spar.sim import simulate
from spar.waves import WaveField

#: Where the waterline is held while everything else moves.
#:
#: The foam, and it has to be.  This reference design says where its foam goes with
#: the ``foam_h``/``foam_d`` shorthand, which always butts the discs against the *top*
#: of the pipe -- that is what makes ``foam_h`` and ``foam_d`` perturbable at all, and
#: two of the eight features below are exactly those.  Above the discs there is only
#: rod, and the rod displaces nothing, so a waterline on the bare pipe would need the
#: discs held clear of the water with the sealed pipe alone floating the stack, which
#: it cannot do.  Foam is the only member the surface can be pinned to here.
#:
#: That the design floats on its foam is not a recommendation -- findings §2 is about
#: why you should not -- and it does not need to be.  What re-trimming buys is a *fair*
#: comparison: every perturbed design is measured in the same flotation state as the
#: base, so the elasticity is the shape change and not the flotation change.
WL_COMPONENT, WL_FRACTION = "foam", 0.40

#: The features, as ``name -> (design field, label)``.  ``rod_lin_density`` is in
#: here because it is the one input the docs admit is a guess, and a ranking
#: that leaves it out would not say how much that guess matters.
FEATURES: dict[str, tuple[str, str]] = {
    "rod_len": ("rod_len", "rod length"),
    "pipe_len": ("pipe_len", "pipe length"),
    "pipe_d": ("pipe_d", "pipe diameter"),
    "foam_h": ("foam_h", "foam height"),
    "foam_d": ("foam_d", "foam diameter"),
    "rod_lin_density": ("rod_lin_density", "rod mass per metre"),
    "rho_ballast": ("rho_ballast", "ballast density"),
    "cam_mass": ("cam_mass", "camera mass"),
}


def perturb(base: Design, field: str, factor: float) -> Design | None:
    """``base`` with one feature scaled, then re-ballasted to the same waterline."""
    if field == "cam_mass":
        cam = base.camera
        d = base.with_(camera=type(cam)(**{**vars(cam), "mass": cam.mass * factor}))
    elif field == "rod_lin_density":
        d = base.with_(rod_lin_density=base.rod_mass_per_m() * factor)
    else:
        d = base.with_(**{field: getattr(base, field) * factor})
    m = trim_ballast(d, WL_COMPONENT, WL_FRACTION)
    if m is None:
        return None
    return d.with_(m_ballast=m)


def measure(design: Design, wave: WaveField, t_end: float, t_start: float) -> dict | None:
    body = Body(design)
    hyd = solve_equilibrium(body)
    if not hyd.floats or hyd.gm <= 0:
        return None
    res = simulate(body, Environment(wave), t_end=t_end, dt=0.005, t_start=t_start)
    m = camera_metrics(res)
    return {
        "gm": hyd.gm,
        "t_pitch": hyd.t_pitch,
        "t_heave": hyd.t_heave,
        "tilt": m.tilt_rms_deg,
        "tilt_rate": m.tilt_rate_rms_dps,
        "sway": m.sway_rms_cm,
        "mass": hyd.mass_struct,
    }


def _job(args):
    design, wave, t_end, t_start = args
    return measure(design, wave, t_end, t_start)


def elasticity(lo: float, hi: float, step: float) -> float:
    """d(ln y)/d(ln x) from a symmetric pair, or nan where the log is undefined."""
    if not (math.isfinite(lo) and math.isfinite(hi)) or lo <= 0 or hi <= 0:
        return float("nan")
    return (math.log(hi) - math.log(lo)) / (2.0 * math.log(1.0 + step))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--preset", default="breezy")
    ap.add_argument("--step", type=float, default=0.10, help="fractional perturbation")
    ap.add_argument("--t-end", type=float, default=120.0)
    ap.add_argument("--t-start", type=float, default=30.0)
    ap.add_argument("--workers", type=int, default=12)
    # A 1.3 m pipe and 90 mm discs, where this used to ask for 1.0 m and 60 mm.  The
    # old reference floated partly on 1.5 m of rod; with the rod displacing nothing it
    # cannot be trimmed to any waterline at all, and the nearest stack that can is this
    # one -- GM 6.2 cm, which is near the 5 cm the design target asks for.
    ap.add_argument("--pipe-len", type=float, default=1.30)
    ap.add_argument("--pipe-d", type=float, default=0.050)
    ap.add_argument("--foam-h", type=float, default=0.21)
    ap.add_argument("--foam-d", type=float, default=0.090)
    ap.add_argument("--rod-len", type=float, default=1.50)
    args = ap.parse_args()

    wave = WaveField.from_preset(args.preset, n=32)
    base = Design(pipe_len=args.pipe_len, pipe_d=args.pipe_d, foam_h=args.foam_h,
                  foam_d=args.foam_d, rod_len=args.rod_len, n_strips=160)
    m = trim_ballast(base, WL_COMPONENT, WL_FRACTION)
    if m is None:
        raise SystemExit("the reference design cannot be trimmed to its waterline")
    base = base.with_(m_ballast=m)

    jobs, keys = [], []
    for name, (field, _) in FEATURES.items():
        for tag, factor in (("lo", 1.0 - args.step), ("hi", 1.0 + args.step)):
            d = perturb(base, field, factor)
            if d is None:
                continue
            jobs.append((d, wave, args.t_end, args.t_start))
            keys.append((name, tag))
    jobs.append((base, wave, args.t_end, args.t_start))
    keys.append(("__base__", "mid"))

    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        results = list(ex.map(_job, jobs))
    got = {k: r for k, r in zip(keys, results)}

    ref = got[("__base__", "mid")]
    print(f"\nreference design, ballast trimmed to {WL_FRACTION:.0%} up the {WL_COMPONENT}, "
          f"sea = {args.preset}")
    print(f"  ballast {base.m_ballast * 1e3:.0f} g   pipe {base.pipe_len * 1e2:.0f} cm x "
          f"{base.pipe_d * 1e3:.0f} mm   foam {base.foam_h * 1e2:.0f} x {base.foam_d * 1e3:.0f} mm   "
          f"rod {base.rod_len * 1e2:.0f} cm")
    print(f"  GM {ref['gm'] * 1e2:.1f} cm   T_pitch {ref['t_pitch']:.2f} s   T_heave {ref['t_heave']:.2f} s   "
          f"tilt {ref['tilt']:.2f} deg RMS   rate {ref['tilt_rate']:.1f} deg/s   mass {ref['mass'] * 1e3:.0f} g")

    rows = []
    for name, (_, label) in FEATURES.items():
        lo, hi = got.get((name, "lo")), got.get((name, "hi"))
        if lo is None or hi is None:
            rows.append((label, None))
            continue
        rows.append((label, {
            "gm": elasticity(lo["gm"], hi["gm"], args.step),
            "t_pitch": elasticity(lo["t_pitch"], hi["t_pitch"], args.step),
            "tilt": elasticity(lo["tilt"], hi["tilt"], args.step),
            "tilt_rate": elasticity(lo["tilt_rate"], hi["tilt_rate"], args.step),
        }))

    print(f"\nelasticities at +/-{args.step:.0%}, ranked by |d ln tilt / d ln x|")
    print(f"  {'feature':22s} {'GM':>8s} {'T_pitch':>9s} {'tilt':>8s} {'tilt rate':>10s}")
    ranked = sorted(
        rows,
        key=lambda r: -abs(r[1]["tilt"]) if r[1] and math.isfinite(r[1]["tilt"]) else 0.0,
    )
    for label, e in ranked:
        if e is None:
            print(f"  {label:22s} {'-- cannot be trimmed to the waterline --':>40s}")
            continue
        fmt = lambda v: f"{v:+8.2f}" if math.isfinite(v) else f"{'n/a':>8s}"  # noqa: E731
        print(f"  {label:22s} {fmt(e['gm'])} {fmt(e['t_pitch']):>9s} {fmt(e['tilt'])} {fmt(e['tilt_rate']):>10s}")
    print("\n  read as: a 1% increase in the feature gives this % change in the quantity.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
