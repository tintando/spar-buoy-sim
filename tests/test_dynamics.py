"""Dynamics: the end-to-end checks that catch an inconsistent force model.

The long-wave test is the important one.  Excitation, restoring, inertia and
geometry all have to be right *together* for a free-floating body to ride a long
wave like a particle of water; almost any sign error or double-count shows up here.
"""

from __future__ import annotations

import math

import numpy as np
import pytest

from spar.body import Body, Design
from spar.components import CameraSpec, FoamStack
from spar.hydrostatics import solve_equilibrium
from spar.metrics import detrend, drift_speed, harmonic_amplitude, rms
from spar.morison import Environment, Options
from spar.sim import decay_period, free_decay, initial_state, simulate
from spar.waves import WaveField

FAST = dict(n_strips=80)

#: The slim-foam fixture, ballast trimmed to 60% up the foam.
#:
#: At the field default of 1.5 kg this stack used to float on the rod.  The rod
#: displaces nothing, so there is now nothing above the foam holding it up and it
#: sinks until the *camera* crosses the surface -- a 179 cm draft and a 2.5 s heave
#: period that is no longer "a slim spar" in any sense.  Trimmed back onto its foam
#: it is the same fixture it always was: the slim-waterplane end of the design
#: space, against the fat 90 mm default.
#:
#: The camera sits 75 cm up, under the metre the named designs must clear.  That is
#: deliberate -- this pins decay periods and strip integration, not buildability.
SLIM_FOAM = dict(foam_d=0.060, m_ballast=0.973)


def _amplitude(x: np.ndarray, t: np.ndarray | None = None) -> float:
    """Harmonic amplitude of a steady response: RMS * sqrt(2), drift removed.

    An unmoored buoy drifts downwave under the mean second-order force, so the
    oscillation has to be separated from the translation before it can be compared
    with an analytic amplitude.
    """
    return math.sqrt(2.0) * rms(detrend(x, t))


# -- 4: zero waves means zero motion ----------------------------------------


def test_still_water_residual_acceleration_is_zero():
    body = Body(Design(**FAST))
    hyd = solve_equilibrium(body)
    from spar.morison import ForceModel

    fm = ForceModel(body, Environment(WaveField.still()))
    qdd, _ = fm.system(0.0, initial_state(body, hyd, fm.s_ref))
    assert np.max(np.abs(qdd)) < 1e-6, "the equilibrium solve and the force model disagree"


def test_no_waves_means_no_drift_and_no_creep():
    body = Body(Design(**FAST))
    res = simulate(body, Environment(WaveField.still()), t_end=40.0, dt=0.005, t_ramp=0.0)
    assert np.max(np.abs(res.y[:, 0])) < 1e-5          # surge
    assert np.max(np.abs(res.y[:, 2])) < 1e-6          # pitch
    drift = abs(res.y[-1, 1] - res.y[0, 1])
    assert drift < 1e-5, f"heave crept by {drift * 1e3:.3f} mm over 40 s"


# -- 3: free decay reproduces the analytic natural periods -------------------


@pytest.mark.parametrize(
    "design",
    [Design(**FAST), Design(**SLIM_FOAM, **FAST), Design(pipe_len=1.3, foam_d=0.075, foam_h=0.18, m_ballast=1.2, **FAST)],
    ids=["default", "slim-foam", "long-pipe"],
)
def test_free_decay_matches_analytic_heave_period(design):
    body = Body(design)
    hyd = solve_equilibrium(body)
    res = free_decay(body, "heave", 0.02, t_end=max(30.0, 12 * hyd.t_heave), dt=0.004, drag=False)
    T, _ = decay_period(res.t, res.y[:, 1] - res.y[-500:, 1].mean())
    assert T == pytest.approx(hyd.t_heave, rel=0.04), f"decay {T:.3f} s vs analytic {hyd.t_heave:.3f} s"


