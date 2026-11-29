/**
 * Strip-wise hydrodynamic loads and the 3-DOF equations of motion.
 * Mirrors spar/morison.py.
 *
 * The pressure force on the body is, exactly,
 *   F = -oint p n dS = -int_Vwet grad(p) dV = int_Vwet rho (g zhat + a_fluid) dV
 * because grad(p) = -rho(a_fluid + g zhat) from Euler and the pressure vanishes on
 * the free surface. So integrating pressure over the *instantaneous* wetted
 * geometry is the same thing as buoyancy plus Froude-Krylov over that volume --
 * one consistent piece, nonlinear restoring and wave excitation together. Adding
 * a separate "dynamic pressure" force on top would double-count; it is already
 * inside rho dV a_fluid.
 *
 * On top of that: added mass rho V Ca (a_f - a_b), split into normal and axial
 * components about the tilted body axis, and drag 0.5 rho Cd D |u_rel| u_rel --
 * the dominant damping, and the only reason the response stays finite at resonance.
 *
 * Generalised coordinates q = (x, z, theta) of a *fixed* body reference point (the
 * dry structural CG), so the mass matrix does not chase a moving centre as flooded
 * members fill and drain. For a force f at body offset r = (dx, dz),
 * the generalised force is A^T f with A = [[1,0,dz],[0,1,-dx]]; the same A maps
 * qdd to that point's acceleration, which lets the body-acceleration half of the
 * added-mass term be assembled into a 3x3 matrix and moved to the left-hand side.
 * Added mass here is comparable with the structural mass, so leaving it on the
 * right would make the integration fragile.
 */

import { G, RHO_AIR, solve3 } from "./constants.js";

export class Environment {
  constructor({ wave, windSpeed = 0, cdWind = 1.2, gustIntensity = 0, gustSeed = 7 }) {
    this.wave = wave;
    this.windSpeed = windSpeed;
    this.cdWind = cdWind;
    this.gustIntensity = gustIntensity;
    this._gustW = [0.05, 0.11, 0.23, 0.47, 0.97].map((f) => f * 2 * Math.PI);
    let a = gustSeed >>> 0;
    const rand = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this._gustP = this._gustW.map(() => rand() * 2 * Math.PI);
    const raw = this._gustW.map((w) => 1 / Math.sqrt(w));
    const norm = Math.sqrt(raw.reduce((s, v) => s + v * v, 0) / 2);
    this._gustA = raw.map((v) => v / norm);
  }

  windAt(t) {
    if (this.gustIntensity <= 0 || this.windSpeed <= 0) return this.windSpeed;
    let g = 0;
    for (let j = 0; j < this._gustW.length; j++) g += this._gustA[j] * Math.cos(this._gustW[j] * t + this._gustP[j]);
    return Math.max(0, this.windSpeed * (1 + this.gustIntensity * g));
  }
}

/** Switches, mostly so the validation cases can isolate one effect at a time. */
export const defaultOptions = () => ({
  drag: true, addedMass: true, froudeKrylov: true, gravity: true, wind: true, endDrag: true,
});

export class ForceModel {
  constructor(body, env, options = null, tRamp = 5.0) {
    this.body = body;
    this.env = env;
    this.opt = { ...defaultOptions(), ...(options || {}) };
    this.sRef = body.sCgStruct;
    this.rho = body.rhoWater;
    // Axial end area for form drag on the bottom of the stack -- a flat disk
    // there, or a ball when the ballast is one, which is far less blunt.
    this.aEnd = body.segments[0].endDragArea;
    this.cdA = body.design.cd_a;
    this.tRamp = tRamp;
    this._activeIdx = new Int32Array(body.n);
    this._activeMask = new Uint8Array(body.n);
  }

  /**
   * Smoothly fade the seaway in, so the run does not start with a slap. The buoy
   * is released at its still-water equilibrium; hitting it with a fully developed
   * sea at t = 0 excites a transient at the natural periods that takes longer to
   * decay than it does to avoid.
   */
  ramp(t) {
    if (this.tRamp <= 0 || t >= this.tRamp) return 1;
    if (t <= 0) return 0;
    return 0.5 - 0.5 * Math.cos((Math.PI * t) / this.tRamp);
  }

