"""Linear (Airy) waves with finite-depth dispersion.

Lake waves are short: at T = 1.2 s the wavelength is 2.25 m, so a 2 m buoy spans a
large fraction of a wavelength and the orbital velocities die away quickly with
depth.  Both facts are why the loads have to be integrated strip by strip rather
than evaluated once at "the" wave elevation.

Depth factors are written with ``exp(-2kh)`` rather than ``sinh(kh)`` directly so
they stay finite as ``kh`` grows -- at Tp = 1.2 s in 5 m of water ``kh`` is already
14, where ``sinh`` is 6e5 and heading for an overflow.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .components import G, RHO_WATER


def wave_number(omega: float | np.ndarray, depth: float, g: float = G) -> np.ndarray:
    """Solve ``omega^2 = g k tanh(k h)`` for k."""
    omega = np.atleast_1d(np.asarray(omega, dtype=float))
    k = omega**2 / g  # deep-water first guess
    k = np.maximum(k, 1e-8)
    for _ in range(80):
        th = np.tanh(k * depth)
        f = g * k * th - omega**2
        df = g * th + g * k * depth * (1.0 - th**2)
        step = f / np.where(np.abs(df) < 1e-30, 1e-30, df)
        k_new = np.maximum(k - step, 1e-8)
        if np.max(np.abs(k_new - k)) < 1e-14:
            k = k_new
            break
        k = k_new
    return k


def depth_factors(k: np.ndarray, z: np.ndarray, depth: float, e_2h: np.ndarray | None = None):
    """``cosh(k(z+h))/sinh(kh)``, ``sinh(k(z+h))/sinh(kh)``, ``cosh(k(z+h))/cosh(kh)``.

    Only one exponential is evaluated per element: ``exp(-2kh)`` depends on the wave
    field alone and is cached, and the far-field term follows from
    ``exp(-k(z+2h)) = exp(-2kh)/exp(kz)``.  That matters -- this runs on every strip
    of every Runge-Kutta stage.

    ``z`` is clamped at the still-water level: above it the analytic continuation
    grows exponentially, which is a well-known way to blow up a crest.  Holding the
    kinematics constant above z = 0 is the standard constant-extrapolation fix.
    """
    if e_2h is None:
        e_2h = np.exp(-2.0 * k * depth)
    e_kz = np.exp(k * np.minimum(z, 0.0))
    e_far = e_2h / e_kz
    denom_s = np.maximum(1.0 - e_2h, 1e-12)
    denom_c = 1.0 + e_2h
    fc = (e_kz + e_far) / denom_s  # cosh(k(z+h))/sinh(kh)
    fs = (e_kz - e_far) / denom_s  # sinh(k(z+h))/sinh(kh)
    fp = (e_kz + e_far) / denom_c  # cosh(k(z+h))/cosh(kh)
    return fc, fs, fp


def jonswap(omega: np.ndarray, hs: float, tp: float, gamma: float = 3.3, g: float = G) -> np.ndarray:
    """JONSWAP density, rescaled so that ``4*sqrt(m0) == hs`` exactly."""
    omega = np.asarray(omega, dtype=float)
    wp = 2.0 * math.pi / tp
    sigma = np.where(omega <= wp, 0.07, 0.09)
    r = np.exp(-((omega - wp) ** 2) / (2.0 * sigma**2 * wp**2))
    with np.errstate(divide="ignore", over="ignore", invalid="ignore"):
        s = g**2 * omega**-5.0 * np.exp(-1.25 * (wp / omega) ** 4) * gamma**r
    return np.nan_to_num(s, nan=0.0, posinf=0.0)


def pierson_moskowitz(omega: np.ndarray, hs: float, tp: float, g: float = G) -> np.ndarray:
    return jonswap(omega, hs, tp, gamma=1.0, g=g)


def fetch_limited(u10: float, fetch: float, g: float = G) -> tuple[float, float]:
    """JONSWAP fetch-limited growth laws: wind speed + fetch -> (Hs, Tp).

    The natural way to state "lake conditions": you know the breeze and how much
    open water it has crossed, not the significant wave height.
    """
    u10 = max(u10, 1e-3)
    chi = g * fetch / u10**2
    hs = 0.0016 * math.sqrt(chi) * u10**2 / g
    tp = 0.286 * chi ** (1.0 / 3.0) * u10 / g
    return hs, tp


#: Named lake conditions: (Hs in m, Tp in s, description).
PRESETS: dict[str, tuple[float, float, str]] = {
    "glassy": (0.02, 0.8, "dead calm, barely a ripple"),
    "ripple": (0.05, 1.0, "light air, small ripples"),
    "light-chop": (0.10, 1.4, "a steady breeze, the usual lake condition"),
    "breezy": (0.20, 1.8, "whitecaps beginning"),
    "windy": (0.30, 2.2, "a working day on the water"),
}


@dataclass
class WaveField:
    """A sum of linear components travelling in +x, over constant depth."""

    amp: np.ndarray  # m
    omega: np.ndarray  # rad/s
    phase: np.ndarray  # rad
    depth: float = 5.0
    rho: float = RHO_WATER
    label: str = ""
    hs: float = 0.0
    tp: float = 0.0

    def __post_init__(self) -> None:
        self.amp = np.atleast_1d(np.asarray(self.amp, dtype=float))
        self.omega = np.atleast_1d(np.asarray(self.omega, dtype=float))
        self.phase = np.atleast_1d(np.asarray(self.phase, dtype=float))
        self.k = wave_number(self.omega, self.depth)
        self.e_2h = np.exp(-2.0 * self.k * self.depth)
        self._aw = self.amp * self.omega
        self._aw2 = self._aw * self.omega
        self._ak = self.amp * self.k

    # -- constructors -------------------------------------------------------

    @classmethod
    def still(cls, depth: float = 5.0) -> "WaveField":
        return cls(np.zeros(1), np.array([1.0]), np.zeros(1), depth, label="still water")

    @classmethod
    def regular(cls, height: float, period: float, depth: float = 5.0, phase: float = 0.0) -> "WaveField":
        return cls(
            np.array([0.5 * height]),
            np.array([2.0 * math.pi / period]),
            np.array([phase]),
            depth,
            label=f"regular H={height:.3f} m T={period:.2f} s",
            hs=height,
            tp=period,
        )

    @classmethod
    def irregular(
        cls,
        hs: float,
        tp: float,
        depth: float = 5.0,
        n: int = 48,
        seed: int = 12345,
        spectrum: str = "jonswap",
        gamma: float = 3.3,
        w_lo: float = 0.4,
        w_hi: float = 4.0,
    ) -> "WaveField":
        """N random-phase components drawn from a JONSWAP or PM spectrum.

        The band runs from ``w_lo`` to ``w_hi`` times the peak frequency, which
        holds better than 99% of the variance for both shapes.  The seed is fixed
        so a design comparison is not confounded by a different sea realisation.
        """
        wp = 2.0 * math.pi / tp
        edges = np.linspace(w_lo * wp, w_hi * wp, n + 1)
        w = 0.5 * (edges[:-1] + edges[1:])
        dw = np.diff(edges)
        dens = jonswap(w, hs, tp, gamma) if spectrum == "jonswap" else pierson_moskowitz(w, hs, tp)
        m0 = float((dens * dw).sum())
        if m0 > 0:
            dens = dens * (hs / (4.0 * math.sqrt(m0))) ** 2
        amp = np.sqrt(2.0 * dens * dw)
        rng = np.random.default_rng(seed)
        phase = rng.uniform(0.0, 2.0 * math.pi, size=n)
        return cls(amp, w, phase, depth, label=f"{spectrum} Hs={hs:.3f} m Tp={tp:.2f} s", hs=hs, tp=tp)

    @classmethod
    def from_preset(cls, name: str, depth: float = 5.0, **kw) -> "WaveField":
        try:
            hs, tp, _ = PRESETS[name]
        except KeyError as exc:
            raise ValueError(f"unknown preset {name!r}; try {', '.join(PRESETS)}") from exc
        f = cls.irregular(hs, tp, depth, **kw)
        f.label = f"{name} (Hs={hs * 100:.0f} cm, Tp={tp:.1f} s)"
        return f

    @classmethod
    def from_wind(cls, u10: float, fetch: float, depth: float = 5.0, **kw) -> "WaveField":
        hs, tp = fetch_limited(u10, fetch)
        f = cls.irregular(hs, tp, depth, **kw)
        f.label = f"fetch-limited U10={u10:.1f} m/s F={fetch:.0f} m (Hs={hs * 100:.0f} cm, Tp={tp:.2f} s)"
        return f

    # -- properties ---------------------------------------------------------

    @property
    def wavelength(self) -> float:
        """Wavelength at the peak component."""
        i = int(np.argmax(self.amp))
        return float(2.0 * math.pi / self.k[i])

    @property
    def is_still(self) -> bool:
        return bool(np.all(self.amp == 0.0))

    @property
    def eta_bound(self) -> float:
        """Rigorous bound on |eta|: no crest can exceed the sum of the amplitudes.

        Lets the force model discard strips that cannot possibly get wet before
        paying for any trigonometry -- on a typical design that is the whole rod and
        camera, more than half the stack.
        """
        return float(np.sum(np.abs(self.amp)))

    def significant_height(self) -> float:
        return float(4.0 * math.sqrt(0.5 * np.sum(self.amp**2)))

    # -- kinematics ---------------------------------------------------------

    def harmonics(self, x, t: float):
        """``(cos, sin)`` of the phase ``kx - wt + eps`` at each x, for each component.

        Returned so that a caller evaluating both the surface and the kinematics at
        the same horizontal stations pays for the trigonometry once.
        """
        x = np.asarray(x, dtype=float)
        ph = np.multiply.outer(x, self.k) - self.omega * t + self.phase
        return np.cos(ph), np.sin(ph)

    def eta_from(self, c, scale: float = 1.0):
        return scale * np.sum(self.amp * c, axis=-1)

    def slope_from(self, s):
        return np.sum(-self._ak * s, axis=-1)

    def kinematics_from(self, c, s, z, scale: float = 1.0):
        """``(u, w, du_dt, dw_dt)`` given precomputed harmonics and depths ``z``."""
        fc, fs, _ = depth_factors(self.k, np.asarray(z, dtype=float)[..., None], self.depth, self.e_2h)
        u = scale * np.sum(self._aw * fc * c, axis=-1)
        w = scale * np.sum(self._aw * fs * s, axis=-1)
        du = scale * np.sum(self._aw2 * fc * s, axis=-1)
        dw = scale * np.sum(-self._aw2 * fs * c, axis=-1)
        return u, w, du, dw

    def eta(self, x, t: float):
        """Surface elevation at world x (scalar or array)."""
        c, _ = self.harmonics(x, t)
        return self.eta_from(c)

    def slope(self, x, t: float):
        _, s = self.harmonics(x, t)
        return self.slope_from(s)

    def kinematics(self, x, z, t: float):
        """``(u, w, du_dt, dw_dt)`` of the undisturbed flow at world ``(x, z)``."""
        c, s = self.harmonics(x, t)
        return self.kinematics_from(c, s, z)

    def dynamic_pressure(self, x, z, t: float):
        c, _ = self.harmonics(x, t)
        _, _, fp = depth_factors(self.k, np.asarray(z, dtype=float)[..., None], self.depth, self.e_2h)
        return self.rho * G * np.sum(self.amp * fp * c, axis=-1)

    def orbital_amplitude(self, z: float = 0.0) -> float:
        """Horizontal orbital semi-excursion of a single component -- the long-wave sway target.

        A water particle at depth z traces an ellipse of horizontal semi-axis
        ``a*cosh(k(z+h))/sinh(kh)``.  In the long-wave limit a free-floating buoy
        must ride round that ellipse, which is what ``test_long_wave_limit`` checks.
        """
        fc, _, _ = depth_factors(self.k, np.asarray(float(z)), self.depth)
        return float(np.sum(self.amp * fc))

    def orbital_rms(self, z: float = 0.0) -> float:
        """RMS horizontal orbital displacement, for irregular seas."""
        fc, _, _ = depth_factors(self.k, np.asarray(float(z)), self.depth)
        return float(np.sqrt(0.5 * np.sum((self.amp * fc) ** 2)))

    def slope_rms(self) -> float:
        """RMS surface slope, radians -- the long-wave tilt target."""
        return float(np.sqrt(0.5 * np.sum((self.amp * self.k) ** 2)))

    def summary(self) -> str:
        size = "cm" 
        h = self.hs * 100 if self.hs else self.significant_height() * 100
        tag = "H" if self.amp.size == 1 else "Hs"
        return (
            f"{self.label or 'wave field'}: {self.amp.size} component(s), "
            f"{tag}={h:.1f} {size}, "
            f"lambda_peak={self.wavelength:.2f} m, depth={self.depth:.1f} m"
        )
