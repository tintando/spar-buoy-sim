"""Strip-wise hydrodynamic loads and the 3-DOF equations of motion.

Formulation
-----------
The pressure force on the body is, exactly,

    F = -\\oint p n dS = -\\int_{V_wet} grad(p) dV = \\int_{V_wet} rho (g zhat + a_fluid) dV

because ``grad(p) = -rho(a_fluid + g zhat)`` from Euler's equation and the pressure
vanishes on the free surface.  So integrating the pressure over the *instantaneous*
wetted geometry is the same thing as taking buoyancy plus Froude-Krylov over that
volume -- one consistent piece, nonlinear restoring and wave excitation together.
Adding a separate "dynamic pressure" force on top of that would double-count; it is
already inside ``rho dV a_fluid``.

On top of that sit the diffraction-scale terms: added mass ``rho V Ca (a_f - a_b)``
split into normal and axial components about the tilted body axis, and the drag
``0.5 rho Cd D |u_rel| u_rel`` that is the dominant damping and the only reason the
response stays finite near resonance.

Bookkeeping
-----------
``dv_disp`` (structure) carries buoyancy, ``dv_ext`` (outer envelope) carries
Froude-Krylov and added mass, ``dv_int`` carries entrained water.  Since
``dv_disp + dv_int == dv_ext``, the Froude-Krylov on the envelope is exactly the sum
of the structure's and the entrained water's, and the entrained water's weight is
cancelled by its own buoyancy.  Nothing is counted twice and nothing is dropped.

Generalised coordinates
-----------------------
``q = (x, z, theta)`` of a *fixed* body reference point (the dry structural CG), so
the mass matrix does not have to chase a moving centre as flooded members fill and
drain.  For a force ``f`` applied at body offset ``r = (dx, dz)`` from that point,
the generalised force is ``A^T f`` with ``A = [[1, 0, dz], [0, 1, -dx]]``; the same
``A`` maps ``qdd`` to the acceleration of that point, which is what lets the
body-acceleration half of the added-mass term be assembled into a 3x3 matrix and
moved to the left-hand side.  Added mass here is comparable with the structural
mass, so leaving it on the right would make the integration fragile.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .body import Body
from .components import G, RHO_AIR
from .waves import WaveField


@dataclass
class Environment:
    """Everything outside the body."""

    wave: WaveField
    wind_speed: float = 0.0  # m/s, steady, along +x
    cd_wind: float = 1.2
    gust_intensity: float = 0.0  # fraction of the mean, 1/f gust spectrum
    gust_seed: int = 7

    def __post_init__(self) -> None:
        self._gust_w = np.array([0.05, 0.11, 0.23, 0.47, 0.97]) * 2.0 * math.pi
        rng = np.random.default_rng(self.gust_seed)
        self._gust_p = rng.uniform(0, 2 * math.pi, size=self._gust_w.size)
        self._gust_a = 1.0 / np.sqrt(self._gust_w)
        if self._gust_a.sum() > 0:
            self._gust_a = self._gust_a / np.sqrt(np.sum(self._gust_a**2) / 2.0)

    def wind_at(self, t: float) -> float:
        if self.gust_intensity <= 0 or self.wind_speed <= 0:
            return self.wind_speed
        g = float(np.sum(self._gust_a * np.cos(self._gust_w * t + self._gust_p)))
        return max(0.0, self.wind_speed * (1.0 + self.gust_intensity * g))


@dataclass
class Options:
    """Switches, mostly so the validation suite can isolate one effect at a time."""

    drag: bool = True
    added_mass: bool = True
    froude_krylov: bool = True
    gravity: bool = True
    wind: bool = True
    end_drag: bool = True


class ForceModel:
    """Assembles the 3x3 system ``(M_rb + M_a) qdd = Q`` at a given state."""

    def __init__(self, body: Body, env: Environment, options: Options | None = None, t_ramp: float = 5.0):
        self.body = body
        self.env = env
        self.opt = options or Options()
        self.t_ramp = t_ramp
        self.s_ref = body.s_cg_struct
        self.rho = body.rho_water
        # Axial end area for form drag on the bottom of the stack -- a flat disk
        # there, or a ball when the ballast is one, which is far less blunt.
        self.a_end = body.segments[0].end_drag_area
        self.cd_a = body.design.cd_a

    # -- core ---------------------------------------------------------------

    def ramp(self, t: float) -> float:
        """Smoothly fade the seaway in, so the run does not start with a slap.

        The buoy is released at its still-water equilibrium; hitting it with a
        fully developed sea at t = 0 excites a transient at the natural periods
        that takes longer to decay than it does to avoid.
        """
        if self.t_ramp <= 0 or t >= self.t_ramp:
            return 1.0
        if t <= 0:
            return 0.0
        return 0.5 - 0.5 * math.cos(math.pi * t / self.t_ramp)

    def system(self, t: float, y: np.ndarray, want_diag: bool = False):
        """Return ``(qdd, diagnostics)`` for state ``y = [x, z, theta, vx, vz, omega]``."""
        body = self.body
        rho = self.rho
        x_r, z_r, th, vx, vz, om = (float(v) for v in y)
        ax_, az_ = math.sin(th), math.cos(th)
        nx_, nz_ = math.cos(th), -math.sin(th)

        wave = self.env.wave
        ramp = self.ramp(t)
        # One pass of trigonometry: the surface and the kinematics are wanted at the
        # same horizontal stations, so the harmonics are evaluated once and shared.
        # The centroid of a partly submerged strip sits within ds/2*sin(theta) of the
        # strip midpoint -- under a millimetre against a 2 m wavelength.
        still = wave.is_still
        if still:
            geom = body.wetted_geometry(x_r, z_r, self.s_ref, th, 0.0)
            cph = sph = None
            active = None
        else:
            # Strips whose lower end is above the highest possible crest cannot get
            # wet, so they need no trigonometry at all.
            z_lo = z_r + (body.s_lo - self.s_ref) * az_
            active = z_lo <= wave.eta_bound
            x_mid = body.strip_stations(x_r, self.s_ref, th)[active]
            cph, sph = wave.harmonics(x_mid, t)
            geom = body.wetted_geometry(
                x_r, z_r, self.s_ref, th, wave.eta_from(cph, ramp), active=active
            )
        frac = geom["frac"]
        wet = frac > 0.0

        dv_disp = geom["dv_disp"]
        dv_ext = geom["dv_ext"]
        dv_int = geom["dv_int"]

        # Offsets of the submerged part of each strip from the reference point.
        off = geom["s_cen"] - self.s_ref
        dx = off * ax_
        dz = off * az_

        # --- mass matrix ---------------------------------------------------
        m_tot, s_cg_i, i_cg = body.inertia(dv_int)
        rc = s_cg_i - self.s_ref
        dxc, dzc = rc * ax_, rc * az_
        i_ref = i_cg + m_tot * rc * rc
        M = np.array(
            [
                [m_tot, 0.0, m_tot * dzc],
                [0.0, m_tot, -m_tot * dxc],
                [m_tot * dzc, -m_tot * dxc, i_ref],
            ]
        )
        # Centripetal term from writing the acceleration about a non-CG point.
        Q = np.array([om * om * m_tot * dxc, om * om * m_tot * dzc, 0.0])

        # --- fluid kinematics at the submerged strip centroids --------------
        xs, zs = geom["x_cen"], geom["z_cen"]
        u = np.zeros_like(xs)
        w = np.zeros_like(xs)
        du = np.zeros_like(xs)
        dw = np.zeros_like(xs)
        if not still:
            sub = wave.kinematics_from(cph, sph, zs[active], ramp)
            live = wet[active]
            for dst, val in zip((u, w, du, dw), sub):
                dst[active] = np.where(live, val, 0.0)

        # Body-point velocity at each strip: v_ref + omega x r.
        vbx = vx + om * dz
        vbz = vz - om * dx

        fx = np.zeros_like(xs)
        fz = np.zeros_like(xs)

        # --- buoyancy + Froude-Krylov (the pressure integral) ---------------
        fz += rho * G * dv_disp
        if self.opt.froude_krylov:
            fx += rho * dv_ext * du
            fz += rho * dv_ext * dw

        # --- added mass ------------------------------------------------------
        if self.opt.added_mass:
            ca_n, ca_a = body.ca_n, body.ca_a
            m_a = rho * dv_ext
            # Fluid-acceleration half, projected on the body axes.
            a_n = du * nx_ + dw * nz_
            a_ax = du * ax_ + dw * az_
            fx += m_a * (ca_n * a_n * nx_ + ca_a * a_ax * ax_)
            fz += m_a * (ca_n * a_n * nz_ + ca_a * a_ax * az_)
            # Centripetal part of the body acceleration, c = -omega^2 * r.
            cx, cz = -om * om * dx, -om * om * dz
            c_n = cx * nx_ + cz * nz_
            c_ax = cx * ax_ + cz * az_
            fx -= m_a * (ca_n * c_n * nx_ + ca_a * c_ax * ax_)
            fz -= m_a * (ca_n * c_n * nz_ + ca_a * c_ax * az_)
            # Body-acceleration half -> left-hand side.
            M = M + self._added_mass_matrix(m_a, ca_n, ca_a, ax_, az_, nx_, nz_, dx, dz)

        # --- drag ------------------------------------------------------------
        if self.opt.drag:
            urx, urz = u - vbx, w - vbz
            u_n = urx * nx_ + urz * nz_
            wetted_len = frac * body.ds
            fd = 0.5 * rho * body.cd_n * body.d_out * wetted_len * np.abs(u_n) * u_n
            fx += fd * nx_
            fz += fd * nz_

        # --- accumulate strip forces ----------------------------------------
        Q[0] += float(fx.sum())
        Q[1] += float(fz.sum())
        Q[2] += float((dz * fx - dx * fz).sum())

        # --- axial form drag on the bottom end disk ---------------------------
        if self.opt.drag and self.opt.end_drag and frac[0] > 0:
            ur_ax = (u[0] - vbx[0]) * ax_ + (w[0] - vbz[0]) * az_
            f_end = -0.5 * rho * self.cd_a * self.a_end * abs(ur_ax) * ur_ax
            # Acts on the end face, i.e. opposing axial motion through the water.
            fex, fez = -f_end * ax_, -f_end * az_
            Q[0] += fex
            Q[1] += fez
            Q[2] += dz[0] * fex - dx[0] * fez

        # --- gravity on the structure ----------------------------------------
        if self.opt.gravity:
            rg = body.s_cg_struct - self.s_ref  # zero by construction, kept explicit
            gx, gz = rg * ax_, rg * az_
            fgz = -body.m_struct * G
            Q[1] += fgz
            Q[2] += -gx * fgz

        # --- wind on everything above the instantaneous waterline -------------
        wind_diag = 0.0
        if self.opt.wind and self.env.wind_speed > 0:
            uw = self.env.wind_at(t)
            dry = 1.0 - frac
            area = dry * body.wind_per_m * body.ds
            s_dry = geom["s_cen"] + 0.5 * (1.0 - frac) * body.ds  # centroid of the dry part
            ddx = (s_dry - self.s_ref) * ax_
            ddz = (s_dry - self.s_ref) * az_
            vwx = vx + om * ddz
            rel = uw - vwx
            fw = 0.5 * RHO_AIR * self.env.cd_wind * area * np.abs(rel) * rel
            Q[0] += float(fw.sum())
            Q[2] += float((ddz * fw).sum())
            wind_diag = float(fw.sum())

        qdd = np.linalg.solve(M, Q)

        if not want_diag:
            return qdd, None

        v_disp = float(dv_disp.sum())
        s_b = float((dv_disp * geom["s_cen"]).sum() / v_disp) if v_disp > 0 else 0.0
        diag = {
            "volume": v_disp,
            "buoyancy": rho * G * v_disp,
            "weight": body.m_struct * G,
            "s_cb": s_b,
            "s_cg": s_cg_i,
            "m_total": m_tot,
            "i_ref": i_ref,
            "waterline_s": _waterline_s(body, frac),
            "wind_force": wind_diag,
            "eta_at_body": float(geom["eta"][0]) if geom["eta"].size else 0.0,
            "frac": frac,
        }
        return qdd, diag

    @staticmethod
    def _added_mass_matrix(m_a, ca_n, ca_a, ax_, az_, nx_, nz_, dx, dz):
        """``sum rho dV A^T K A`` with ``K = ca_n n n^T + ca_a a a^T``."""
        kxx = ca_n * nx_ * nx_ + ca_a * ax_ * ax_
        kxz = ca_n * nx_ * nz_ + ca_a * ax_ * az_
        kzz = ca_n * nz_ * nz_ + ca_a * az_ * az_
        Kxx = m_a * kxx
        Kxz = m_a * kxz
        Kzz = m_a * kzz
        # A^T K A with A = [[1,0,dz],[0,1,-dx]]
        a11 = Kxx.sum()
        a12 = Kxz.sum()
        a13 = (Kxx * dz - Kxz * dx).sum()
        a22 = Kzz.sum()
        a23 = (Kxz * dz - Kzz * dx).sum()
        a33 = (Kxx * dz * dz - 2.0 * Kxz * dx * dz + Kzz * dx * dx).sum()
        return np.array([[a11, a12, a13], [a12, a22, a23], [a13, a23, a33]])

    # -- convenience ---------------------------------------------------------

    def rates(self, t: float, y: np.ndarray) -> np.ndarray:
        qdd, _ = self.system(t, y)
        return np.array([y[3], y[4], y[5], qdd[0], qdd[1], qdd[2]])


def _waterline_s(body: Body, frac: np.ndarray) -> float:
    """Body-axis coordinate where the free surface cuts the stack."""
    idx = np.nonzero((frac > 0.0) & (frac < 1.0))[0]
    if idx.size:
        i = int(idx[0])
        return float(body.s_lo[i] + frac[i] * body.ds[i])
    wet = np.nonzero(frac > 0.0)[0]
    return float(body.s_hi[wet[-1]]) if wet.size else 0.0
