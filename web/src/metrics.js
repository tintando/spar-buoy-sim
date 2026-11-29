/**
 * What the camera actually does -- the headline output. Mirrors spar/metrics.py.
 *
 * Tilt rate gets equal billing with tilt on purpose. A slow lean is invisible in
 * 360 footage because the stabiliser simply re-levels the horizon; it is the
 * *rate* that outruns the stabiliser and shows up as horizon wobble.
 */

import { Body } from "./body.js";
import { Environment } from "./morison.js";
import { pointPath, simulateChunked } from "./sim.js";
import { WaveField } from "./waves.js";

export function mean(x) {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i];
  return x.length ? s / x.length : NaN;
}

export function rms(x) {
  if (!x.length) return NaN;
  const m = mean(x);
  let s = 0;
  for (let i = 0; i < x.length; i++) s += (x[i] - m) * (x[i] - m);
  return Math.sqrt(s / x.length);
}

export function peak(x) {
  if (!x.length) return NaN;
  const m = mean(x);
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i] - m));
  return p;
}

/**
 * Remove a linear trend. A buoy on no mooring drifts: the waves carry a mean
 * second-order force and nothing holds the buoy against it. That drift is real
 * and reported on its own as a speed, but it is not what shakes the camera.
 */
export function detrend(x, t = null) {
  const n = x.length;
  if (n < 3) return Float64Array.from(x);
  const tt = t || Array.from({ length: n }, (_, i) => i);
  const { slope, intercept } = linefit(tt, x);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] - (slope * tt[i] + intercept);
  return out;
}

export function linefit(t, x) {
  const n = x.length;
  let st = 0, sx = 0, stt = 0, stx = 0;
  for (let i = 0; i < n; i++) { st += t[i]; sx += x[i]; stt += t[i] * t[i]; stx += t[i] * x[i]; }
  const den = n * stt - st * st;
  const slope = den !== 0 ? (n * stx - st * sx) / den : 0;
  return { slope, intercept: (sx - slope * st) / n };
}

/** Mean horizontal drift, m/s. */
export const driftSpeed = (x, t) => (x.length < 3 ? NaN : linefit(t, x).slope);

/**
 * Amplitude of the component of x(t) at angular frequency omega -- a single
 * Fourier coefficient. Exactly the right tool for a response-at-the-wave-frequency
 * question: it ignores the mean, any drift trend and its curvature, and any
 * response at other frequencies.
 */
export function harmonicAmplitude(x, t, omega) {
  const n = x.length;
  if (n < 4) return NaN;
  const m = mean(x);
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const d = x[i] - m;
    re += d * Math.cos(omega * t[i]);
    im += -d * Math.sin(omega * t[i]);
  }
  return (2 * Math.hypot(re, im)) / n;
}

// -- spectra -----------------------------------------------------------------

/** In-place iterative radix-2 FFT. */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * Welch PSD with a Hann window and 50% overlap, density scaling, one-sided --
 * the same recipe as `scipy.signal.welch`'s defaults, so the page's spectra and
 * the reference implementation's can be read against each other.
 */
export function welch(signal, fs, nperseg = null) {
  const N = signal.length;
  if (N < 32) return { f: [0], psd: [0], fPeak: NaN };
  let seg = nperseg || Math.pow(2, Math.floor(Math.log2(N / 4)));
  seg = Math.max(32, Math.min(seg, Math.pow(2, Math.floor(Math.log2(N)))));
  const step = seg >> 1;
  const win = new Float64Array(seg);
  let winSq = 0;
  for (let i = 0; i < seg; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / seg); // periodic Hann
    winSq += win[i] * win[i];
  }
  const nOut = seg / 2 + 1;
  const acc = new Float64Array(nOut);
  let nSeg = 0;
  for (let start = 0; start + seg <= N; start += step) {
    let m = 0;
    for (let i = 0; i < seg; i++) m += signal[start + i];
    m /= seg;
    const re = new Float64Array(seg), im = new Float64Array(seg);
    for (let i = 0; i < seg; i++) re[i] = (signal[start + i] - m) * win[i];
    fft(re, im);
    for (let j = 0; j < nOut; j++) {
      const p = (re[j] * re[j] + im[j] * im[j]) / (fs * winSq);
      acc[j] += j > 0 && j < nOut - 1 ? 2 * p : p;
    }
    nSeg++;
  }
  if (!nSeg) return { f: [0], psd: [0], fPeak: NaN };
  const f = new Float64Array(nOut), psd = new Float64Array(nOut);
  let best = 0;
  for (let j = 0; j < nOut; j++) {
    f[j] = (j * fs) / seg;
    psd[j] = acc[j] / nSeg;
    if (psd[j] > psd[best]) best = j;
  }
  return { f, psd, fPeak: f[best], tPeak: f[best] > 0 ? 1 / f[best] : Infinity };
}

// -- camera metrics ----------------------------------------------------------

/**
 * A rolling window of camera motion, fed one step at a time by the live runner.
 * Keeps the last `seconds` of history so the readouts and spectra update
 * continuously without re-running anything.
 */
export class MotionWindow {
  constructor(seconds = 30, dt = 0.02) {
    this.capacity = Math.max(64, Math.round(seconds / dt));
    this.dt = dt;
    this.t = new Float64Array(this.capacity);
    this.tilt = new Float64Array(this.capacity);
    this.rate = new Float64Array(this.capacity);
    this.sway = new Float64Array(this.capacity);
    this.heave = new Float64Array(this.capacity);
    this.clearance = new Float64Array(this.capacity);
    this.count = 0;
    this.head = 0;
  }

