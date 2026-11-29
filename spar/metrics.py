"""What the camera actually does -- the headline output.

Tilt rate gets equal billing with tilt on purpose.  A slow lean is invisible in 360
footage because the stabiliser simply re-levels the horizon; it is the *rate* that
outruns the stabiliser and shows up as horizon wobble and warping artefacts.  A
design that halves the tilt while doubling its frequency is not an improvement.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, asdict, field

import numpy as np

from .body import Body, Design
from .hydrostatics import solve_equilibrium
from .morison import Environment, Options
from .sim import SimResult, simulate
from .waves import WaveField


def rms(x: np.ndarray) -> float:
    x = np.asarray(x, dtype=float)
    return float(np.sqrt(np.mean((x - x.mean()) ** 2))) if x.size else float("nan")


def detrend(x: np.ndarray, t: np.ndarray | None = None) -> np.ndarray:
    """Remove a linear trend.

    A buoy on no mooring drifts: the waves carry a mean second-order force, and
    nothing holds the buoy against it.  That drift is real and is reported on its
    own as a speed, but it is not what shakes the camera, and leaving it in would
    let a slow translation across the lake masquerade as sway.
    """
    x = np.asarray(x, dtype=float)
    if x.size < 3:
        return x - x.mean() if x.size else x
    t = np.arange(x.size, dtype=float) if t is None else np.asarray(t, dtype=float)
    a, b = np.polyfit(t, x, 1)
    return x - (a * t + b)


def harmonic_amplitude(x: np.ndarray, t: np.ndarray, omega: float) -> float:
    """Amplitude of the component of ``x(t)`` at angular frequency ``omega``.

    A single Fourier coefficient, which is exactly the right tool for a
    response-at-the-wave-frequency question: it ignores the mean, any drift trend
    and its curvature, and any response at other frequencies, without needing a
    filter whose passband would have to be argued about.
    """
    x = np.asarray(x, dtype=float)
    t = np.asarray(t, dtype=float)
    if x.size < 4:
        return float("nan")
    phasor = np.exp(-1j * omega * t)
    return float(2.0 * np.abs(np.sum((x - x.mean()) * phasor)) / x.size)


def drift_speed(x: np.ndarray, t: np.ndarray) -> float:
    """Mean horizontal drift, m/s, as the slope of a straight line through x(t)."""
    x = np.asarray(x, dtype=float)
    t = np.asarray(t, dtype=float)
    if x.size < 3:
        return float("nan")
    return float(np.polyfit(t, x, 1)[0])


def peak(x: np.ndarray) -> float:
    """Largest excursion from the mean."""
    x = np.asarray(x, dtype=float)
    return float(np.max(np.abs(x - x.mean()))) if x.size else float("nan")


@dataclass
class Spectrum:
    f: np.ndarray
    psd: np.ndarray
    f_peak: float = float("nan")

    @classmethod
    def of(cls, signal: np.ndarray, dt: float, nperseg: int | None = None) -> "Spectrum":
        from scipy.signal import welch

        sig = np.asarray(signal, dtype=float)
        sig = sig - sig.mean()
        if sig.size < 16:
            return cls(np.zeros(1), np.zeros(1))
        if nperseg is None:
            nperseg = int(min(sig.size, max(256, 2 ** int(math.log2(sig.size / 4)))))
        f, p = welch(sig, fs=1.0 / dt, nperseg=nperseg)
        fp = float(f[int(np.argmax(p))]) if p.size else float("nan")
        return cls(f, p, fp)

    @property
    def t_peak(self) -> float:
        return 1.0 / self.f_peak if self.f_peak > 0 else float("inf")


@dataclass
class CameraMetrics:
    """Everything the design search and the report need, in display units."""

    tilt_rms_deg: float = float("nan")
    tilt_peak_deg: float = float("nan")
    tilt_rate_rms_dps: float = float("nan")
    tilt_rate_peak_dps: float = float("nan")
    sway_rms_cm: float = float("nan")
    sway_peak_cm: float = float("nan")
    heave_rms_cm: float = float("nan")
    heave_peak_cm: float = float("nan")
    f_tilt_peak: float = float("nan")
    f_rate_peak: float = float("nan")
    f_sway_peak: float = float("nan")
    clearance_min_cm: float = float("nan")
    submerged_fraction: float = 0.0
    camera_height_cm: float = float("nan")
    drift_speed_cm_s: float = float("nan")
    spectra: dict[str, Spectrum] = field(default_factory=dict, repr=False)

    def as_row(self) -> dict:
        d = asdict(self)
        d.pop("spectra", None)
        return d


def camera_metrics(res: SimResult, spectra: bool = True) -> CameraMetrics:
    """Reduce a run to the camera's motion statistics."""
    m = res.mask
    t = res.t[m]
    if t.size < 8:
        return CameraMetrics()
    x_cam, z_cam = res.camera_path()
    x_cam, z_cam = x_cam[m], z_cam[m]
    tilt = res.tilt_deg[m]
    rate = res.tilt_rate_deg[m]

    eta_cam = np.array([float(res.env.wave.eta(np.array([xx]), float(tt))[0]) for xx, tt in zip(x_cam, t)])
    clearance = z_cam - eta_cam
    sway = detrend(x_cam, t)  # the oscillation, with the free drift taken out

    dt = float(np.median(np.diff(t))) if t.size > 2 else res.dt
    out = CameraMetrics(
        tilt_rms_deg=rms(tilt),
        tilt_peak_deg=peak(tilt),
        tilt_rate_rms_dps=rms(rate),
        tilt_rate_peak_dps=peak(rate),
        sway_rms_cm=rms(sway) * 100.0,
        sway_peak_cm=peak(sway) * 100.0,
        heave_rms_cm=rms(z_cam) * 100.0,
        heave_peak_cm=peak(z_cam) * 100.0,
        clearance_min_cm=float(clearance.min()) * 100.0,
        submerged_fraction=float(np.mean(clearance < 0.0)),
        camera_height_cm=float(z_cam.mean()) * 100.0,
        drift_speed_cm_s=drift_speed(x_cam, t) * 100.0,
    )
    if spectra:
        sp = {
            "tilt": Spectrum.of(tilt, dt),
            "tilt_rate": Spectrum.of(rate, dt),
            "sway": Spectrum.of(sway, dt),
            "heave": Spectrum.of(z_cam, dt),
        }
        out.spectra = sp
        out.f_tilt_peak = sp["tilt"].f_peak
        out.f_rate_peak = sp["tilt_rate"].f_peak
        out.f_sway_peak = sp["sway"].f_peak
    return out