@pytest.mark.parametrize(
    "design",
    [Design(**FAST), Design(**SLIM_FOAM, **FAST)],
    ids=["default", "slim-foam"],
)
def test_free_decay_matches_analytic_pitch_period(design):
    body = Body(design)
    hyd = solve_equilibrium(body)
    res = free_decay(body, "pitch", math.radians(3.0), t_end=max(30.0, 12 * hyd.t_pitch), dt=0.004, drag=False)
    T, _ = decay_period(res.t, res.y[:, 2] - res.y[-500:, 2].mean())
    assert T == pytest.approx(hyd.t_pitch, rel=0.05), f"decay {T:.3f} s vs analytic {hyd.t_pitch:.3f} s"


# -- 7: energy sanity --------------------------------------------------------


def test_undamped_decay_is_bounded_and_does_not_grow():
    """No waves and no drag: the oscillation must neither grow nor decay away."""
    body = Body(Design(**FAST))
    res = free_decay(body, "pitch", math.radians(3.0), t_end=60.0, dt=0.004, drag=False)
    half = res.t.size // 2
    early = np.max(np.abs(res.y[:half, 2]))
    late = np.max(np.abs(res.y[half:, 2]))
    assert late < 1.05 * early, "undamped motion is growing -- energy is being created"
    assert late > 0.80 * early, "undamped motion is dying -- there is numerical damping"


def test_drag_makes_the_decay_monotonic():
    body = Body(Design(**FAST))
    res = free_decay(body, "pitch", math.radians(6.0), t_end=60.0, dt=0.004, drag=True)
    # Peak amplitude per 10 s block must never increase.
    blocks = []
    for a in range(0, 60, 10):
        k = (res.t >= a) & (res.t < a + 10)
        blocks.append(np.max(np.abs(res.y[k, 2])))
    assert all(b2 <= b1 * 1.001 for b1, b2 in zip(blocks, blocks[1:])), blocks
    assert blocks[-1] < 0.6 * blocks[0], "drag barely damped anything"


# -- 5: long-wave limit ------------------------------------------------------


@pytest.mark.parametrize("period,tol", [(12.0, 0.15), (20.0, 0.08)])
def test_long_wave_limit_tilt_follows_the_wave_slope(period, tol):
    """As lambda >> body length the buoy must lie along the surface."""
    design = Design(**FAST)
    wave = WaveField.regular(0.10, period, 5.0)
    body = Body(design)
    res = simulate(body, Environment(wave), t_end=14 * period, dt=0.006,
                   t_start=8 * period, t_ramp=3 * period, sample=period / 120)
    m = res.mask
    tilt = harmonic_amplitude(res.y[m, 2], res.t[m], float(wave.omega[0]))
    slope = 0.05 * float(wave.k[0])
    assert tilt == pytest.approx(slope, rel=tol), f"tilt/slope = {tilt / slope:.3f}"


@pytest.mark.parametrize("period,tol", [(12.0, 0.12), (20.0, 0.06)])
def test_long_wave_limit_sway_follows_the_orbital_motion(period, tol):
    design = Design(**FAST)
    wave = WaveField.regular(0.10, period, 5.0)
    body = Body(design)
    res = simulate(body, Environment(wave), t_end=14 * period, dt=0.006,
                   t_start=8 * period, t_ramp=3 * period, sample=period / 120)
    m = res.mask
    x_cam, z_cam = res.camera_path()
    w = float(wave.omega[0])
    assert harmonic_amplitude(x_cam[m], res.t[m], w) == pytest.approx(wave.orbital_amplitude(0.0), rel=tol)
    assert harmonic_amplitude(z_cam[m], res.t[m], w) == pytest.approx(0.05, rel=tol)


# -- 6: short-wave limit -----------------------------------------------------


SHORT_PERIODS = (0.8, 0.5, 0.32, 0.20)


