"""Guard the contract the web simulator is checked against.

``tests/reference_cases.json`` is what the JavaScript port self-tests against.  If
the Python engine changes and the file is not regenerated, the web page would keep
agreeing with a stale Python -- so the file is re-derived here and compared.  A
failure means ``uv run python tools/export_cases.py`` needs running, not that the
physics is wrong.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest

from spar.body import Body, Design
from spar.components import CameraSpec, FoamStack
from spar.hydrostatics import solve_equilibrium
from spar.metrics import rms
from spar.morison import Environment, ForceModel
from spar.sim import initial_state, simulate
from spar.waves import WaveField

CASES = Path(__file__).parent / "reference_cases.json"
STALE = "regenerate with: uv run python tools/export_cases.py"


@pytest.fixture(scope="module")
def doc():
    if not CASES.exists():
        pytest.skip(f"{CASES.name} missing; {STALE}")
    return json.loads(CASES.read_text())


def design_of(spec: dict) -> Design:
    kw = dict(spec)
    kw["camera"] = CameraSpec(**kw.pop("camera"))
    # ``asdict`` flattens the nested dataclasses on the way out, so both of them have
    # to be rebuilt on the way back in -- a dict here would be accepted by the
    # dataclass and then fail deep inside ``foam_layout`` on attribute access.
    kw["foam_stacks"] = tuple(FoamStack(**s) for s in kw.get("foam_stacks") or ())
    return Design(**kw)


def wave_of(spec: dict) -> WaveField:
    return WaveField(
        amp=np.array(spec["amp"]), omega=np.array(spec["omega"]),
        phase=np.array(spec["phase"]), depth=spec["depth"],
        label=spec.get("label", ""), hs=spec.get("hs", 0.0), tp=spec.get("tp", 0.0),
    )


def close(actual, expected, tol, what):
    if expected is None:
        assert not math.isfinite(actual), f"{what}: expected non-finite, got {actual}"
        return
    assert actual == pytest.approx(expected, rel=tol, abs=tol), f"{what} ({STALE})"


def test_file_is_present_and_versioned(doc):
    from spar import __version__

    assert doc["engine_version"] == __version__, f"engine version moved on; {STALE}"
    assert sum(len(v) for v in doc["cases"].values()) >= 20


def test_geometry_cases(doc):
    tol = doc["tolerances"]["geometry"]
    for case in doc["cases"]["geometry"]:
        body = Body(design_of(case["design"]))
        exp = case["expect"]
        assert [s.name for s in body.segments] == [s["name"] for s in exp["segments"]]
        for seg, e in zip(body.segments, exp["segments"]):
            for key in ("s0", "s1", "d_outer", "d_inner", "mass", "a_disp", "a_ext", "a_int", "i_wp"):
                close(getattr(seg, key), e[key], tol, f"{case['name']}.{seg.name}.{key}")
            assert seg.flooded == e["flooded"]
        for key in ("m_struct", "s_cg_struct", "i_struct", "s_top", "s_camera"):
            close(getattr(body, key), exp[key], tol, f"{case['name']}.{key}")


def test_hydrostatics_cases(doc):
    tol = doc["tolerances"]["hydrostatics"]
    for case in doc["cases"]["hydrostatics"]:
        hyd = solve_equilibrium(Body(design_of(case["design"])))
        exp = case["expect"]
        assert hyd.floats == exp["floats"]
        assert hyd.waterline_component == exp["waterline_component"]
        for key in ("draft", "z0", "volume", "mass", "mass_struct", "mass_entrained",
                    "a_wp", "i_wp", "kb", "kg", "kg_inertial", "bm", "gm",
                    "i_pitch", "a33", "a55", "t_heave", "t_pitch", "camera_height"):
            close(getattr(hyd, key), exp[key], tol, f"{case['name']}.{key}")


def test_wave_cases(doc):
    tol = doc["tolerances"]["waves"]
    for case in doc["cases"]["waves"]:
        w = wave_of(case["wave"])
        exp = case["expect"]
        assert np.allclose(w.k, exp["k"], rtol=tol, atol=tol), f"{case['name']}.k ({STALE})"
        close(w.wavelength, exp["wavelength"], tol, f"{case['name']}.wavelength")
        close(w.eta_bound, exp["eta_bound"], tol, f"{case['name']}.eta_bound")
        for q in case["queries"]:
            x, z, t = np.array([q["x"]]), np.array([q["z"]]), q["t"]
            u, ww, du, dw = w.kinematics(x, z, t)
            got = {
                "eta": float(w.eta(x, t)[0]), "slope": float(w.slope(x, t)[0]),
                "u": float(u[0]), "w": float(ww[0]), "du": float(du[0]), "dw": float(dw[0]),
                "p_dyn": float(w.dynamic_pressure(x, z, t)[0]),
            }
            for key, val in q["expect"].items():
                close(got[key], val, tol, f"{case['name']}@({q['x']},{q['z']},{q['t']}).{key}")


def test_force_cases(doc):
    tol = doc["tolerances"]["forces"]
    for case in doc["cases"]["forces"]:
        body = Body(design_of(case["design"]))
        env = Environment(wave_of(case["wave"]), wind_speed=case["wind_speed"])
        fm = ForceModel(body, env, t_ramp=0.0)
        qdd, diag = fm.system(case["t"], np.array(case["state"]), want_diag=True)
        exp = case["expect"]
        for i, v in enumerate(exp["qdd"]):
            close(qdd[i], v, tol, f"{case['name']}.qdd[{i}]")
        for key in ("volume", "m_total", "s_cb", "i_ref"):
            close(diag[key], exp[key], tol, f"{case['name']}.{key}")
        close(fm.s_ref, exp["s_ref"], tol, f"{case['name']}.s_ref")


def test_sim_cases(doc):
    tol = doc["tolerances"]["sim"]
    for case in doc["cases"]["sim"]:
        body = Body(design_of(case["design"]))
        env = Environment(wave_of(case["wave"]), wind_speed=case["wind_speed"])
        res = simulate(body, env, t_end=case["t_end"], dt=case["dt"], t_start=0.0,
                       t_ramp=case["t_ramp"], sample=case["dt"])
        exp = case["expect"]
        for i, v in enumerate(exp["y_final"]):
            close(res.y[-1][i], v, tol, f"{case['name']}.y_final[{i}]")
        x_cam, z_cam = res.camera_path()
        close(float(x_cam[-1]), exp["camera_x_final"], tol, f"{case['name']}.camera_x")
        close(float(z_cam[-1]), exp["camera_z_final"], tol, f"{case['name']}.camera_z")
        close(rms(res.tilt_deg), exp["tilt_rms_deg"], tol, f"{case['name']}.tilt_rms")


def test_no_reference_design_rests_its_waterline_on_the_camera(doc):
    """The reference set exists to pin the engines together, not to be buildable.

    Short rods and cameras under a metre are fine here -- several of these fixtures
    have both on purpose.  A waterline on the *camera* is different: it is what the
    stack does after it has run out of buoyancy and sunk past the mast, and pinning
    the two engines to each other in that state pins them to a design that is not
    one.  Three of these cases were in it before the rod stopped displacing.
    """
    for case in doc["cases"]["hydrostatics"]:
        expected = case["expect"]["waterline_component"]
        assert expected != "camera", f"{case['name']}: waterline on the camera; {STALE}"
        assert expected != "rod", (
            f"{case['name']}: waterline on the rod, which displaces nothing and "
            f"cannot carry one; {STALE}"
        )
