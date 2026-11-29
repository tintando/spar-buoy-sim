/**
 * Time integration of the 3-DOF body. Mirrors spar/sim.py.
 *
 * Fixed-step RK4. The free surface makes the right-hand side only piecewise
 * smooth -- a strip's submerged fraction saturates at 0 and 1 -- so an adaptive
 * integrator would cut its step to nothing around every crossing.
 */

import { Body } from "./body.js";
import { solveEquilibrium } from "./hydrostatics.js";
import { Environment, ForceModel } from "./morison.js";
import { WaveField } from "./waves.js";

export function initialState(body, hyd, sRef) {
  return [0, hyd.z0 + sRef, 0, 0, 0, 0];
}

/** One RK4 step, in place. Returns the same array. */
export function rk4Step(fm, t, y, dt, scratch) {
  const { k1, k2, k3, k4, tmp } = scratch;
  fm.rates(t, y, k1);
  for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dt * k1[i];
  fm.rates(t + 0.5 * dt, tmp, k2);
  for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dt * k2[i];
  fm.rates(t + 0.5 * dt, tmp, k3);
  for (let i = 0; i < 6; i++) tmp[i] = y[i] + dt * k3[i];
  fm.rates(t + dt, tmp, k4);
  for (let i = 0; i < 6; i++) y[i] += (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return y;
}

export function makeScratch() {
  return {
    k1: new Float64Array(6), k2: new Float64Array(6),
    k3: new Float64Array(6), k4: new Float64Array(6), tmp: new Float64Array(6),
  };
}

/**
 * A live integrator the animation loop drives one frame at a time.
 * Holds the body, the environment and the state, so nothing is rebuilt per frame.
 */
export class Runner {
  constructor(design, wave, { windSpeed = 0, gustIntensity = 0, dt = 0.005, tRamp = 4.0 } = {}) {
    this.body = new Body(design);
    this.hyd = solveEquilibrium(this.body);
    this.env = new Environment({ wave, windSpeed, gustIntensity });
    this.dt = dt;
    this.fm = new ForceModel(this.body, this.env, null, tRamp);
    this.scratch = makeScratch();
    this.reset();
  }

  reset() {
    this.t = 0;
    this.y = this.hyd.floats
      ? Float64Array.from(initialState(this.body, this.hyd, this.fm.sRef))
      : Float64Array.from([0, 0, 0, 0, 0, 0]);
    this.diverged = false;
    this.diag = null;
  }

  /**
   * Recompute the force-model diagnostic the scene draws its waterline and CB
   * markers from. A whole extra force evaluation, so it is refreshed at the UI
   * cadence rather than every frame; in between, the scene reads the cache.
   */
  refreshDiag() {
    if (!this.hyd.floats || this.diverged) { this.diag = null; return null; }
    this.diag = this.fm.system(this.t, this.y, true).diag;
    return this.diag;
  }

  /** Advance by `seconds` of simulated time, calling `onStep(t, y)` after each step. */
  advance(seconds, onStep = null) {
    if (!this.hyd.floats || this.diverged) return;
    const steps = Math.max(1, Math.round(seconds / this.dt));
    for (let i = 0; i < steps; i++) {
      rk4Step(this.fm, this.t, this.y, this.dt, this.scratch);
      this.t += this.dt;
      if (!Number.isFinite(this.y[0]) || !Number.isFinite(this.y[2])) { this.diverged = true; return; }
      if (onStep) onStep(this.t, this.y);
    }
  }

  /** World (x, z) of the body point at axis coordinate `s`. */
  point(s, y = this.y) {
    const off = s - this.fm.sRef;
    return [y[0] + off * Math.sin(y[2]), y[1] + off * Math.cos(y[2])];
  }

  camera(y = this.y) { return this.point(this.body.sCamera, y); }
}

/** Default steps between two yields of `simulateChunked`. */
const CHUNK_STEPS = 64;

/**
 * Batch run as a resumable generator: integrate `tEnd` seconds, yielding
 * `{ done, progress }` every `CHUNK_STEPS` steps, and *returning* the same
 * result object `simulate` hands back.
 *
 * The caller decides how much of it to do at once, and how finely, through
 * `chunkSteps`. A worker drains it in one go; the main thread, when it has no
 * worker, uses a smaller chunk so a frame budget can be honoured between yields.
 * There is deliberately one integration path, so the Python-parity self-test
 * covers whichever way it is driven.
 */
export function* simulateChunked(body, env, {
  tEnd = 60, dt = 0.005, tStart = null, tRamp = 5, options = null, y0 = null, sample = 0.02,
  chunkSteps = CHUNK_STEPS,
} = {}) {
  const hyd = solveEquilibrium(body);
  if (!hyd.floats) throw new Error(`design does not float: ${hyd.note}`);
  const fm = new ForceModel(body, env, options, tRamp);
  const y = Float64Array.from(y0 || initialState(body, hyd, fm.sRef));
  if (tStart === null) tStart = tRamp + 10;
  const every = Math.max(1, Math.round(sample / dt));
  const nSteps = Math.round(tEnd / dt);
  const scratch = makeScratch();

  const outT = [0], outY = [Float64Array.from(y)];
  for (let i = 0; i < nSteps; i++) {
    rk4Step(fm, i * dt, y, dt, scratch);
    if (!Number.isFinite(y[0])) throw new Error(`integration diverged at t = ${((i + 1) * dt).toFixed(3)} s`);
    if ((i + 1) % every === 0) { outT.push((i + 1) * dt); outY.push(Float64Array.from(y)); }
    if ((i + 1) % chunkSteps === 0 && i + 1 < nSteps) yield { done: false, progress: (i + 1) / nSteps };
  }
  return { t: outT, y: outY, body, env, hyd, sRef: fm.sRef, dt, tStart: Math.min(tStart, tEnd * 0.5) };
}

/**
 * Batch run: integrate `tEnd` seconds and return the sampled history.
 * Used by the self-test and the RAO sweep, where nothing is drawn.
 */
export function simulate(body, env, opts = {}) {
  const it = simulateChunked(body, env, opts);
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

/** World (x, z) history of the body point at axis coordinate `s`. */
export function pointPath(res, s) {
  const off = s - res.sRef;
  const x = new Float64Array(res.t.length), z = new Float64Array(res.t.length);
  for (let i = 0; i < res.t.length; i++) {
    const yy = res.y[i];
    x[i] = yy[0] + off * Math.sin(yy[2]);
    z[i] = yy[1] + off * Math.cos(yy[2]);
  }
  return { x, z };
}

/**
 * Release the buoy from an offset in still water and let it ring down.
 * `offset` is metres for heave, radians for pitch.
 */
export function freeDecay(body, mode = "heave", offset = 0.05, { tEnd = 60, dt = 0.005, depth = 5, drag = true } = {}) {
  const hyd = solveEquilibrium(body);
  if (!hyd.floats) throw new Error(`design does not float: ${hyd.note}`);
  const env = new Environment({ wave: WaveField.still(depth) });
  const fm = new ForceModel(body, env, { drag, wind: false }, 0);
  const y0 = initialState(body, hyd, fm.sRef);
  if (mode === "heave") y0[1] += offset;
  else if (mode === "pitch") y0[2] += offset;
  else if (mode === "surge") y0[0] += offset;
  else throw new Error(`unknown decay mode ${mode}`);
  return simulate(body, env, { tEnd, dt, tStart: 0, tRamp: 0, options: { drag, wind: false }, y0, sample: 0.01 });
}