def _short_wave_response(body, period):
    """Wave-frequency tilt and sway, each as a fraction of what following the
    surface would give (tilt/slope, sway/orbital amplitude)."""
    wave = WaveField.regular(0.02, period, 5.0)
    res = simulate(body, Environment(wave), t_end=40 * period, dt=min(0.002, period / 120),
                   t_start=20 * period, t_ramp=8 * period, sample=period / 60)
    m = res.mask
    x_cam, _ = res.camera_path()
    w = float(wave.omega[0])
    tilt = harmonic_amplitude(res.y[m, 2], res.t[m], w) / (0.01 * float(wave.k[0]))
    sway = harmonic_amplitude(x_cam[m], res.t[m], w) / wave.orbital_amplitude(0.0)
    return tilt, sway


def test_short_wave_limit_response_falls_to_zero():
    """lambda << the body: the pressure field alternates along it and cancels.

    Both transfer functions are normalised by what riding the surface would give,
    so each one starts near 1 in the long-wave limit and has to decay to 0.  They
    decay at different rates -- tilt collapses as soon as the wave is shorter than
    the body, while sway only dies once the wave is short compared with the
    *diameter* of the near-surface section, since until then the foam still feels a
    coherent push.  The test asserts the shape of both, not a single number.
    """
    body = Body(Design(**FAST))
    tilts, sways = zip(*(_short_wave_response(body, T) for T in SHORT_PERIODS))
    assert list(tilts) == sorted(tilts, reverse=True), f"tilt not monotone: {tilts}"
    assert list(sways) == sorted(sways, reverse=True), f"sway not monotone: {sways}"
    # At lambda = 5 cm against a 1.17 m draft and a 9 cm foam, both are done.
    assert tilts[-1] < 0.01, f"tilt/slope = {tilts[-1]:.4f} at T = {SHORT_PERIODS[-1]} s"
    assert sways[-1] < 0.20, f"sway/orbital = {sways[-1]:.4f} at T = {SHORT_PERIODS[-1]} s"


def test_short_waves_do_not_tilt_the_camera():
    """The headline consequence: lake chop shorter than the buoy cannot lean it."""
    body = Body(Design(**FAST))
    tilt, _ = _short_wave_response(body, 0.45)
    assert tilt < 0.05, f"tilt is {tilt:.3f} of the wave slope at T = 0.45 s"


# -- consistency of the machinery -------------------------------------------


def test_rk4_and_rk45_agree():
    body = Body(Design(**FAST))
    wave = WaveField.regular(0.08, 1.4, 5.0)
    kw = dict(t_end=40.0, t_start=20.0, sample=0.02)
    a = simulate(body, Environment(wave), dt=0.004, integrator="rk4", **kw)
    b = simulate(body, Environment(wave), integrator="rk45", **kw)
    assert rms(a.tilt_deg[a.mask]) == pytest.approx(rms(b.tilt_deg[b.mask]), rel=0.03)


def test_halving_the_timestep_changes_little():
    body = Body(Design(**FAST))
    wave = WaveField.regular(0.08, 1.4, 5.0)
    kw = dict(t_end=40.0, t_start=20.0, sample=0.02)
    coarse = simulate(body, Environment(wave), dt=0.008, **kw)
    fine = simulate(body, Environment(wave), dt=0.002, **kw)
    assert rms(coarse.tilt_deg[coarse.mask]) == pytest.approx(rms(fine.tilt_deg[fine.mask]), rel=0.02)


def test_doubling_the_strip_count_changes_little():
    wave = WaveField.regular(0.08, 1.4, 5.0)
    kw = dict(t_end=40.0, dt=0.004, t_start=20.0, sample=0.02)
    a = simulate(Body(Design(n_strips=80)), Environment(wave), **kw)
    b = simulate(Body(Design(n_strips=320)), Environment(wave), **kw)
    assert rms(a.tilt_deg[a.mask]) == pytest.approx(rms(b.tilt_deg[b.mask]), rel=0.03)


