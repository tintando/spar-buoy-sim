/**
 * Linear (Airy) waves with finite-depth dispersion. Mirrors spar/waves.py.
 *
 * Lake waves are short: at T = 1.2 s the wavelength is 2.25 m, so a 2 m buoy
 * spans a large fraction of a wavelength and the orbital velocities die away
 * quickly with depth. Both facts are why the loads are integrated strip by strip
 * rather than evaluated once at "the" wave elevation.
 *
 * Depth factors are written with exp(-2kh) rather than sinh(kh) so they stay
 * finite as kh grows -- at Tp = 1.2 s in 5 m of water kh is already 14.
 */

import { G, PRESETS, RHO_WATER } from "./constants.js";

/** Solve omega^2 = g k tanh(k h) for k, by Newton iteration. */
export function waveNumber(omega, depth, g = G) {
  let k = Math.max((omega * omega) / g, 1e-8);
  for (let i = 0; i < 80; i++) {
    const th = Math.tanh(k * depth);
    const f = g * k * th - omega * omega;
    const df = g * th + g * k * depth * (1 - th * th);
    const step = f / (Math.abs(df) < 1e-30 ? 1e-30 : df);
    const kNew = Math.max(k - step, 1e-8);
    if (Math.abs(kNew - k) < 1e-14) return kNew;
    k = kNew;
  }
  return k;
}

/** JONSWAP density (unnormalised). gamma = 1 gives Pierson-Moskowitz. */
export function jonswap(omega, tp, gamma = 3.3, g = G) {
  const wp = (2 * Math.PI) / tp;
  const sigma = omega <= wp ? 0.07 : 0.09;
  const r = Math.exp(-Math.pow(omega - wp, 2) / (2 * sigma * sigma * wp * wp));
  if (omega <= 0) return 0;
  const s = g * g * Math.pow(omega, -5) * Math.exp(-1.25 * Math.pow(wp / omega, 4)) * Math.pow(gamma, r);
  return Number.isFinite(s) ? s : 0;
}

/**
 * JONSWAP fetch-limited growth laws: wind speed + fetch -> {hs, tp}.
 * The natural way to state "lake conditions": you know the breeze and how much
 * open water it has crossed, not the significant wave height.
 */
export function fetchLimited(u10, fetch, g = G) {
  const u = Math.max(u10, 1e-3);
  const chi = (g * fetch) / (u * u);
  return {
    hs: (0.0016 * Math.sqrt(chi) * u * u) / g,
    tp: (0.286 * Math.cbrt(chi) * u) / g,
  };
}

