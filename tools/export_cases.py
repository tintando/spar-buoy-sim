#!/usr/bin/env python
"""Write ``tests/reference_cases.json`` from the Python engine.

The web simulator runs these same cases through its JavaScript port and compares.
That is the only thing stopping the two implementations drifting apart: the page is
a second implementation of the same physics, and a second implementation always
diverges eventually unless something checks.

Cases are layered so a failure localises: geometry first, then statics, then wave
kinematics, then one full force assembly, then a short deterministic integration.
If the segment table disagrees there is no point looking at the accelerations.
"""

from __future__ import annotations

import json
import math
import sys
from dataclasses import asdict
from datetime import date
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from spar import __version__
from spar.body import Body, Design
from spar.components import G, RHO_AIR, RHO_WATER, CameraSpec, FoamStack
from spar.hydrostatics import solve_equilibrium
from spar.metrics import camera_metrics, rms
from spar.morison import Environment, ForceModel
from spar.sim import initial_state, simulate
from spar.waves import WaveField

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "reference_cases.json"


def design_json(d: Design) -> dict:
    out = {k: v for k, v in asdict(d).items() if k != "camera"}
    out["camera"] = asdict(d.camera)
    return out


def wave_json(w: WaveField) -> dict:
    return {
        "amp": w.amp.tolist(),
        "omega": w.omega.tolist(),
        "phase": w.phase.tolist(),
        "depth": w.depth,
        "label": w.label,
        "hs": w.hs,
        "tp": w.tp,
    }


def r(x, n=10):
    if isinstance(x, (list, tuple, np.ndarray)):
        return [r(v, n) for v in np.asarray(x).tolist()]
    if isinstance(x, (bool, str)) or x is None:
        return x
    v = float(x)
    return None if not math.isfinite(v) else round(v, n)


# -- the designs the cases are built from ------------------------------------

DESIGNS: dict[str, Design] = {
    "default": Design(n_strips=160),
    # Ballast trimmed to 60% up the foam. At the field default of 1.5 kg this stack
    # used to float on the rod; with the rod displacing nothing there is nothing
    # above the foam to hold it, so it sank until the *camera* crossed the surface
    # -- a 179 cm draft and a lens 6 cm under water. Re-based, not deleted: it is
    # what pins the free-decay periods and one force assembly.
    "slim-foam": Design(foam_d=0.060, m_ballast=0.973, n_strips=160),
    "flooded-pipe": Design(pipe_len=1.0, pipe_d=0.063, foam_h=0.35, foam_d=0.120,
                           m_ballast=0.6, rod_len=0.3, pipe_flooded=True, n_strips=160),
    # Same story, and this one was already drowning its camera before the rod
    # stopped displacing. Ballast trimmed to the same 60% up the foam.
    "long-spar": Design(pipe_len=1.5, pipe_d=0.032, foam_h=0.12, foam_d=0.090,
                        m_ballast=0.937, rod_len=0.4, n_strips=160),
    "big-foam": Design(foam_h=0.30, foam_d=0.140, m_ballast=3.0, rod_len=0.9, n_strips=160),
    # An explicit wall, off the nominal table. The web page lets the wall be dragged
    # freely, so the override path needs pinning against Python too -- otherwise the
    # cases only ever exercise `pipe_wall` falling back to the standard sizes.
    "custom-wall": Design(pipe_d=0.050, pipe_wall_mm=1.5, n_strips=160),
    # Foam placed explicitly, in two runs with bare pipe below, between and above
    # them -- geometry the foam_h/foam_d shorthand cannot express at all. This is what
    # pins the interleaved segment list and the per-name freeboard/submergence
    # aggregation: three segments here are called "pipe".
    "stacked-foam": Design(pipe_len=0.90, pipe_d=0.025, pipe_wall_mm=1.5, pipe_flooded=True,
                           m_ballast=2.394, rod_len=1.14, foam_h=0.24, foam_d=0.1195,
                           foam_stacks=(FoamStack(at=0.131, d=0.1195, n=5),
                                        FoamStack(at=0.50, d=0.1195, n=3)),
                           n_strips=160),
    # A stack sitting on the bottom of a *sealed* pipe, which is the one case where
    # the end caps land on a foam segment rather than a bare one. Get that hand-off
    # wrong in either engine and 158 g goes missing from the mass; nothing else in
    # the case set would notice.
    "foam-at-the-keel": Design(foam_stacks=(FoamStack(at=0.0, d=0.090, n=7),), n_strips=160),
    # The old `camera-1m5` hardware, and the one case whose waterline rests on the wall
    # annulus of a *flooded* pipe: 1.11 cm^2 of waterplane against the 19.6 cm^2 of
    # the same pipe sealed. Everything the two engines compute at the surface --
    # A_wp, I_wp, the heave stiffness, the partial strip either side of it -- is
    # taking the flooded branch here and nowhere else in this table, and at 1.11 cm^2
    # a disagreement of a fraction of a percent in the wall thickness would show up
    # as whole seconds of heave period.
    "flooded-wall-waterline": Design(
        m_ballast=2.366, pipe_len=0.90, pipe_d=0.025, pipe_wall_mm=1.5, pipe_flooded=True,
        rod_len=1.14, rod_d=0.023, foam_h=0.24, foam_d=0.1195,
        foam_stacks=(FoamStack(at=0.174, d=0.1195, n=8),),
        camera=CameraSpec(mass=0.200, height=0.124, lens_at=0.062), n_strips=160),
    # The shipped `lake-1m`: the only case with a pipe flooded below the foam top and
    # sealed above it -- the caps riding on the first sealed run, the waterline on a
    # sealed pipe above a flooded one -- a stick priced whole (`rod_mass`) and an
    # optical centre off the camera's middle (`lens_at`).
    "lake-1m": Design.from_preset("lake-1m"),
}


