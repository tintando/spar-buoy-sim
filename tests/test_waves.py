"""Waves: dispersion, spectra and the depth decay the strip loads depend on."""

from __future__ import annotations

import math

import numpy as np
import pytest

from spar.components import G, RHO_WATER
from spar.waves import (
    PRESETS,
    WaveField,
    depth_factors,
    fetch_limited,
    jonswap,
    wave_number,
)


def test_dispersion_satisfies_its_own_equation():
    for T in (0.5, 1.0, 1.4, 2.5, 6.0, 12.0):
        w = 2 * math.pi / T
        for h in (1.0, 5.0, 40.0):
            k = float(wave_number(w, h)[0])
            assert G * k * math.tanh(k * h) == pytest.approx(w**2, rel=1e-10)


def test_deep_water_limit():
    """In deep water k -> w^2/g."""
    w = 2 * math.pi / 1.2
    k = float(wave_number(w, 500.0)[0])
    assert k == pytest.approx(w**2 / G, rel=1e-6)


def test_shallow_water_limit():
    """In shallow water the celerity tends to sqrt(gh)."""
    h = 2.0
    T = 60.0
    w = 2 * math.pi / T
    k = float(wave_number(w, h)[0])
    assert w / k == pytest.approx(math.sqrt(G * h), rel=1e-3)


def test_lake_wavelength_matches_the_design_brief():
    """T = 1.2 s gives lambda = 2.25 m -- the number the whole layout rests on."""
    f = WaveField.regular(0.10, 1.2, 5.0)
    assert f.wavelength == pytest.approx(2.25, abs=0.01)


def test_orbital_motion_decays_to_six_percent_at_one_metre():
    """The other framing number: at T = 1.2 s there is almost nothing at 1 m down."""
    f = WaveField.regular(0.10, 1.2, 5.0)
    surface = f.orbital_amplitude(0.0)
    deep = f.orbital_amplitude(-1.0)
    assert deep / surface == pytest.approx(0.06, abs=0.015)


def test_depth_factors_match_the_hyperbolic_definitions():
    k = np.array([0.5, 2.0, 8.0])
    h = 5.0
    for z in (0.0, -0.3, -1.0, -3.0):
        fc, fs, fp = depth_factors(k, np.array(z), h)
        assert fc == pytest.approx(np.cosh(k * (z + h)) / np.sinh(k * h), rel=1e-9)
        assert fs == pytest.approx(np.sinh(k * (z + h)) / np.sinh(k * h), rel=1e-9)
        assert fp == pytest.approx(np.cosh(k * (z + h)) / np.cosh(k * h), rel=1e-9)


def test_depth_factors_stay_finite_for_large_kh():
    """sinh(kh) overflows long before the physics does."""
    k = np.array([50.0, 200.0])
    fc, fs, fp = depth_factors(k, np.array(-0.5), 50.0)
    assert np.all(np.isfinite(fc)) and np.all(np.isfinite(fs)) and np.all(np.isfinite(fp))
    assert np.all(fc >= 0)


def test_kinematics_satisfy_continuity():
    """du/dx + dw/dz = 0 for an incompressible, irrotational wave."""
    f = WaveField.regular(0.10, 1.4, 5.0)
    x, z, t, e = 0.37, -0.4, 1.1, 1e-5
    ux1 = f.kinematics(np.array([x + e]), np.array([z]), t)[0][0]
    ux0 = f.kinematics(np.array([x - e]), np.array([z]), t)[0][0]
    wz1 = f.kinematics(np.array([x]), np.array([z + e]), t)[1][0]
    wz0 = f.kinematics(np.array([x]), np.array([z - e]), t)[1][0]
    assert (ux1 - ux0) / (2 * e) + (wz1 - wz0) / (2 * e) == pytest.approx(0.0, abs=1e-6)


def test_accelerations_are_the_time_derivatives_of_the_velocities():
    f = WaveField.irregular(0.12, 1.5, 5.0, n=12, seed=4)
    x, z, t, e = np.array([0.2]), np.array([-0.35]), 2.3, 1e-6
    u1, w1, *_ = f.kinematics(x, z, t + e)
    u0, w0, *_ = f.kinematics(x, z, t - e)
    _, _, du, dw = f.kinematics(x, z, t)
    assert du[0] == pytest.approx((u1[0] - u0[0]) / (2 * e), rel=1e-4)
    assert dw[0] == pytest.approx((w1[0] - w0[0]) / (2 * e), rel=1e-4)