def run_design(
    design: Design,
    wave: WaveField,
    t_end: float = 90.0,
    dt: float = 0.005,
    wind_speed: float = 0.0,
    gust: float = 0.0,
    options: Options | None = None,
    **kw,
) -> tuple[SimResult, CameraMetrics]:
    """Build, simulate and score a design in one call."""
    body = Body(design)
    env = Environment(wave, wind_speed=wind_speed, gust_intensity=gust)
    res = simulate(body, env, t_end=t_end, dt=dt, options=options, **kw)
    return res, camera_metrics(res)


# -- response amplitude operators -------------------------------------------


@dataclass
class RAO:
    periods: np.ndarray
    tilt_per_amp: np.ndarray  # deg per metre of wave amplitude
    sway_per_amp: np.ndarray  # metres per metre -- dimensionless
    heave_per_amp: np.ndarray
    rate_per_amp: np.ndarray  # deg/s per metre
    wave_slope: np.ndarray  # deg, the long-wave tilt target
    height: float = 0.06

    def worst(self) -> tuple[float, float]:
        i = int(np.argmax(self.tilt_per_amp))
        return float(self.periods[i]), float(self.tilt_per_amp[i])


def rao_sweep(
    design: Design,
    periods: np.ndarray,
    height: float = 0.06,
    depth: float = 5.0,
    cycles: int = 22,
    settle: int = 12,
    dt: float = 0.004,
    progress=None,
) -> RAO:
    """Steady-state response to regular waves, period by period.

    Each period is run for ``cycles`` wave cycles and scored over the last
    ``cycles - settle`` of them, by which point the transient at the natural
    periods has rung down.  The response is only linear in wave height to the
    extent that drag allows, so the height matters; it is reported with the curve.
    """
    body = Body(design)
    hyd = solve_equilibrium(body)
    if not hyd.floats:
        raise ValueError(f"design does not float: {hyd.note}")
    periods = np.atleast_1d(np.asarray(periods, dtype=float))
    n = periods.size
    tilt = np.zeros(n)
    sway = np.zeros(n)
    heave = np.zeros(n)
    rate = np.zeros(n)
    slope = np.zeros(n)
    amp = 0.5 * height

    for i, tp in enumerate(periods):
        wave = WaveField.regular(height, float(tp), depth)
        t_end = cycles * float(tp)
        t_start = settle * float(tp)
        env = Environment(wave)
        res = simulate(
            body, env, t_end=t_end, dt=dt, t_start=t_start,
            t_ramp=min(4.0 * float(tp), 0.5 * t_start), sample=min(0.02, tp / 40.0),
        )
        m = res.mask
        x_cam, z_cam = res.camera_path()
        # A harmonic response of amplitude A has RMS A/sqrt(2).
        k = math.sqrt(2.0)
        tilt[i] = k * rms(res.tilt_deg[m]) / amp
        rate[i] = k * rms(res.tilt_rate_deg[m]) / amp
        sway[i] = k * rms(detrend(x_cam[m], res.t[m])) / amp
        heave[i] = k * rms(z_cam[m]) / amp
        slope[i] = math.degrees(float(wave.k[0]) * amp) / amp
        if progress:
            progress(i + 1, n, float(tp))

    return RAO(periods, tilt, sway, heave, rate, slope, height)
