/**
 * The off-thread half of the simulator.
 *
 * Two jobs used to run on the main thread and freeze the animation for seconds
 * at a time: settling a changed design (20 s of integration in one call) and the
 * RAO sweep (20 independent regular-wave runs). Neither can be made cheap -- the
 * integration is sequential by nature -- but neither has to happen where the
 * frames are drawn.
 *
 * The sweep is the piece with real parallelism in it: the twenty periods do not
 * depend on each other, so a pool of workers takes a slice each.
 *
 * Nothing structured-cloneable survives of a `WaveField`, so a job carries the
 * plain wave spec and the field is rebuilt here. Seeded phases make it identical
 * to the one on the other side, not merely similar.
 */

import { raoPointChunked } from "./metrics.js";
import { Runner } from "./sim.js";
import { buildWave } from "./wavespec.js";

const DEG = 180 / Math.PI;

/**
 * Settle a design: carry `spec.seconds` of simulated time forward from the state
 * the page is at now, and hand back the final state plus the motion window.
 */
function preroll(spec) {
  const wave = buildWave(spec.waveSpec);
  const runner = new Runner(spec.design, wave, {
    windSpeed: spec.waveSpec.windSpeed,
    gustIntensity: spec.waveSpec.gust,
    dt: spec.dt,
    tRamp: spec.tRamp,
  });
  if (!runner.hyd.floats) return { floats: false };
  // A design settled for the first time has no prior state but must still start
  // at the page's clock, or it integrates from t = 0 and lands in the wrong part
  // of the wave -- which is exactly the case for a ghost just ticked on.
  if (spec.t0 !== undefined) runner.t = spec.t0;
  if (spec.y0) runner.y = Float64Array.from(spec.y0);

  const n = Math.ceil(spec.seconds / spec.sample) + 2;
  const out = {
    t: new Float64Array(n), tilt: new Float64Array(n), rate: new Float64Array(n),
    sway: new Float64Array(n), heave: new Float64Array(n), clearance: new Float64Array(n),
  };
  let k = 0;
  let accum = 0;
  runner.advance(spec.seconds, (t, y) => {
    accum += runner.dt;
    if (accum < spec.sample || k >= n) return;
    accum = 0;
    const [cx, cz] = runner.camera(y);
    out.t[k] = t;
    out.tilt[k] = y[2] * DEG;
    out.rate[k] = y[5] * DEG;
    out.sway[k] = cx;
    out.heave[k] = cz;
    out.clearance[k] = cz - wave.etaAt(cx, t);
    k++;
  });

  const cut = (a) => a.subarray(0, k).slice();
  const samples = {
    t: cut(out.t), tilt: cut(out.tilt), rate: cut(out.rate),
    sway: cut(out.sway), heave: cut(out.heave), clearance: cut(out.clearance),
  };
  return {
    floats: true,
    diverged: runner.diverged,
    t: runner.t,
    y: Float64Array.from(runner.y),
    samples,
  };
}

/** Transferables of a preroll result, so the six channels move rather than copy. */
function prerollTransfer(result) {
  if (!result.samples) return [];
  return [result.y.buffer, ...Object.values(result.samples).map((a) => a.buffer)];
}

/** This worker's slice of the sweep. Each row is posted the moment it is done. */
function rao(spec, id) {
  const rows = [];
  for (const { index, period } of spec.periods) {
    let row;
    try {
      const it = raoPointChunked(spec.design, period, spec.opts);
      let s = it.next();
      while (!s.done) s = it.next();
      row = s.value;
    } catch {
      row = { period, tilt: NaN, sway: NaN, heave: NaN, rate: NaN, waveSlope: NaN };
    }
    rows.push({ index, row });
    self.postMessage({ kind: "progress", id, index, row });
  }
  return { rows };
}

self.onmessage = (e) => {
  const { kind, id } = e.data;
  if (kind === "ping") { self.postMessage({ kind: "pong", id }); return; }
  try {
    if (kind === "preroll") {
      const result = preroll(e.data);
      self.postMessage({ kind: "done", id, result }, prerollTransfer(result));
    } else if (kind === "rao") {
      self.postMessage({ kind: "done", id, result: rao(e.data, id) });
    } else {
      self.postMessage({ kind: "error", id, message: `unknown job ${kind}` });
    }
  } catch (err) {
    self.postMessage({ kind: "error", id, message: String((err && err.message) || err) });
  }
};