/** Deterministic PRNG so a design comparison is not confounded by a new sea. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WaveField {
  constructor({ amp, omega, phase, depth = 5.0, rho = RHO_WATER, label = "", hs = 0, tp = 0 }) {
    this.amp = Float64Array.from(amp);
    this.omega = Float64Array.from(omega);
    this.phase = Float64Array.from(phase);
    this.depth = depth;
    this.rho = rho;
    this.label = label;
    this.hs = hs;
    this.tp = tp;
    const n = this.amp.length;
    this.nComp = n;
    this.k = new Float64Array(n);
    this.e2h = new Float64Array(n);
    this.aw = new Float64Array(n);
    this.aw2 = new Float64Array(n);
    this.ak = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      this.k[j] = waveNumber(this.omega[j], depth);
      this.e2h[j] = Math.exp(-2 * this.k[j] * depth);
      this.aw[j] = this.amp[j] * this.omega[j];
      this.aw2[j] = this.aw[j] * this.omega[j];
      this.ak[j] = this.amp[j] * this.k[j];
    }
    this._cbuf = null;
    this._sbuf = null;
  }

  static still(depth = 5.0) {
    return new WaveField({ amp: [0], omega: [1], phase: [0], depth, label: "still water" });
  }

  static regular(height, period, depth = 5.0, phase = 0.0) {
    return new WaveField({
      amp: [0.5 * height], omega: [(2 * Math.PI) / period], phase: [phase], depth,
      label: `regular H=${height.toFixed(3)} m T=${period.toFixed(2)} s`, hs: height, tp: period,
    });
  }

  /**
   * N random-phase components from a JONSWAP or PM spectrum, band 0.4-4 x the
   * peak frequency, rescaled so 4*sqrt(m0) === hs exactly.
   */
  static irregular(hs, tp, depth = 5.0, { n = 32, seed = 12345, spectrum = "jonswap", gamma = 3.3, wLo = 0.4, wHi = 4.0 } = {}) {
    const wp = (2 * Math.PI) / tp;
    const lo = wLo * wp, hi = wHi * wp;
    const dw = (hi - lo) / n;
    const w = new Float64Array(n), dens = new Float64Array(n);
    const g = spectrum === "jonswap" ? gamma : 1.0;
    let m0 = 0;
    for (let j = 0; j < n; j++) {
      w[j] = lo + (j + 0.5) * dw;
      dens[j] = jonswap(w[j], tp, g);
      m0 += dens[j] * dw;
    }
    const scale = m0 > 0 ? Math.pow(hs / (4 * Math.sqrt(m0)), 2) : 1;
    const amp = new Float64Array(n), phase = new Float64Array(n);
    const rand = mulberry32(seed);
    for (let j = 0; j < n; j++) {
      amp[j] = Math.sqrt(2 * dens[j] * scale * dw);
      phase[j] = rand() * 2 * Math.PI;
    }
    return new WaveField({
      amp, omega: w, phase, depth, hs, tp,
      label: `${spectrum} Hs=${hs.toFixed(3)} m Tp=${tp.toFixed(2)} s`,
    });
  }

  static fromPreset(name, depth = 5.0, opts = {}) {
    const p = PRESETS[name];
    if (!p) throw new Error(`unknown preset ${name}`);
    const f = WaveField.irregular(p.hs, p.tp, depth, opts);
    f.label = `${name} (Hs=${(p.hs * 100).toFixed(0)} cm, Tp=${p.tp.toFixed(1)} s)`;
    return f;
  }

  static fromWind(u10, fetch, depth = 5.0, opts = {}) {
    const { hs, tp } = fetchLimited(u10, fetch);
    const f = WaveField.irregular(hs, tp, depth, opts);
    f.label = `fetch-limited U10=${u10.toFixed(1)} m/s F=${fetch.toFixed(0)} m ` +
      `(Hs=${(hs * 100).toFixed(0)} cm, Tp=${tp.toFixed(2)} s)`;
    return f;
  }

  get isStill() { return this.amp.every((a) => a === 0); }

  /** No crest can exceed the sum of the amplitudes -- a rigorous dryness bound. */
  get etaBound() { return this.amp.reduce((a, b) => a + Math.abs(b), 0); }

  get wavelength() {
    let best = 0;
    for (let j = 1; j < this.nComp; j++) if (this.amp[j] > this.amp[best]) best = j;
    return (2 * Math.PI) / this.k[best];
  }

  significantHeight() {
    let s = 0;
    for (let j = 0; j < this.nComp; j++) s += this.amp[j] * this.amp[j];
    return 4 * Math.sqrt(0.5 * s);
  }

  /** Horizontal orbital semi-excursion at depth z -- the long-wave sway target. */
  orbitalAmplitude(z = 0) {
    let s = 0;
    for (let j = 0; j < this.nComp; j++) s += this.amp[j] * this._fc(j, z);
    return s;
  }

  slopeRms() {
    let s = 0;
    for (let j = 0; j < this.nComp; j++) s += this.ak[j] * this.ak[j];
    return Math.sqrt(0.5 * s);
  }

  _fc(j, z) {
    const zc = Math.min(z, 0);
    const ekz = Math.exp(this.k[j] * zc);
    const efar = this.e2h[j] / ekz;
    return (ekz + efar) / Math.max(1 - this.e2h[j], 1e-12);
  }

  // -- scalar accessors (UI, tests) ----------------------------------------

  etaAt(x, t) {
    let s = 0;
    for (let j = 0; j < this.nComp; j++) s += this.amp[j] * Math.cos(this.k[j] * x - this.omega[j] * t + this.phase[j]);
    return s;
  }

  slopeAt(x, t) {
    let s = 0;
    for (let j = 0; j < this.nComp; j++) s -= this.ak[j] * Math.sin(this.k[j] * x - this.omega[j] * t + this.phase[j]);
    return s;
  }

  kinematicsAt(x, z, t) {
    let u = 0, w = 0, du = 0, dw = 0;
    const zc = Math.min(z, 0);
    for (let j = 0; j < this.nComp; j++) {
      const ph = this.k[j] * x - this.omega[j] * t + this.phase[j];
      const c = Math.cos(ph), sn = Math.sin(ph);
      const ekz = Math.exp(this.k[j] * zc);
      const efar = this.e2h[j] / ekz;
      const den = Math.max(1 - this.e2h[j], 1e-12);
      const fc = (ekz + efar) / den;
      const fs = (ekz - efar) / den;
      u += this.aw[j] * fc * c;
      w += this.aw[j] * fs * sn;
      du += this.aw2[j] * fc * sn;
      dw += -this.aw2[j] * fs * c;
    }
    return { u, w, du, dw };
  }

  dynamicPressure(x, z, t) {
    let p = 0;
    const zc = Math.min(z, 0);
    for (let j = 0; j < this.nComp; j++) {
      const ph = this.k[j] * x - this.omega[j] * t + this.phase[j];
      const ekz = Math.exp(this.k[j] * zc);
      const efar = this.e2h[j] / ekz;
      p += this.amp[j] * ((ekz + efar) / (1 + this.e2h[j])) * Math.cos(ph);
    }
    return this.rho * G * p;
  }

  // -- hot path -------------------------------------------------------------

  _ensure(nStrips) {
    const need = nStrips * this.nComp;
    if (!this._cbuf || this._cbuf.length < need) {
      this._cbuf = new Float64Array(need);
      this._sbuf = new Float64Array(need);
    }
  }

  /**
   * Cache cos and sin of the phase at each active strip, for every component.
   *
   * The surface and the kinematics are wanted at the same horizontal stations, so
   * the trigonometry is paid for once. The centroid of a partly submerged strip
   * sits within ds/2*sin(theta) of the strip midpoint -- under a millimetre
   * against a 2 m wavelength -- so one set of stations serves both.
   */
  harmonics(xArr, t, activeIdx, nActive, nStrips) {
    this._ensure(nStrips);
    const { k, omega, phase, nComp, _cbuf: c, _sbuf: s } = this;
    for (let a = 0; a < nActive; a++) {
      const i = activeIdx[a];
      const x = xArr[i];
      const row = i * nComp;
      for (let j = 0; j < nComp; j++) {
        const ph = k[j] * x - omega[j] * t + phase[j];
        c[row + j] = Math.cos(ph);
        s[row + j] = Math.sin(ph);
      }
    }
  }

  etaFrom(out, activeIdx, nActive, scale = 1) {
    const { amp, nComp, _cbuf: c } = this;
    for (let a = 0; a < nActive; a++) {
      const i = activeIdx[a];
      const row = i * nComp;
      let e = 0;
      for (let j = 0; j < nComp; j++) e += amp[j] * c[row + j];
      out[i] = scale * e;
    }
  }

  kinematicsFrom(zArr, activeIdx, nActive, scale, u, w, du, dw) {
    const { k, e2h, aw, aw2, nComp, _cbuf: c, _sbuf: s } = this;
    for (let a = 0; a < nActive; a++) {
      const i = activeIdx[a];
      const row = i * nComp;
      const zc = Math.min(zArr[i], 0);
      let su = 0, sw = 0, sdu = 0, sdw = 0;
      for (let j = 0; j < nComp; j++) {
        const ekz = Math.exp(k[j] * zc);
        const efar = e2h[j] / ekz;
        const den = 1 - e2h[j] > 1e-12 ? 1 - e2h[j] : 1e-12;
        const fc = (ekz + efar) / den;
        const fs = (ekz - efar) / den;
        const cc = c[row + j], ss = s[row + j];
        su += aw[j] * fc * cc;
        sw += aw[j] * fs * ss;
        sdu += aw2[j] * fc * ss;
        sdw += -aw2[j] * fs * cc;
      }
      u[i] = scale * su; w[i] = scale * sw; du[i] = scale * sdu; dw[i] = scale * sdw;
    }
  }

  summary() {
    const h = this.hs ? this.hs * 100 : this.significantHeight() * 100;
    const tag = this.nComp === 1 ? "H" : "Hs";
    return `${this.label || "wave field"}: ${this.nComp} component(s), ${tag}=${h.toFixed(1)} cm, ` +
      `lambda_peak=${this.wavelength.toFixed(2)} m, depth=${this.depth.toFixed(1)} m`;
  }
}