def geometry_cases() -> list[dict]:
    cases = []
    for name, d in DESIGNS.items():
        body = Body(d)
        segs = [
            {
                "name": s.name,
                "s0": r(s.s0), "s1": r(s.s1),
                "d_outer": r(s.d_outer), "d_inner": r(s.d_inner), "d_flood": r(s.d_flood),
                "flooded": s.flooded,
                "shape": s.shape,
                "a_wp_mid": r(s.a_wp_at(s.s_cg)), "a_wp_quarter": r(s.a_wp_at(s.s0 + 0.25 * s.length)),
                "i_wp_quarter": r(s.i_wp_at(s.s0 + 0.25 * s.length)),
                "i_transverse": r(s.i_transverse),
                "heave_added_mass": r(s.heave_added_mass(RHO_WATER)),
                "end_drag_area": r(s.end_drag_area),
                "mass": r(s.mass),
                "a_disp": r(s.a_disp), "a_ext": r(s.a_ext), "a_int": r(s.a_int),
                "i_wp": r(s.i_wp),
            }
            for s in body.segments
        ]
        cases.append({
            "name": name,
            "design": design_json(d),
            "expect": {
                "segments": segs,
                "m_struct": r(body.m_struct),
                "s_cg_struct": r(body.s_cg_struct),
                "i_struct": r(body.i_struct),
                "s_top": r(body.s_top),
                "s_camera": r(body.s_camera),
            },
        })
    return cases


def hydrostatics_cases() -> list[dict]:
    cases = []
    for name, d in DESIGNS.items():
        body = Body(d)
        h = solve_equilibrium(body)
        cases.append({
            "name": name,
            "design": design_json(d),
            "expect": {
                "floats": h.floats,
                "draft": r(h.draft), "z0": r(h.z0),
                "volume": r(h.volume),
                "mass": r(h.mass), "mass_struct": r(h.mass_struct),
                "mass_entrained": r(h.mass_entrained),
                "a_wp": r(h.a_wp), "i_wp": r(h.i_wp),
                "kb": r(h.kb), "kg": r(h.kg), "kg_inertial": r(h.kg_inertial),
                "bm": r(h.bm), "gm": r(h.gm),
                "i_pitch": r(h.i_pitch), "a33": r(h.a33), "a55": r(h.a55),
                "t_heave": r(h.t_heave), "t_pitch": r(h.t_pitch),
                "waterline_component": h.waterline_component,
                "camera_height": r(h.camera_height),
            },
        })
    return cases