  push(t, tiltDeg, rateDps, swayM, heaveM, clearanceM) {
    const i = this.head;
    this.t[i] = t; this.tilt[i] = tiltDeg; this.rate[i] = rateDps;
    this.sway[i] = swayM; this.heave[i] = heaveM; this.clearance[i] = clearanceM;
    this.head = (i + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  /** Oldest-to-newest view of one channel. */
  series(name) {
    const src = this[name];
    const n = this.count;
    const out = new Float64Array(n);
    const start = this.count === this.capacity ? this.head : 0;
    for (let i = 0; i < n; i++) out[i] = src[(start + i) % this.capacity];
    return out;
  }

  clear() { this.count = 0; this.head = 0; }

  /**
   * Replace the window with a run computed elsewhere -- the worker's preroll
   * hands back the six channels as flat arrays. Anything older than `capacity`
   * is dropped, exactly as it would have been had the samples been pushed.
   */
  load({ t, tilt, rate, sway, heave, clearance }) {
    this.clear();
    const n = t.length;
    for (let i = Math.max(0, n - this.capacity); i < n; i++) {
      this.push(t[i], tilt[i], rate[i], sway[i], heave[i], clearance[i]);
    }
    return this;
  }

  summary() {
    if (this.count < 16) return null;
    const t = this.series("t");
    const tilt = this.series("tilt");
    const rate = this.series("rate");
    const swayRaw = this.series("sway");
    const heave = this.series("heave");
    const clearance = this.series("clearance");
    const sway = detrend(swayRaw, t);
    const fs = 1 / Math.max(1e-6, (t[t.length - 1] - t[0]) / (t.length - 1));
    const spTilt = welch(tilt, fs);
    const spRate = welch(rate, fs);
    const spSway = welch(sway, fs);
    let submerged = 0;
    for (let i = 0; i < clearance.length; i++) if (clearance[i] < 0) submerged++;
    return {
      tiltRmsDeg: rms(tilt), tiltPeakDeg: peak(tilt),
      tiltRateRmsDps: rms(rate), tiltRatePeakDps: peak(rate),
      swayRmsCm: rms(sway) * 100, swayPeakCm: peak(sway) * 100,
      heaveRmsCm: rms(heave) * 100, heavePeakCm: peak(heave) * 100,
      driftSpeedCmS: driftSpeed(swayRaw, t) * 100,
      clearanceMinCm: Math.min(...clearance) * 100,
      submergedFraction: submerged / clearance.length,
      cameraHeightCm: mean(heave) * 100,
      fTiltPeak: spTilt.fPeak, fRatePeak: spRate.fPeak, fSwayPeak: spSway.fPeak,
      spectra: { tilt: spTilt, tilt_rate: spRate, sway: spSway },
      windowSeconds: t[t.length - 1] - t[0],
    };
  }
}

// -- response amplitude operators --------------------------------------------

/**
 * Steady-state response to one regular wave period, as a resumable generator.
 * Run for `cycles` wave cycles, scored over the last `cycles - settle` of them.
 *
 * The sweep is twenty of these, which is why it is interruptible: a worker
 * drains it whole, the main thread drains it under a frame budget.
 */
export function* raoPointChunked(design, period, { height = 0.06, depth = 5, cycles = 18, settle = 10, dt = null, chunkSteps = undefined } = {}) {
  const wave = WaveField.regular(height, period, depth);
  const body = new Body(design);
  const step = dt || Math.min(0.006, period / 150);
  const run = simulateChunked(body, new Environment({ wave }), {
    tEnd: cycles * period, dt: step, tStart: settle * period,
    tRamp: Math.min(4 * period, 0.5 * settle * period), sample: Math.min(0.02, period / 40),
    ...(chunkSteps ? { chunkSteps } : {}),
  });
  let s = run.next();
  while (!s.done) { yield s.value; s = run.next(); }
  const res = s.value;
  const keep = [];
  for (let i = 0; i < res.t.length; i++) if (res.t[i] >= res.tStart) keep.push(i);
  const t = Float64Array.from(keep.map((i) => res.t[i]));
  const tilt = Float64Array.from(keep.map((i) => (res.y[i][2] * 180) / Math.PI));
  const rate = Float64Array.from(keep.map((i) => (res.y[i][5] * 180) / Math.PI));
  const path = pointPath(res, body.sCamera);
  const x = Float64Array.from(keep.map((i) => path.x[i]));
  const z = Float64Array.from(keep.map((i) => path.z[i]));
  const amp = 0.5 * height;
  const k = Math.SQRT2;
  return {
    period,
    tilt: (k * rms(tilt)) / amp,
    rate: (k * rms(rate)) / amp,
    sway: (k * rms(detrend(x, t))) / amp,
    heave: (k * rms(z)) / amp,
    waveSlope: ((wave.k[0] * amp * 180) / Math.PI) / amp,
  };
}

/** `raoPointChunked` drained in one call. */
export function raoPoint(design, period, opts = {}) {
  const it = raoPointChunked(design, period, opts);
  let s = it.next();
  while (!s.done) s = it.next();
  return s.value;
}