  /** Returns { qdd: [ax, az, alpha], diag }. `y = [x, z, theta, vx, vz, omega]`. */
  system(t, y, wantDiag = false) {
    const body = this.body;
    const rho = this.rho;
    const n = body.n;
    const [xR, zR, th, vx, vz, om] = y;
    const ax_ = Math.sin(th), az_ = Math.cos(th);
    const nx_ = Math.cos(th), nz_ = -Math.sin(th);
    const wave = this.env.wave;
    const rampVal = this.ramp(t);
    const still = wave.isStill;

    // Strips whose lower end is above the highest possible crest cannot get wet,
    // so they need no trigonometry at all.
    const idx = this._activeIdx, mask = this._activeMask;
    let nActive = 0;
    if (still) {
      for (let i = 0; i < n; i++) { mask[i] = 1; idx[nActive++] = i; }
    } else {
      const bound = wave.etaBound;
      for (let i = 0; i < n; i++) {
        const zLo = zR + (body.sLo[i] - this.sRef) * az_;
        const on = zLo <= bound ? 1 : 0;
        mask[i] = on;
        if (on) idx[nActive++] = i;
      }
    }

    const geom = still
      ? body.wettedGeometry(xR, zR, this.sRef, th, 0.0, mask)
      : body.wettedGeometry(xR, zR, this.sRef, th, (xMid, etaOut) => {
          wave.harmonics(xMid, t, idx, nActive, n);
          wave.etaFrom(etaOut, idx, nActive, rampVal);
        }, mask);

    const { frac, sCen, zCen, dvDisp, dvExt, dvInt, u, w, du, dw, fx, fz } = geom;

    // --- mass matrix -------------------------------------------------------
    const { mTotal, sCg: sCgI, iCg } = body.inertia(dvInt);
    const rc = sCgI - this.sRef;
    const dxc = rc * ax_, dzc = rc * az_;
    const iRef = iCg + mTotal * rc * rc;
    const M = [
      [mTotal, 0, mTotal * dzc],
      [0, mTotal, -mTotal * dxc],
      [mTotal * dzc, -mTotal * dxc, iRef],
    ];
    // Centripetal term from writing the acceleration about a non-CG point.
    const Q = [om * om * mTotal * dxc, om * om * mTotal * dzc, 0];

    // --- fluid kinematics at the submerged strip centroids -------------------
    u.fill(0); w.fill(0); du.fill(0); dw.fill(0);
    if (!still) {
      wave.kinematicsFrom(zCen, idx, nActive, rampVal, u, w, du, dw);
      for (let a = 0; a < nActive; a++) {
        const i = idx[a];
        if (frac[i] <= 0) { u[i] = 0; w[i] = 0; du[i] = 0; dw[i] = 0; }
      }
    }

    fx.fill(0); fz.fill(0);
    const caN = body.caN, caA = body.caA;
    // Added-mass matrix accumulators: sum rho dV A^T K A.
    let a11 = 0, a12 = 0, a13 = 0, a22 = 0, a23 = 0, a33 = 0;
    let qx = 0, qz = 0, qm = 0;

    for (let a = 0; a < nActive; a++) {
      const i = idx[a];
      const f = frac[i];
      if (f <= 0) continue;
      const off = sCen[i] - this.sRef;
      const dx = off * ax_, dz = off * az_;

      // --- buoyancy + Froude-Krylov (the pressure integral) ----------------
      let Fx = 0, Fz = rho * G * dvDisp[i];
      if (this.opt.froudeKrylov) {
        Fx += rho * dvExt[i] * du[i];
        Fz += rho * dvExt[i] * dw[i];
      }

      // --- added mass -------------------------------------------------------
      if (this.opt.addedMass) {
        const mA = rho * dvExt[i];
        const cn = caN[i], ca = caA[i];
        const aN = du[i] * nx_ + dw[i] * nz_;
        const aAx = du[i] * ax_ + dw[i] * az_;
        Fx += mA * (cn * aN * nx_ + ca * aAx * ax_);
        Fz += mA * (cn * aN * nz_ + ca * aAx * az_);
        // Centripetal part of the body acceleration, c = -omega^2 * r.
        const cx = -om * om * dx, cz = -om * om * dz;
        const cN = cx * nx_ + cz * nz_;
        const cAx = cx * ax_ + cz * az_;
        Fx -= mA * (cn * cN * nx_ + ca * cAx * ax_);
        Fz -= mA * (cn * cN * nz_ + ca * cAx * az_);
        // Body-acceleration half -> left-hand side.
        const Kxx = mA * (cn * nx_ * nx_ + ca * ax_ * ax_);
        const Kxz = mA * (cn * nx_ * nz_ + ca * ax_ * az_);
        const Kzz = mA * (cn * nz_ * nz_ + ca * az_ * az_);
        a11 += Kxx;
        a12 += Kxz;
        a13 += Kxx * dz - Kxz * dx;
        a22 += Kzz;
        a23 += Kxz * dz - Kzz * dx;
        a33 += Kxx * dz * dz - 2 * Kxz * dx * dz + Kzz * dx * dx;
      }

      // --- drag ---------------------------------------------------------------
      if (this.opt.drag) {
        const vbx = vx + om * dz;
        const vbz = vz - om * dx;
        const urx = u[i] - vbx, urz = w[i] - vbz;
        const uN = urx * nx_ + urz * nz_;
        const fd = 0.5 * rho * body.cdN[i] * body.dOut[i] * (f * body.ds[i]) * Math.abs(uN) * uN;
        Fx += fd * nx_;
        Fz += fd * nz_;
      }

      fx[i] = Fx; fz[i] = Fz;
      qx += Fx; qz += Fz; qm += dz * Fx - dx * Fz;
    }

    Q[0] += qx; Q[1] += qz; Q[2] += qm;
    if (this.opt.addedMass) {
      M[0][0] += a11; M[0][1] += a12; M[0][2] += a13;
      M[1][0] += a12; M[1][1] += a22; M[1][2] += a23;
      M[2][0] += a13; M[2][1] += a23; M[2][2] += a33;
    }

    // --- axial form drag on the bottom end disk ------------------------------
    if (this.opt.drag && this.opt.endDrag && frac[0] > 0) {
      const off0 = sCen[0] - this.sRef;
      const dx0 = off0 * ax_, dz0 = off0 * az_;
      const vbx0 = vx + om * dz0, vbz0 = vz - om * dx0;
      const urAx = (u[0] - vbx0) * ax_ + (w[0] - vbz0) * az_;
      const fEnd = -0.5 * rho * this.cdA * this.aEnd * Math.abs(urAx) * urAx;
      const fex = -fEnd * ax_, fez = -fEnd * az_;
      Q[0] += fex; Q[1] += fez; Q[2] += dz0 * fex - dx0 * fez;
    }

    // --- gravity on the structure ---------------------------------------------
    if (this.opt.gravity) {
      const rg = body.sCgStruct - this.sRef; // zero by construction, kept explicit
      const gx = rg * ax_;
      const fgz = -body.mStruct * G;
      Q[1] += fgz;
      Q[2] += -gx * fgz;
    }

    // --- wind on everything above the instantaneous waterline -------------------
    let windForce = 0;
    if (this.opt.wind && this.env.windSpeed > 0) {
      const uw = this.env.windAt(t);
      for (let i = 0; i < n; i++) {
        const dry = 1 - frac[i];
        if (dry <= 0 || body.windPerM[i] <= 0) continue;
        const area = dry * body.windPerM[i] * body.ds[i];
        const sDry = sCen[i] + 0.5 * dry * body.ds[i];
        const ddx = (sDry - this.sRef) * ax_, ddz = (sDry - this.sRef) * az_;
        const rel = uw - (vx + om * ddz);
        const fw = 0.5 * RHO_AIR * this.env.cdWind * area * Math.abs(rel) * rel;
        Q[0] += fw;
        Q[2] += ddz * fw;
        windForce += fw;
      }
    }

    const qdd = solve3(M, Q);
    if (!wantDiag) return { qdd, diag: null };

    let vol = 0, mom = 0;
    for (let i = 0; i < n; i++) { vol += dvDisp[i]; mom += dvDisp[i] * sCen[i]; }
    return {
      qdd,
      diag: {
        volume: vol, buoyancy: rho * G * vol, weight: body.mStruct * G,
        sCb: vol > 0 ? mom / vol : 0, sCg: sCgI, mTotal, iRef,
        waterlineS: waterlineS(body, frac), windForce,
        etaAtBody: geom.eta[0],
      },
    };
  }

  rates(t, y, out) {
    const { qdd } = this.system(t, y);
    out[0] = y[3]; out[1] = y[4]; out[2] = y[5];
    out[3] = qdd[0]; out[4] = qdd[1]; out[5] = qdd[2];
    return out;
  }
}

/** Body-axis coordinate where the free surface cuts the stack. */
export function waterlineS(body, frac) {
  for (let i = 0; i < body.n; i++) {
    if (frac[i] > 0 && frac[i] < 1) return body.sLo[i] + frac[i] * body.ds[i];
  }
  for (let i = body.n - 1; i >= 0; i--) if (frac[i] > 0) return body.sHi[i];
  return 0;
}
