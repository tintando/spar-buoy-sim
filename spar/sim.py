"""Time integration of the 3-DOF body, plus the free-decay driver used for validation.

Fixed-step RK4 is the default.  The free surface makes the right-hand side only
piecewise smooth -- a strip's submerged fraction saturates at 0 and 1 -- and an
adaptive integrator responds by cutting its step to nothing around every crossing.
``scipy.solve_ivp`` (RK45) is available through ``integrator="rk45"`` for a
cross-check; the two agree to well under a percent on the metrics.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .body import Body
from .hydrostatics import Hydrostatics, solve_equilibrium
from .morison import Environment, ForceModel, Options
from .waves import WaveField


@dataclass
class SimResult:
    """A run: the state history plus everything needed to interpret it."""

    t: np.ndarray
    y: np.ndarray  # (n, 6) = x, z, theta, vx, vz, omega of the reference point
    body: Body
    env: Environment
    hyd: Hydrostatics
    s_ref: float
    dt: float
    t_start: float = 0.0  # metrics ignore everything before this
    diag: dict[str, np.ndarray] = field(default_factory=dict)

    @property
    def mask(self) -> np.ndarray:
        return self.t >= self.t_start

    def point_path(self, s: float) -> tuple[np.ndarray, np.ndarray]:
        """World (x, z) history of the body point at axis coordinate ``s``."""
        off = s - self.s_ref
        th = self.y[:, 2]
        return self.y[:, 0] + off * np.sin(th), self.y[:, 1] + off * np.cos(th)

    def camera_path(self) -> tuple[np.ndarray, np.ndarray]:
        return self.point_path(self.body.s_camera)

    @property
    def tilt_deg(self) -> np.ndarray:
        return np.degrees(self.y[:, 2])

    @property
    def tilt_rate_deg(self) -> np.ndarray:
        return np.degrees(self.y[:, 5])


def initial_state(body: Body, hyd: Hydrostatics, s_ref: float) -> np.ndarray:
    return np.array([0.0, hyd.z0 + s_ref, 0.0, 0.0, 0.0, 0.0])


def simulate(
    body: Body,
    env: Environment,
    t_end: float = 60.0,
    dt: float = 0.005,
    t_start: float | None = None,
    t_ramp: float = 5.0,
    options: Options | None = None,
    y0: np.ndarray | None = None,
    integrator: str = "rk4",
    sample: float = 0.02,
    record_diag: bool = False,
) -> SimResult:
    """Integrate the buoy forward in a seaway.

    ``t_start`` (default: the ramp plus 10 s) is the point from which metrics are
    taken, so the release transient does not pollute the statistics.
    """
    hyd = solve_equilibrium(body)
    if not hyd.floats:
        raise ValueError(f"design does not float: {hyd.note}")
    fm = ForceModel(body, env, options, t_ramp=t_ramp)
    if y0 is None:
        y0 = initial_state(body, hyd, fm.s_ref)
    if t_start is None:
        t_start = t_ramp + 10.0

    every = max(1, int(round(sample / dt)))

    if integrator == "rk45":
        from scipy.integrate import solve_ivp

        t_eval = np.arange(0.0, t_end + 1e-12, sample)
        sol = solve_ivp(
            fm.rates, (0.0, t_end), y0, t_eval=t_eval, method="RK45",
            rtol=1e-6, atol=1e-8, max_step=0.05,
        )
        if not sol.success:  # pragma: no cover
            raise RuntimeError(f"solve_ivp failed: {sol.message}")
        t, y = sol.t, sol.y.T
    else:
        t, y = _rk4(fm, y0, t_end, dt, every)

    res = SimResult(t=t, y=y, body=body, env=env, hyd=hyd, s_ref=fm.s_ref, dt=dt, t_start=min(t_start, t_end * 0.5))
    if record_diag:
        res.diag = _diagnostics(fm, t, y)
    return res


def _rk4(fm: ForceModel, y0: np.ndarray, t_end: float, dt: float, every: int):
    n = int(round(t_end / dt))
    y = np.array(y0, dtype=float)
    out_t = [0.0]
    out_y = [y.copy()]
    for i in range(n):
        t = i * dt
        k1 = fm.rates(t, y)
        k2 = fm.rates(t + 0.5 * dt, y + 0.5 * dt * k1)
        k3 = fm.rates(t + 0.5 * dt, y + 0.5 * dt * k2)
        k4 = fm.rates(t + dt, y + dt * k3)
        y = y + (dt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
        if not np.all(np.isfinite(y)):  # pragma: no cover
            raise RuntimeError(f"integration diverged at t = {t + dt:.3f} s")
        if (i + 1) % every == 0:
            out_t.append(t + dt)
            out_y.append(y.copy())
    return np.array(out_t), np.array(out_y)


def _diagnostics(fm: ForceModel, t: np.ndarray, y: np.ndarray) -> dict[str, np.ndarray]:
    keys = ("volume", "buoyancy", "s_cb", "s_cg", "waterline_s", "eta_at_body", "m_total")
    acc = {k: np.empty(t.size) for k in keys}
    for i in range(t.size):
        _, d = fm.system(float(t[i]), y[i], want_diag=True)
        for k in keys:
            acc[k][i] = d[k]
    return acc


# -- free decay -------------------------------------------------------------


def free_decay(
    body: Body,
    mode: str = "heave",
    offset: float = 0.05,
    t_end: float = 60.0,
    dt: float = 0.005,
    depth: float = 5.0,
    drag: bool = True,
) -> SimResult:
    """Release the buoy from an offset in still water and let it ring down.

    ``offset`` is metres for heave and radians for pitch.  Used by the validation
    suite to confirm that the measured period matches the analytic one from
    :mod:`spar.hydrostatics`, which exercises the mass, added mass and restoring
    terms together in a way no single formula does.
    """
    hyd = solve_equilibrium(body)
    if not hyd.floats:
        raise ValueError(f"design does not float: {hyd.note}")
    env = Environment(WaveField.still(depth))
    opt = Options(drag=drag, wind=False)
    fm = ForceModel(body, env, opt, t_ramp=0.0)
    y0 = initial_state(body, hyd, fm.s_ref)
    if mode == "heave":
        y0[1] += offset
    elif mode == "pitch":
        y0[2] += offset
    elif mode == "surge":
        y0[0] += offset
    else:
        raise ValueError(f"unknown decay mode {mode!r}")
    t, y = _rk4(fm, y0, t_end, dt, max(1, int(round(0.01 / dt))))
    return SimResult(t=t, y=y, body=body, env=env, hyd=hyd, s_ref=fm.s_ref, dt=dt, t_start=0.0)


def decay_period(t: np.ndarray, signal: np.ndarray, skip: int = 0) -> tuple[float, float]:
    """Period and damping ratio from a ring-down, by zero crossings and log decrement.

    ``signal`` should already have its equilibrium value removed.  The period comes
    from a least-squares fit through the up-crossing times rather than from the
    first two, so a slowly drifting mean does not bias it.
    """
    s = np.asarray(signal, dtype=float)
    s = s - np.mean(s[-max(10, s.size // 5):])
    up = np.nonzero((s[:-1] <= 0) & (s[1:] > 0))[0]
    if up.size < 3:
        return float("nan"), float("nan")
    frac = -s[up] / (s[up + 1] - s[up])
    times = t[up] + frac * (t[up + 1] - t[up])
    times = times[skip:]
    if times.size < 3:
        return float("nan"), float("nan")
    idx = np.arange(times.size)
    period = float(np.polyfit(idx, times, 1)[0])

    # Log decrement from successive positive peaks.
    peaks = []
    for a, b in zip(up[:-1], up[1:]):
        seg = s[a:b]
        if seg.size:
            peaks.append(seg.max())
    peaks = np.array([p for p in peaks if p > 0])
    zeta = float("nan")
    if peaks.size >= 3:
        n = peaks.size - 1
        ratio = peaks[0] / peaks[-1]
        if ratio > 1:
            delta = math.log(ratio) / n
            zeta = delta / math.sqrt(4.0 * math.pi**2 + delta**2)
    return period, zeta