def test_eta_slope_is_the_derivative_of_eta():
    f = WaveField.irregular(0.15, 1.3, 5.0, n=16, seed=9)
    x, t, e = 0.8, 3.0, 1e-6
    num = (f.eta(np.array([x + e]), t)[0] - f.eta(np.array([x - e]), t)[0]) / (2 * e)
    assert f.slope(np.array([x]), t)[0] == pytest.approx(num, rel=1e-4)


def test_dynamic_pressure_at_the_surface_equals_rho_g_eta():
    f = WaveField.regular(0.10, 1.4, 5.0)
    for t in (0.0, 0.3, 0.9):
        p = f.dynamic_pressure(np.array([0.0]), np.array([0.0]), t)[0]
        assert p == pytest.approx(RHO_WATER * G * f.eta(np.array([0.0]), t)[0], rel=1e-9)


def test_irregular_spectrum_reproduces_its_significant_height():
    for hs, tp in ((0.05, 1.0), (0.10, 1.4), (0.30, 2.2)):
        f = WaveField.irregular(hs, tp, 5.0, n=64, seed=1)
        assert f.significant_height() == pytest.approx(hs, rel=1e-6)


def test_irregular_seed_is_repeatable():
    a = WaveField.irregular(0.1, 1.4, 5.0, n=24, seed=77)
    b = WaveField.irregular(0.1, 1.4, 5.0, n=24, seed=77)
    c = WaveField.irregular(0.1, 1.4, 5.0, n=24, seed=78)
    assert np.allclose(a.eta(np.array([0.0, 1.0]), 3.0), b.eta(np.array([0.0, 1.0]), 3.0))
    assert not np.allclose(a.eta(np.array([0.0, 1.0]), 3.0), c.eta(np.array([0.0, 1.0]), 3.0))


def test_jonswap_peaks_at_the_peak_period():
    tp = 1.4
    w = np.linspace(0.5, 20.0, 4000)
    s = jonswap(w, 0.1, tp)
    assert w[int(np.argmax(s))] == pytest.approx(2 * math.pi / tp, rel=0.02)


def test_jonswap_is_peakier_than_pierson_moskowitz():
    w = np.linspace(1.0, 20.0, 2000)
    j = jonswap(w, 0.1, 1.4, gamma=3.3)
    pm = jonswap(w, 0.1, 1.4, gamma=1.0)
    assert j.max() / np.trapezoid(j, w) > pm.max() / np.trapezoid(pm, w)


def test_fetch_limited_growth_is_monotone_and_plausible():
    hs1, tp1 = fetch_limited(5.0, 500.0)
    hs2, tp2 = fetch_limited(5.0, 2000.0)
    hs3, tp3 = fetch_limited(9.0, 2000.0)
    assert hs2 > hs1 and tp2 > tp1          # longer fetch, bigger waves
    assert hs3 > hs2 and tp3 > tp2          # more wind, bigger waves
    assert 0.02 < hs1 < 0.5 and 0.5 < tp1 < 4.0   # lake-sized, not ocean-sized


def test_presets_span_the_lake_range():
    hs = [PRESETS[k][0] for k in ("glassy", "ripple", "light-chop", "breezy", "windy")]
    assert hs == sorted(hs)
    assert hs[0] < 0.03 and hs[-1] > 0.25


def test_still_water_is_exactly_still():
    f = WaveField.still()
    assert f.is_still
    assert f.eta(np.array([0.0, 5.0]), 3.3).tolist() == [0.0, 0.0]
    assert f.eta_bound == 0.0


def test_eta_bound_really_bounds_eta():
    f = WaveField.irregular(0.2, 1.6, 5.0, n=32, seed=5)
    x = np.linspace(-20, 20, 2000)
    for t in np.linspace(0, 20, 40):
        assert np.max(np.abs(f.eta(x, t))) <= f.eta_bound + 1e-12