def test_drag_limits_the_response_at_resonance():
    """Drag is the only damping in the model, so without it resonance must run away.

    The design is deliberately one with a long uniform pipe at the waterline: on a
    stack whose waterline would wander off a short component, the geometry detunes
    the resonance by itself and the test would pass for the wrong reason.  The wave
    is small for the same reason -- it keeps the undamped case inside the linear
    range long enough to be comparable.
    """
    design = Design(pipe_len=1.6, pipe_d=0.050, foam_h=0.10, foam_d=0.150,
                    m_ballast=1.0, rod_len=0.3, **FAST)
    body = Body(design)
    hyd = solve_equilibrium(body)
    assert hyd.waterline_component == "pipe"
    wave = WaveField.regular(0.005, hyd.t_heave, 5.0)  # driven exactly on heave resonance
    kw = dict(t_end=30 * hyd.t_heave, dt=0.003, t_start=18 * hyd.t_heave, sample=0.02)
    w = float(wave.omega[0])

    wet = simulate(body, Environment(wave), **kw)
    dry = simulate(body, Environment(wave), options=Options(drag=False), **kw)
    z_wet = wet.camera_path()[1][wet.mask]
    z_dry = dry.camera_path()[1][dry.mask]
    a_wet = harmonic_amplitude(z_wet, wet.t[wet.mask], w)

    # The undamped case is measured by its envelope, not by its amplitude at the
    # drive frequency, because with no damping there is no steady state to have an
    # amplitude *of*: the response is the driven motion beating against a free
    # oscillation that never decays, so how much of it lands exactly on the drive
    # frequency inside one window is a matter of where the beat happens to be.
    # That made the old harmonic form of this assertion swing between 2.5x and 8x
    # on a 2% change of drive period or a change of strip count -- it was reading
    # the beat phase, not the damping.  The envelope ratio sits at 40x across the
    # same perturbations, which is the statement actually worth making.
    env_wet = float(np.abs(z_wet - z_wet.mean()).max())
    env_dry = float(np.abs(z_dry - z_dry.mean()).max())

    assert env_dry > 10.0 * env_wet, f"drag is not doing the damping ({env_dry:.4f} vs {env_wet:.4f} m)"
    # And with drag the "resonance" is barely a peak at all -- that is the point of
    # a slim spar: quadratic drag on a small waterplane is very heavy damping.
    assert a_wet < 3.0 * 0.0025, f"heave amplification is {a_wet / 0.0025:.1f}x at resonance"


def test_a_bad_design_resonates_and_a_good_one_does_not():
    """The tool has to be able to tell these apart -- that is its whole job.

    "Good" is a waterline on 1.11 cm^2 of flooded pipe wall, not a foam diameter
    nudged off the default.  It used to be ``Design(foam_d=0.060)``, which floated
    on the rod and reached 4.4 s of heave period that way; with the rod displacing
    nothing that stack sinks until its camera is under water, and its 2.5 s heave
    period is the period of a drowned buoy rather than of a slim one.  The design
    that actually earns the description is written out below -- 2.366 kg under
    90 cm of flooded 25 x 1.5 mm pipe, eight 119.5 mm discs from 17.4 cm up, a
    1.14 m rod -- and gets 11 s for it, eight times the peak period of the chop.
    """
    wave = WaveField.from_preset("light-chop", n=24)
    kw = dict(t_end=100.0, dt=0.005, t_start=30.0)
    bad = Design(foam_d=0.090, **FAST)                      # waterline on fat foam
    good = Design(                                          # waterline on flooded pipe wall
        m_ballast=2.366, pipe_len=0.90, pipe_d=0.025, pipe_wall_mm=1.5, pipe_flooded=True,
        foam_stacks=(FoamStack(at=0.174, d=0.1195, n=8),), rod_len=1.14,
        camera=CameraSpec(mass=0.200, height=0.124, lens_at=0.062), **FAST,
    )
    h_bad = solve_equilibrium(Body(bad))
    h_good = solve_equilibrium(Body(good))
    assert h_bad.t_heave < 2.0              # inside the chop band
    assert h_good.t_heave > 4.0             # well clear -- 11.0 s
    assert h_good.waterline_component == "pipe"
    r_bad = simulate(Body(bad), Environment(wave), **kw)
    r_good = simulate(Body(good), Environment(wave), **kw)
    assert rms(r_bad.tilt_deg[r_bad.mask]) > 2.5 * rms(r_good.tilt_deg[r_good.mask])
