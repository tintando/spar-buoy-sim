/**
 * One place that turns the page's plain wave settings into a `WaveField`.
 *
 * A `WaveField` is not structured-cloneable -- it carries typed arrays behind
 * derived per-component tables -- so a worker cannot be handed one. It is handed
 * the plain spec instead and rebuilds the field with this function. The phases
 * come from a seeded PRNG (`mulberry32`), so the worker's sea is bit-identical
 * to the main thread's rather than merely statistically similar.
 */

import { WaveField } from "./waves.js";

/** The plain, cloneable description of a sea state. */
export function defaultWaveSpec() {
  return {
    mode: "preset", preset: "light-chop", hs: 0.1, tp: 1.4, depth: 5.0,
    components: 24, seed: 12345, regularH: 0.1, regularT: 1.4,
    windSpeed: 0, gust: 0.0, fetch: 800,
  };
}

export function buildWave(w) {
  const opts = { n: w.components, seed: w.seed, spectrum: "jonswap" };
  if (w.mode === "regular") return WaveField.regular(w.regularH, w.regularT, w.depth);
  if (w.mode === "wind") return WaveField.fromWind(Math.max(w.windSpeed, 0.5), w.fetch, w.depth, opts);
  if (w.mode === "preset") return WaveField.fromPreset(w.preset, w.depth, opts);
  return WaveField.irregular(w.hs, w.tp, w.depth, opts);
}