def wave_cases() -> list[dict]:
    fields = {
        "regular-1.2s": WaveField.regular(0.10, 1.2, 5.0),
        "regular-long": WaveField.regular(0.10, 12.0, 5.0),
        "regular-short": WaveField.regular(0.02, 0.45, 5.0),
        "light-chop": WaveField.from_preset("light-chop", n=16, seed=12345),
        "breezy-deep": WaveField.irregular(0.20, 1.8, 20.0, n=12, seed=99),
    }
    cases = []
    for name, w in fields.items():
        queries = []
        for x, z, t in [(0.0, 0.0, 0.0), (0.37, -0.25, 1.1), (-1.4, -0.9, 2.7), (2.2, -2.0, 5.3)]:
            u, ww, du, dw = w.kinematics(np.array([x]), np.array([z]), t)
            queries.append({
                "x": x, "z": z, "t": t,
                "expect": {
                    "eta": r(float(w.eta(np.array([x]), t)[0])),
                    "slope": r(float(w.slope(np.array([x]), t)[0])),
                    "u": r(float(u[0])), "w": r(float(ww[0])),
                    "du": r(float(du[0])), "dw": r(float(dw[0])),
                    "p_dyn": r(float(w.dynamic_pressure(np.array([x]), np.array([z]), t)[0])),
                },
            })
        cases.append({
            "name": name,
            "wave": wave_json(w),
            "expect": {
                "k": r(w.k.tolist()),
                "wavelength": r(w.wavelength),
                "eta_bound": r(w.eta_bound),
                "significant_height": r(w.significant_height()),
            },
            "queries": queries,
        })
    return cases


def force_cases() -> list[dict]:
    """One full assembly of (M_rb + M_a) qdd = Q at a non-trivial state."""
    cases = []
    specs = [
        ("default-still", "default", WaveField.still(5.0), 0.0, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 0.0),
        ("default-wave", "default", WaveField.regular(0.10, 1.4, 5.0), 3.3,
         [0.05, 0.02, 0.06, 0.10, -0.05, 0.08], 0.0),
        ("slim-heeled", "slim-foam", WaveField.regular(0.08, 1.2, 5.0), 2.1,
         [-0.03, -0.01, -0.12, -0.07, 0.03, -0.11], 0.0),
        ("flooded-wave", "flooded-pipe", WaveField.regular(0.12, 1.6, 5.0), 4.7,
         [0.02, 0.03, 0.04, 0.05, 0.02, 0.03], 0.0),
        ("long-spar-wind", "long-spar", WaveField.regular(0.10, 1.4, 5.0), 1.7,
         [0.0, 0.0, 0.03, 0.0, 0.0, 0.0], 6.0),
        ("chop", "default", WaveField.from_preset("light-chop", n=16, seed=12345), 7.9,
         [0.01, -0.02, 0.05, 0.06, -0.04, 0.02], 0.0),
        ("stacked-wave", "stacked-foam", WaveField.regular(0.10, 1.4, 5.0), 3.3,
         [0.04, 0.02, 0.05, 0.09, -0.04, 0.07], 0.0),
        # Heeled and heaved with the surface on 1.11 cm^2 of flooded pipe wall: the
        # partial strip at the waterline is splitting a flooded annulus rather than a
        # solid circle, which no other force case does.
        ("flooded-wall-heeled", "flooded-wall-waterline", WaveField.regular(0.10, 1.4, 5.0), 3.3,
         [0.03, 0.04, 0.07, 0.08, -0.03, 0.06], 0.0),
        ("lake-heeled", "lake-1m", WaveField.regular(0.10, 1.4, 5.0), 2.6,
         [0.02, 0.03, 0.06, 0.07, -0.03, 0.05], 0.0),
    ]
    for name, dkey, wave, t, dstate, wind in specs:
        d = DESIGNS[dkey]
        body = Body(d)
        hyd = solve_equilibrium(body)
        env = Environment(wave, wind_speed=wind)
        fm = ForceModel(body, env, t_ramp=0.0)
        y = initial_state(body, hyd, fm.s_ref) + np.array(dstate)
        qdd, diag = fm.system(t, y, want_diag=True)
        cases.append({
            "name": name,
            "design_key": dkey,
            "design": design_json(d),
            "wave": wave_json(wave),
            "wind_speed": wind,
            "t": t,
            "state": r(y.tolist()),
            "expect": {
                "qdd": r(qdd.tolist()),
                "volume": r(diag["volume"]),
                "m_total": r(diag["m_total"]),
                "s_cb": r(diag["s_cb"]),
                "i_ref": r(diag["i_ref"]),
                "s_ref": r(fm.s_ref),
            },
        })
    return cases


