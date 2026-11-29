"""Regenerate the numeric tables the docs argue from.

The waterplane table lives in ``README.md`` under "Two numbers that shape the whole
model"; the foam-diameter and rod-length tables live in ``docs/findings.md`` as the
tables of sections 2 and 3.  The prose makes quantitative claims -- "a five-fold
reduction in tilt from one dimension", "the optimum sits at 1.0-1.2 m" -- and a
geometry change silently invalidates every one of them.  This prints them all in
Markdown, from the engine as it currently stands, so the prose can be checked against
the model rather than against the model as it was.
"""

from __future__ import annotations

import argparse
import math
from concurrent.futures import ProcessPoolExecutor

from spar.body import Body, Design
from spar.components import G, RHO_WATER, annulus_area, circle_area
from spar.hydrostatics import solve_equilibrium, trim_ballast
from spar.metrics import camera_metrics
from spar.morison import Environment
from spar.sim import simulate
from spar.waves import WaveField

SIM = dict(t_end=150.0, dt=0.005, t_start=35.0)


def run(design: Design, wave: WaveField) -> tuple:
    body = Body(design)
    hyd = solve_equilibrium(body)
    if not hyd.floats:
        return hyd, None
    res = simulate(body, Environment(wave), **SIM)
    return hyd, camera_metrics(res)


def _job(args):
    return run(*args)


def waterplane_table() -> None:
    """T_heave against the waterplane area of whatever the surface crosses."""
    print("\n### waterplane area vs heave period\n")
    base = Design()
    body = Body(base)
    hyd = solve_equilibrium(body)
    m, a33 = hyd.mass, hyd.a33
    print(f"(one stack, {m:.2f} kg + {a33:.2f} kg heave added mass, scaled across the areas)\n")
    # The rod is *not* a row: it displaces nothing, so the surface can never rest on
    # it.  The slimmest waterplane actually reachable is the wall annulus of a
    # flooded pipe, and that is the last row.
    print("| Waterline on | A_wp | T_heave |")
    print("|---|---|---|")
    rows = [("90 mm foam", circle_area(0.090)), ("75 mm foam", circle_area(0.075)),
            ("50 mm pipe", circle_area(0.050)), ("32 mm pipe", circle_area(0.032)),
            ("flooded 25x1.5 mm pipe wall", annulus_area(0.025, 0.022))]
    for label, a_wp in rows:
        t = 2 * math.pi * math.sqrt((m + a33) / (RHO_WATER * G * a_wp))
        print(f"| {label} | {a_wp * 1e4:.1f} cm² | {t:.2f} s |")

    print("\nthe engine's own answers, foam diameter only changed:\n")
    print("| Foam Ø | Waterline on | A_wp | T_heave | GM |")
    print("|---|---|---|---|---|")
    for fd in (0.140, 0.110, 0.090, 0.075, 0.060):
        h = solve_equilibrium(Body(base.with_(foam_d=fd)))
        print(f"| {fd * 1e3:.0f} mm | {h.waterline_component} | {h.a_wp * 1e4:.1f} cm² | "
              f"{h.t_heave:.2f} s | {h.gm * 1e2:.1f} cm |")


def foam_diameter_table(workers: int) -> None:
    """The headline claim: keep the foam under and let something slim pierce."""
    print("\n### foam diameter, light-chop (Hs 10 cm, Tp 1.4 s)\n")
    wave = WaveField.from_preset("light-chop", n=32)
    base = Design()
    diams = (0.140, 0.110, 0.090, 0.075, 0.060)
    with ProcessPoolExecutor(max_workers=workers) as ex:
        out = list(ex.map(_job, [(base.with_(foam_d=fd), wave) for fd in diams]))
    print("| Foam Ø | Waterline on | A_wp | T_heave | Tilt RMS | Tilt rate | Sway RMS | Dominant |")
    print("|---|---|---|---|---|---|---|---|")
    for fd, (h, m) in zip(diams, out):
        if m is None:
            print(f"| {fd * 1e3:.0f} mm | {h.note} | | | | | | |")
            continue
        dom = "its own pitch mode" if m.f_tilt_peak and abs(m.f_tilt_peak - 1 / h.t_pitch) < 0.1 else "the wave peak"
        print(f"| {fd * 1e3:.0f} mm | {h.waterline_component} | {h.a_wp * 1e4:.1f} cm² | {h.t_heave:.2f} s | "
              f"**{m.tilt_rms_deg:.2f}°** | {m.tilt_rate_rms_dps:.1f} °/s | {m.sway_rms_cm:.1f} cm | {dom} |")


def rod_length_table(workers: int) -> None:
    """Rod length, ballast trimmed so the waterline stays put.

    Held on the **foam**, which is the only member it can be held on here: these
    designs place their discs with the ``foam_h``/``foam_d`` shorthand, so the discs
    butt against the top of the pipe and everything above them is rod, which
    displaces nothing.  There is no waterline on the bare pipe to aim at.

    Two diameters, because the interesting thing about rod length is how differently
    it reads at each: the rod is dead weight at the top of the stack, and how much of
    it the design can carry depends on how much ballast the foam has already demanded.
    """
    print("\n### rod length, ballast trimmed to 40% up the foam, breezy (Hs 20 cm, Tp 1.8 s)\n")
    wave = WaveField.from_preset("breezy", n=32)
    lens = (0.30, 0.50, 0.70, 0.90, 1.10, 1.30, 1.50)
    designs, kept = [], []
    for foam_d in (0.090, 0.060):
        base = Design(pipe_len=1.0, pipe_d=0.050, foam_h=0.21, foam_d=foam_d)
        for L in lens:
            d = base.with_(rod_len=L)
            m = trim_ballast(d, "foam", 0.40)
            if m is None:
                continue
            designs.append((d.with_(m_ballast=m), wave))
            kept.append((foam_d, L))
    with ProcessPoolExecutor(max_workers=workers) as ex:
        out = list(ex.map(_job, designs))
    print("| Foam Ø | Rod | Ballast | GM | T_pitch | Tilt RMS | Tilt rate RMS | Sway RMS | Camera height |")
    print("|---|---|---|---|---|---|---|---|---|")
    for (foam_d, L), (d, _), (h, m) in zip(kept, designs, out):
        head = f"| {foam_d * 1e3:.0f} mm | {L * 1e2:.0f} cm | {d.m_ballast * 1e3:.0f} g |"
        if m is None:
            print(f"{head} – | – | – | – | – | – |")
            continue
        tp = f"{h.t_pitch:.2f} s" if math.isfinite(h.t_pitch) else "– (GM ≤ 0)"
        print(f"{head} {h.gm * 1e2:.1f} cm | {tp} | "
              f"{m.tilt_rms_deg:.2f}° | {m.tilt_rate_rms_dps:.1f} °/s | {m.sway_rms_cm:.1f} cm | "
              f"{h.camera_height * 1e2:.0f} cm |")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--only", default=None, choices=["waterplane", "foam", "rod"])
    args = ap.parse_args()
    if args.only in (None, "waterplane"):
        waterplane_table()
    if args.only in (None, "foam"):
        foam_diameter_table(args.workers)
    if args.only in (None, "rod"):
        rod_length_table(args.workers)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