def sim_cases() -> list[dict]:
    """Short, fully deterministic fixed-step RK4 runs, end state compared exactly."""
    cases = []
    specs = [
        ("default-regular", "default", WaveField.regular(0.10, 1.4, 5.0), 4.0, 0.005, 0.0),
        ("slim-regular", "slim-foam", WaveField.regular(0.10, 1.4, 5.0), 4.0, 0.005, 0.0),
        ("long-spar-chop", "long-spar", WaveField.from_preset("light-chop", n=16, seed=12345),
         6.0, 0.005, 0.0),
        ("flooded-regular", "flooded-pipe", WaveField.regular(0.12, 1.6, 5.0), 4.0, 0.005, 0.0),
        ("default-wind", "default", WaveField.regular(0.06, 1.2, 5.0), 4.0, 0.005, 5.0),
        ("lake-regular", "lake-1m", WaveField.regular(0.10, 1.4, 5.0), 4.0, 0.005, 0.0),
    ]
    for name, dkey, wave, t_end, dt, wind in specs:
        d = DESIGNS[dkey]
        body = Body(d)
        env = Environment(wave, wind_speed=wind)
        res = simulate(body, env, t_end=t_end, dt=dt, t_start=0.0, t_ramp=2.0,
                       sample=dt, record_diag=False)
        x_cam, z_cam = res.camera_path()
        cases.append({
            "name": name,
            "design_key": dkey,
            "design": design_json(d),
            "wave": wave_json(wave),
            "wind_speed": wind,
            "t_end": t_end, "dt": dt, "t_ramp": 2.0,
            "expect": {
                "y_final": r(res.y[-1].tolist()),
                "n_steps": int(round(t_end / dt)),
                "tilt_rms_deg": r(rms(res.tilt_deg)),
                "camera_x_final": r(float(x_cam[-1])),
                "camera_z_final": r(float(z_cam[-1])),
            },
        })
    return cases


def main() -> int:
    doc = {
        "generated": date.today().isoformat(),
        "engine_version": __version__,
        "note": "Generated by tools/export_cases.py -- do not edit by hand.",
        "constants": {"G": G, "RHO_WATER": RHO_WATER, "RHO_AIR": RHO_AIR},
        "tolerances": {
            "geometry": 1e-9,
            "hydrostatics": 1e-6,
            "waves": 1e-9,
            "forces": 1e-7,
            "sim": 1e-5,
        },
        "cases": {
            "geometry": geometry_cases(),
            "hydrostatics": hydrostatics_cases(),
            "waves": wave_cases(),
            "forces": force_cases(),
            "sim": sim_cases(),
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1))
    n = sum(len(v) for v in doc["cases"].values())
    print(f"wrote {OUT}: {n} cases ({', '.join(f'{k}: {len(v)}' for k, v in doc['cases'].items())})")
    print(f"  {OUT.stat().st_size / 1024:.0f} kB")

    # The same cases in the two forms the web simulator wants: the JSON it fetches
    # when served over HTTP, and a plain script that assigns them to a global. A
    # published page may sit behind a policy that blocks fetch, and the self-test
    # is not something that should quietly become unavailable.
    web = ROOT / "web"
    if web.is_dir():
        (web / "reference_cases.json").write_text(OUT.read_text())
        js = web / "cases.js"
        js.write_text(
            "/* Generated by tools/export_cases.py -- do not edit by hand. */\n"
            "window.__SPAR_CASES__ = " + json.dumps(doc, separators=(",", ":")) + ";\n"
        )
        print(f"  mirrored to web/reference_cases.json and web/cases.js")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
