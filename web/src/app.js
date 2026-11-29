/**
 * Wiring: controls -> design -> live simulation -> scene, readouts and charts.
 *
 * The physics modules are ports of the Python engine, formula for formula. This
 * file is the only part with no counterpart on that side.
 */

import { Body, rodMassPerM } from "./body.js";
import { defaultPresetDesign } from "./default-preset.js";
import { DESIGN_PRESET_NAMES, designPresetCopy } from "./design-presets.js";
import { LANGS, applyStatic, lang, setLang, t } from "./i18n.js";
import { FOAM_STEP, MATERIALS, PRESETS, ROD_PRESETS, pipeWall, snapFoamHeight } from "./constants.js";
import { solveEquilibrium, trimBallast, windHeel } from "./hydrostatics.js";
import { MotionWindow, raoPointChunked } from "./metrics.js";
import { Runner } from "./sim.js";
import { buildWave } from "./wavespec.js";
import { LineChart, expFmt } from "./ui/charts.js";
import * as C from "./ui/controls.js";
import { WorkerPool } from "./ui/pool.js";
import {
  IDENTITIES, MAX_GHOSTS, exportJson, hasStoredPresets, importJson, loadPresets, newPreset,
  presetRow, savePresets, silhouette,
} from "./ui/presets.js";
import { Scene, drawStackKey } from "./ui/scene.js";
import { ghostDash, invalidateTheme } from "./ui/theme.js";
import { runSelfTest } from "./selftest.js";

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;

const state = {
  design: { ...defaultPresetDesign(), n_strips: 160 },
  wave: { mode: "preset", preset: "light-chop", hs: 0.1, tp: 1.4, depth: 5.0,
          components: 24, seed: 12345, regularH: 0.1, regularT: 1.4,
          windSpeed: 0, gust: 0.0, fetch: 800 },
  running: true,
  speed: 1.0,
  trimFraction: 0.4,
};

let runner = null;
let hyd = null;
let wave = null;
let scene = null;
let motion = null;
let charts = {};
let chips = {};
/**
 * What the page opened with: the design, the sea and the trim point. A slider
 * marks its starting value with a rose tick and turns its readout rose once it
 * has left it, so this is the reference for "what has changed". Set in `boot`.
 */
let DEF = null;
let reads = {};
let lastFrame = 0;
let sampleAccum = 0;
let prerollTimer = null;
let raoTimer = null;
let settling = false;   // a main-thread preroll is fast-forwarding the runner
let pipeCtl = {};
let foamCtl = {};

/** Least foam left around the pipe once the disk is drilled, on diameter. */
const MIN_FOAM_MARGIN = 0.006;

/**
 * Every design control registers here with the `state.design` key it edits, so
 * loading a preset can push the whole design back into the DOM. Before this
 * there was no such route -- only the four pipe rows knew how to resync.
 */
const ctl = [];

/** presetId -> { preset, runner, motion, silhouette, accum, summary }, in list order. */
const ghosts = new Map();
let presets = [];
let presetUi = null;
let compareUi = null;
let storageBlocked = false;

/**
 * Finished RAO sweeps, keyed by design and depth. A sweep depends on nothing
 * else, so re-ticking a preset is free and only a change of depth invalidates.
 */
const raoCache = new Map();
const RAO_CACHE_MAX = 24;

const PREROLL_SECONDS = 20;
const SAMPLE_DT = 0.02;
const RAO_PERIODS = 20;
/**
 * Strips for the sweep only. Twenty short simulations per design, and doubling
 * the strips moves the answer by under 3% (tests/test_dynamics.py). The ghosts in
 * the live run do *not* get this treatment: a systematic 3% bias is exactly what
 * a comparison feature must not carry.
 */
const RAO_STRIPS = 80;
/** Milliseconds of integration the fallback path allows itself per frame. */
const FRAME_BUDGET_MS = 5;
/** Steps between budget checks when there is no worker: ~2 ms of work. */
const FALLBACK_CHUNK = 8;

/**
 * Every rebuild invalidates whatever the background is computing. A counter is
 * enough: a result arriving for an older generation is simply dropped, and the
 * pool terminates the worker that is still producing it.
 */
let generation = 0;

const pool = new WorkerPool();

function peakPeriod() { return wave?.tp || state.wave.tp || 1.4; }

/** The note on the drawing while a new design settles; the page is not frozen. */
function setBadge(text) {
  const n = $("preroll");
  if (!n) return;
  if (text) { n.textContent = text; n.hidden = false; } else { n.hidden = true; }
}

/**
 * The status meta line: `● running · t = 12.4 s · 60 fps`. The dot is green while
 * the simulation runs, grey when paused, rose when the design needs attention.
 */
const fpsMeter = { frames: 0, since: 0, value: 0 };
function updateStatus() {
  const n = $("status");
  if (!n || !runner || !hyd) return;
  const sunk = !hyd.floats;
  const attention = sunk || runner.diverged;
  const mode = attention ? "attention" : state.running ? "running" : "paused";
  const word = sunk ? t("chip.sinks") : runner.diverged ? t("status.diverged")
    : t(state.running ? "status.running" : "status.paused");
  n.dataset.state = mode;
  const sep = '<span class="sep" aria-hidden="true">·</span>';
  n.innerHTML =
    `<span class="status-dot" aria-hidden="true"></span><span>${word}</span>${sep}` +
    `<span class="mono">t = ${runner.t.toFixed(1)} s</span>${sep}` +
    `<span class="mono">${fpsMeter.value}</span><span>fps</span>`;
}

/** One motion sample, from whichever loop is driving the runner. */
function pushSample(t, y, trace = false) {
  sampleAccum += runner.dt;
  if (sampleAccum < SAMPLE_DT) return;
  sampleAccum = 0;
  const [cx, cz] = runner.camera(y);
  motion.push(t, y[2] * DEG, y[5] * DEG, cx, cz, cz - wave.etaAt(cx, t));
  if (trace) scene.pushTrace(t, cx, cz);
}

// -- ghosts -------------------------------------------------------------------

/**
 * A saved design, simulated beside the live one.
 *
 * The ghost's runner is an ordinary `Runner` over the *same* `wave` object as the
 * live one -- not a copy of it, the same instance -- so the sea is identical by
 * construction and costs no extra memory. It runs at the live design's strip
 * count, which fixes its price at about 1 ms per frame and keeps the two answers
 * comparable at the third digit.
 */
const ghostDesign = (preset) => ({ ...preset.design, n_strips: state.design.n_strips });

function makeGhostRunner(preset, tRamp) {
  const r = new Runner(ghostDesign(preset), wave, {
    windSpeed: state.wave.windSpeed,
    gustIntensity: state.wave.gust,
    dt: runner.dt,
    tRamp,
  });
  r.tRamp = tRamp;
  return r;
}

/**
 * One ghost's advance, shaped like `pushSample` but without the scene trace --
 * there is one camera path drawn, and it belongs to the live buoy.
 *
 * `seconds` is whatever the live runner was just given, so with the same `dt`
 * both take the same number of steps and the clocks stay equal to the bit.
 */
function advanceGhost(g, seconds) {
  const r = g.runner;
  if (!r || !r.hyd.floats || r.diverged) return;
  r.advance(seconds, (t, y) => {
    g.accum += r.dt;
    if (g.accum < SAMPLE_DT) return;
    g.accum = 0;
    const [cx, cz] = r.camera(y);
    g.motion.push(t, y[2] * DEG, y[5] * DEG, cx, cz, cz - wave.etaAt(cx, t));
  });
}

/** Make the ghost map match the ticked presets, keeping the list's order. */
function syncGhosts() {
  const next = new Map();
  for (const p of presets) {
    if (!p.on) continue;
    const had = ghosts.get(p.id);
    if (had) { had.preset = p; next.set(p.id, had); continue; }
    next.set(p.id, {
      preset: p, runner: null, motion: new MotionWindow(30, SAMPLE_DT),
      silhouette: null, accum: 0, summary: null, error: null,
    });
  }
  ghosts.clear();
  let i = 0;
  for (const [id, g] of next) { g.index = i++; ghosts.set(id, g); }
}

/** Rebuild every ghost beside the live runner, on the live clock. */
function rebuildGhosts({ keepTime, tRamp }) {
  for (const g of ghosts.values()) {
    const prevY = keepTime && g.runner && g.runner.hyd.floats && !g.runner.diverged
      ? Float64Array.from(g.runner.y)
      : null;
    g.accum = 0;
    g.summary = null;
    try {
      g.runner = makeGhostRunner(g.preset, tRamp);
      g.error = null;
    } catch (err) {
      g.runner = null;
      g.silhouette = null;
      g.error = String((err && err.message) || err);
      g.motion.clear();
      continue;
    }
    g.silhouette = silhouette(g.runner.body);
    if (!g.runner.hyd.floats) { g.motion.clear(); continue; }
    // Lockstep is the point: a ghost starts at the live clock, from the state it
    // carried over if it has one and from its own still-water equilibrium if not.
    g.runner.t = runner.t;
    if (prevY) {
      g.runner.y = prevY;
    } else {
      // Equilibrium fixes the draft and the trim, but it puts the buoy at x = 0,
      // and by the time a preset is ticked on the live one has drifted metres
      // away -- an unmoored buoy does. Start the ghost where the live buoy is, so
      // the two are actually superimposed and, at the same x and the same t, in
      // literally the same water. What drift there is after that is the ghost's own.
      g.runner.y[0] = runner.y[0];
      g.motion.clear();
    }
  }
}

/** Ghost state as the scene wants it. */
function ghostDrawList() {
  const out = [];
  for (const g of ghosts.values()) {
    if (!g.runner || !g.runner.hyd.floats || !g.silhouette) continue;
    out.push({
      silhouette: g.silhouette,
      y: g.runner.y,
      sRef: g.runner.fm.sRef,
      name: g.preset.name,
      index: g.index,
      identity: g.preset.identity,
      z0: g.runner.hyd.z0,
      sTop: g.runner.body.sTop,
    });
  }
  return out;
}

/** A change to which presets are ticked: resync, then settle the whole batch. */
function refreshGhosts() {
  syncGhosts();
  rebuild({ keepTime: true });
}

// -- rebuild ------------------------------------------------------------------

function rebuild({ keepTime = false } = {}) {
  generation++;
  settling = false;
  pool.cancelGroup("preroll");
  pool.cancelGroup("rao");

  wave = buildWave(state.wave);
  const prevT = keepTime && runner ? runner.t : 0;
  const prevY = keepTime && runner && !runner.diverged ? Float64Array.from(runner.y) : null;
  const tRamp = keepTime ? 0 : 4.0;
  runner = new Runner(state.design, wave, {
    windSpeed: state.wave.windSpeed,
    gustIntensity: state.wave.gust,
    dt: 0.005,
    tRamp,
  });
  runner.tRamp = tRamp;
  hyd = runner.hyd;
  if (prevY && hyd.floats) { runner.t = prevT; runner.y = prevY; }
  runner.refreshDiag();
  rebuildGhosts({ keepTime, tRamp });
  scene.reset();
  sampleAccum = 0;
  updateStatics();
  drawStackKey($("stack-key"), runner.body, hyd);
  scheduleRao();
  schedulePreroll();
}

// -- settling the new design --------------------------------------------------

/**
 * Run the new design forward so the rolling statistics are settled.
 *
 * Without this, every slider nudge empties the 30-second window and the readouts
 * would take half a minute of real time to mean anything -- useless for the
 * comparison the sliders exist to support. Debounced, so a drag stays live and
 * the catch-up happens once, when the hand stops.
 *
 * Twenty seconds of integration is about 1.3 s of work, which is why it happens
 * in a worker. The scene keeps running live from where it is while that goes on
 * and snaps to the settled state when it arrives.
 */
function schedulePreroll() {
  clearTimeout(prerollTimer);
  prerollTimer = setTimeout(() => startPreroll(generation), 320);
}

/**
 * Everything that has to be settled: the live runner, then every floating ghost.
 *
 * A ghost cannot be settled on its own -- by the time its twenty seconds landed,
 * the live runner would have moved on and the lockstep that makes the overlay an
 * A/B would be gone. So they go as one batch, from one `t0`, and land together.
 */
function prerollTargets() {
  const out = [];
  if (hyd.floats) out.push({ runner, motion, design: state.design, isLive: true, ghost: null });
  for (const g of ghosts.values()) {
    if (!g.runner || !g.runner.hyd.floats) continue;
    out.push({ runner: g.runner, motion: g.motion, design: g.runner.body.design, isLive: false, ghost: g });
  }
  return out;
}

async function startPreroll(gen) {
  if (gen !== generation) return;
  if (!hyd.floats) motion.clear();
  const targets = prerollTargets();
  if (!targets.length) { setBadge(null); return; }
  setBadge(targets.length > 1 ? t("badge.settlingN", targets.length) : t("badge.settling"));

  const threaded = await pool.ready();
  if (gen !== generation) return;   // the probe can take a moment on the first call

  if (threaded) {
    // One t0 for the whole batch, so what comes back is still in lockstep. The
    // pool runs four at a time, so five designs are barely more wall time than one.
    const t0 = runner.t;
    try {
      const results = await Promise.all(targets.map((tg) => pool.submit({
        kind: "preroll", group: "preroll",
        design: tg.design,
        waveSpec: { ...state.wave },
        seconds: PREROLL_SECONDS, sample: SAMPLE_DT,
        dt: tg.runner.dt, tRamp: tg.runner.tRamp,
        t0, y0: Array.from(tg.runner.y),
      })));
      if (gen !== generation) return;
      targets.forEach((tg, i) => applyPreroll(tg, results[i]));
      setBadge(null);
      updateMotion();
    } catch (err) {
      if (err.cancelled || gen !== generation) return;
      prerollOnMainThread(gen);  // the worker died; finish it here
    }
    return;
  }
  prerollOnMainThread(gen);
}

/** Adopt one target's settled state, computed off-thread. */
function applyPreroll(tg, res) {
  if (!res.floats) { tg.motion.clear(); return; }
  tg.motion.load(res.samples);
  tg.runner.t = res.t;
  tg.runner.y = Float64Array.from(res.y);
  tg.runner.diverged = !!res.diverged;
  if (tg.isLive) {
    runner.refreshDiag();
    scene.reset();
    sampleAccum = 0;
  } else {
    tg.ghost.accum = 0;
  }
}

/**
 * No worker: fast-forward the live runner a frame-budget at a time.
 *
 * Slower in wall time than a worker and the scene visibly races while it runs,
 * but the frame rate holds, which is the thing that actually matters.
 */
function prerollOnMainThread(gen) {
  const targets = prerollTargets();
  for (const tg of targets) {
    tg.motion.clear();
    if (tg.isLive) { scene.reset(); sampleAccum = 0; } else tg.ghost.accum = 0;
  }
  if (!targets.length) { setBadge(null); return; }
  settling = true;
  let remaining = PREROLL_SECONDS;
  const slice = FALLBACK_CHUNK * runner.dt;

  const tick = () => {
    if (gen !== generation) return;
    const started = performance.now();
    // Every target takes the same slice before the budget is looked at again, so
    // wall time grows with the ghost count while the frame rate does not.
    while (remaining > 1e-9 && performance.now() - started < FRAME_BUDGET_MS) {
      const step = Math.min(remaining, slice);
      for (const tg of targets) {
        if (tg.isLive) runner.advance(step, pushSample);
        else advanceGhost(tg.ghost, step);
      }
      remaining -= step;
      if (runner.diverged) break;
    }
    setBadge(t("badge.settlingPct", Math.round(100 * (1 - remaining / PREROLL_SECONDS))));
    if (remaining > 1e-9 && !runner.diverged) { requestAnimationFrame(tick); return; }
    settling = false;
    runner.refreshDiag();
    setBadge(null);
    updateMotion();
  };
  requestAnimationFrame(tick);
}

/** Whether this design places its foam explicitly, rather than through the sliders. */
const hasStacks = (d) => Array.isArray(d.foam_stacks) && d.foam_stacks.length > 0;

/**
 * Explicit foam stacks, forced into the shape the engine expects.
 *
 * The page has no control that writes these -- they arrive from a named design, a
 * stored row or an imported file -- so this is the one place that has to survive
 * junk. A stack is `{ at, d, n }`: metres up from the *bottom of the pipe*, metres
 * of diameter, and a whole count of 3 cm discs. Anything unusable is dropped rather
 * than clamped into a design nobody asked for, and a diameter that would not clear
 * the pipe is widened the same way the slider's lower bound would have.
 *
 * `foamLayout` still owns the real invariants -- ordering, capping at the pipe, the
 * overlap check -- because a stored design has to be normalised the same way in the
 * headless engine, where this function does not run.
 */
function normalizeStacks(d) {
  if (!Array.isArray(d.foam_stacks)) return [];
  const out = [];
  for (const raw of d.foam_stacks) {
    if (!raw || typeof raw !== "object") continue;
    const n = Math.round(Number(raw.n));
    const at = Number(raw.at);
    let dia = Number(raw.d);
    if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(at) || !Number.isFinite(dia)) continue;
    if (dia <= d.pipe_d + MIN_FOAM_MARGIN) dia = d.pipe_d + MIN_FOAM_MARGIN;
    out.push({ at: Math.min(Math.max(at, 0), d.pipe_len), d: dia, n });
  }
  return out;
}

/**
 * The two couplings the drilled-foam geometry imposes, enforced where the design
 * is written rather than where it is read: the disk is threaded onto the pipe, so
 * it can be no taller than the pipe is long, and it has to be fatter than the
 * pipe it is drilled over. `buildSegments` clamps the first and throws on the
 * second, and a page that threw mid-drag would go blank.
 *
 * Snapping here as well as in the engine is deliberate. The engine has to snap,
 * because a design can arrive from a stored preset or an imported file; doing it
 * here too keeps the number the readout shows equal to the number that gets
 * built, which is the whole reason the slider steps in 3 cm.
 */
function reconcileDesign(d) {
  d.foam_stacks = normalizeStacks(d);
  d.foam_h = Math.min(snapFoamHeight(d.foam_h), d.pipe_len);
  if (d.foam_d <= d.pipe_d + MIN_FOAM_MARGIN) d.foam_d = d.pipe_d + MIN_FOAM_MARGIN;
  // A null wall means "look it up in the nominal table", which the page no longer
  // offers as a choice. Designs carrying one still arrive -- an older stored preset,
  // an imported file, the engine's own default -- so it is resolved to the number
  // that table would have given, once, here, and the slider is never handed a null.
  if (d.pipe_wall_mm === null || d.pipe_wall_mm === undefined) {
    d.pipe_wall_mm = Number((pipeWall(d.pipe_d * 1e3, null) * 1e3).toFixed(2));
  }
  // A camera saved before the optical centre had its own field had it at the CG.
  if (d.camera && !Number.isFinite(d.camera.lens_at)) {
    d.camera = { ...d.camera, lens_at: (d.camera.cg_offset ?? 0.5) * d.camera.height };
  }
  if (d.rod_mass === undefined) d.rod_mass = null;
  d.pipe_seal_above_foam = !!d.pipe_seal_above_foam;
  return d;
}

function setDesign(patch) {
  Object.assign(state.design, patch);
  reconcileDesign(state.design);
  rebuild({ keepTime: true });
}

function setWave(patch) {
  Object.assign(state.wave, patch);
  rebuild({ keepTime: true });
}

// -- verdicts -----------------------------------------------------------------

/**
 * `hyd.note` is an English marker, not display text: `trimBallast` tests it with
 * `startsWith("sinks")` to tell an overweight design from an underweight one, so
 * the string itself has to stay put and the translation happens here.
 */
function hydNote(note) {
  if (!note) return "";
  if (note.startsWith("sinks")) return t("hyd.sinks");
  if (note.startsWith("no waterline")) return t("hyd.noWaterline");
  return note;
}

/**
 * `waterlineComponent` is a segment name in every normal case and a short English
 * phrase in the two degenerate ones, so it cannot go straight into a key: there is
 * no `part.above the stack`, and a missing key renders as itself.
 */
const PART_KEY = { "above the stack": "part.aboveStack", "below the keel": "part.belowKeel" };
const partName = (wl) => t(PART_KEY[wl] || `part.${wl}`);

/**
 * A natural period against the wave peak. Clear of it by 2x reads plainly; nearer
 * than that the value is out of range, and the note says how near.
 */
function periodVerdict(T, tp) {
  if (!Number.isFinite(T)) return { value: t("chip.noRestoring"), state: "bad", why: t("verdict.unstable") };
  const ratio = T / tp;
  const value = T.toFixed(2);
  if (ratio >= 2) return { value, unit: "s", state: "ok", why: t("verdict.clear") };
  if (ratio >= 1.4) return { value, unit: "s", state: "warn", why: t("verdict.nearBand") };
  return { value, unit: "s", state: "bad", why: t("verdict.inBand") };
}

/** The period verdicts, for the chart markers that echo them. */
const verdictState = { heave: "ok", pitch: "ok" };
/** A chart marker for a natural period: ink while it is clear, else its verdict colour. */
const verdictTone = (k) => (verdictState[k] === "ok" ? "ink" : verdictState[k]);

function updateStatics() {
  const tp = peakPeriod();
  const body = runner.body;

  if (!hyd.floats) {
    const note = hydNote(hyd.note);
    const none = t("value.none");
    chips.heave.set({ value: none, state: "bad", title: note });
    chips.pitch.set({ value: none, state: "bad", title: note });
    chips.stability.set({ value: t("chip.sinks"), state: "bad", why: note, title: note });
    chips.waterline.set({ value: none, state: "bad", title: note });
    verdictState.heave = verdictState.pitch = "bad";
    for (const k of Object.keys(reads)) reads[k].set(none);
    $("verdict-note").textContent = note;
    updateStatus();
    return;
  }

  const hv = periodVerdict(hyd.tHeave, tp);
  chips.heave.set({ ...hv, title: t("chip.title.heave", tp.toFixed(2)) });
  const pv = periodVerdict(hyd.tPitch, tp);
  chips.pitch.set({ ...pv, title: t("chip.title.pitch", tp.toFixed(2)) });
  verdictState.heave = hv.state;
  verdictState.pitch = pv.state;
  chips.stability.set({
    value: `GM ${(hyd.gm * 100).toFixed(1)}`, unit: "cm",
    state: hyd.gm >= 0.05 ? "ok" : hyd.gm > 0 ? "warn" : "bad",
    why: hyd.gm >= 0.05 ? t("verdict.gmOk") : hyd.gm > 0 ? t("verdict.lowGm") : t("verdict.unstable"),
    title: `KB ${(hyd.kb * 100).toFixed(1)} cm, KG ${(hyd.kg * 100).toFixed(1)} cm, BM ${(hyd.bm * 1000).toFixed(2)} mm`,
  });
  // "rod" is unreachable -- the rod displaces nothing, so the surface can never
  // rest on it -- and "camera" is the failure it leaves behind: the buoy has sunk
  // past the mast until the camera itself is what floats. Both of those and fat
  // foam read as bad; the pipe is the one good answer.
  const wl = hyd.waterlineComponent;
  chips.waterline.set({
    value: partName(wl),
    state: wl === "pipe" ? "ok" : wl === "foam" || wl === "camera" ? "bad" : "warn",
    why: wl === "pipe" ? t("verdict.onPipe") : wl === "camera" ? t("verdict.sunk") : t("verdict.offPipe"),
    title: t("chip.title.waterline"),
  });

  reads.draft.set((hyd.draft * 100).toFixed(1));
  reads.mass.set((hyd.massStruct * 1000).toFixed(0));
  const ball = body.segment("ballast");
  reads.ballastd.set(ball ? (ball.dOuter * 1000).toFixed(1) : t("value.none"));
  reads.volume.set((hyd.volume * 1e6).toFixed(0));
  reads.awp.set((hyd.aWp * 1e4).toFixed(1));
  reads.gm.set((hyd.gm * 100).toFixed(1));
  reads.freeboard.set((hyd.cameraHeight * 100).toFixed(1));
  reads.theave.set(Number.isFinite(hyd.tHeave) ? hyd.tHeave.toFixed(2) : t("value.none"));
  reads.tpitch.set(Number.isFinite(hyd.tPitch) ? hyd.tPitch.toFixed(2) : t("value.none"));
  reads.heel.set(state.wave.windSpeed > 0 ? windHeel(body, hyd, state.wave.windSpeed).toFixed(2) : "0.00");

  const lam = wave.wavelength;
  $("verdict-note").innerHTML =
    t("note.wavelength", lam.toFixed(2), body.sTop.toFixed(2), (body.sTop / lam).toFixed(2)) +
    (hyd.bm < 0.01 ? t("note.bm", (hyd.bm * 1000).toFixed(2), hyd.kb > hyd.kg) : "");
}

// -- live loop ----------------------------------------------------------------

function frame(now) {
  requestAnimationFrame(frame);
  const dtWall = Math.min(0.1, (now - lastFrame) / 1000 || 0);
  lastFrame = now;

  // While a main-thread preroll is fast-forwarding, it *is* the advance.
  if (state.running && hyd.floats && !runner.diverged && !settling) {
    // The same `seconds` for the live runner and every ghost: same dt, same step
    // count, same clock. The real cost driver is speed x (1 + ghosts).
    const dtSim = dtWall * state.speed;
    runner.advance(dtSim, (t, y) => pushSample(t, y, true));
    for (const g of ghosts.values()) advanceGhost(g, dtSim);
  }

  // The waterline and CB markers come from a full force evaluation -- 78 us, a
  // sizeable share of a frame -- so the scene reads the cached diagnostic and
  // the cache is refreshed at the UI cadence below.
  const diag = runner.diag;
  scene.draw({
    runner, hyd, wave, t: runner.t, y: runner.y,
    waterlineS: diag ? diag.waterlineS : NaN,
    sCb: diag ? diag.sCb : hyd.kb,
    ghosts: ghostDrawList(),
  });

  fpsMeter.frames++;
  if (now - fpsMeter.since >= 1000) {
    fpsMeter.value = Math.round((fpsMeter.frames * 1000) / (now - fpsMeter.since || 1));
    fpsMeter.frames = 0;
    fpsMeter.since = now;
  }

  if (now - (frame._lastUi || 0) > 180) {
    frame._lastUi = now;
    runner.refreshDiag();
    updateMotion();
    updateStatus();
  }
}

function updateMotion() {
  const m = motion.summary();
  if (m) {
    reads.tilt.set(m.tiltRmsDeg.toFixed(2));
    reads.tiltPeak.set(m.tiltPeakDeg.toFixed(2));
    reads.rate.set(m.tiltRateRmsDps.toFixed(1));
    reads.ratePeak.set(m.tiltRatePeakDps.toFixed(1));
    reads.sway.set(m.swayRmsCm.toFixed(1));
    reads.swayPeak.set(m.swayPeakCm.toFixed(1));
    reads.heave.set(m.heaveRmsCm.toFixed(1));
    reads.drift.set(m.driftSpeedCmS.toFixed(1));
    const c = m.clearanceMinCm;
    reads.clearance.set(c.toFixed(1),
      c < 0 ? t("read.clearanceHit") : c < 5 ? t("read.clearanceLow") : "",
      c < 0 ? "bad" : c < 5 ? "warn" : "ok");
    reads.fdom.set(Number.isFinite(m.fTiltPeak) ? `${m.fTiltPeak.toFixed(2)}` : t("value.none"));
    reads.tdom.set(Number.isFinite(m.fTiltPeak) && m.fTiltPeak > 0 ? (1 / m.fTiltPeak).toFixed(2) : t("value.none"));
  }
  if (!m && !ghosts.size) return;

  const gs = [...ghosts.values()];
  for (const g of gs) g.summary = g.motion.summary();
  // A ghost's window fills on its own clock, so a curve appears as soon as it has
  // one and not before. The live design is the ink line; every ghost is grey and
  // dashed in the rhythm its preset row shows.
  const drawable = gs.filter((g) => g.motion.count > 2);
  const ghostLine = (g, chan) => ({
    name: g.preset.name,
    x: g.motion.series("t"), y: g.motion.series(chan),
    role: "ghost", identity: g.preset.identity,
  });

  const ts = motion.series("t");
  charts.tilt.set([
    { name: t("series.live"), x: ts, y: motion.series("tilt"), role: "primary" },
    ...drawable.map((g) => ghostLine(g, "tilt")),
  ]);

  const swayCm = (mw) => Float64Array.from(mw.series("sway"), (v) => v * 100);
  charts.sway.set([
    { name: t("series.live"), x: ts, y: detrendCm(ts, swayCm(motion)), role: "primary" },
    ...drawable.map((g) => {
      const gt = g.motion.series("t");
      return { ...ghostLine(g, "sway"), x: gt, y: detrendCm(gt, swayCm(g.motion)) };
    }),
  ]);

  const tp = peakPeriod();
  // The wave peak is the sea, drawn in ink; a natural period is drawn the same
  // way while it is clear of the waves and turns rose when its verdict does.
  const markers = [
    { at: 1 / tp, tone: "teal", label: t("marker.waves", tp.toFixed(1)) },
  ];
  if (Number.isFinite(hyd.tHeave)) markers.push({ at: 1 / hyd.tHeave, tone: verdictTone("heave"), label: t("marker.heave", hyd.tHeave.toFixed(1)) });
  if (Number.isFinite(hyd.tPitch)) markers.push({ at: 1 / hyd.tPitch, tone: verdictTone("pitch"), label: t("marker.pitch", hyd.tPitch.toFixed(1)) });
  const psd = [];
  if (m) psd.push({ name: t("series.live"), x: m.spectra.tilt.f, y: m.spectra.tilt.psd, role: "primary" });
  for (const g of drawable) {
    if (!g.summary) continue;
    const sp = g.summary.spectra.tilt;
    psd.push({ name: g.preset.name, x: sp.f, y: sp.psd, role: "ghost", identity: g.preset.identity });
  }
  charts.psd.set(psd, markers);

  updateCompare(m);
}

// -- compare table ------------------------------------------------------------

/**
 * The live design against every ticked preset, four numbers each.
 *
 * It sits outside the `reads` registry on purpose: `updateStatics` blanks every
 * key in `reads` when the live design sinks, and a ghost that floats should still
 * report its numbers when the thing beside it does not.
 */
const COMPARE_COLS = [["compare.tilt", "°"], ["compare.sway", "cm"], ["compare.theave", "s"], ["compare.draft", "cm"]];

function buildCompare() {
  const group = C.group(t("compare.title"), t("compare.hint"));
  const table = C.el("div", "compare");
  table.id = "compare-table";
  group.append(table);
  group.hidden = true;
  $("readouts").append(group);
  compareUi = { group, table, signature: "", cells: [] };
}

/** What the rows look like; a change here means the DOM has to be rebuilt. */
function compareSignature() {
  return [lang(), ...[...ghosts.values()].map((g) => `${g.preset.id}~${g.preset.name}~${g.preset.identity}`)].join("|");
}

function renderCompareRows() {
  const { table } = compareUi;
  table.textContent = "";
  compareUi.cells = [];

  const head = C.el("div", "compare-row compare-head");
  for (const [key, unit] of COMPARE_COLS) {
    const cell = C.el("span", "compare-col", t(key));
    cell.append(C.el("span", "unit", unit));
    head.append(cell);
  }
  table.append(head);

  const lines = [
    { name: t("series.live"), mark: C.markSample("line") },
    ...[...ghosts.values()].map((g) => ({ name: g.preset.name, mark: C.markSample("series", g.preset.identity) })),
  ];
  for (const line of lines) {
    const row = C.el("div", "compare-row");
    const name = C.el("span", "compare-name");
    name.append(line.mark, C.el("span", null, line.name));
    row.append(name);
    const cells = COMPARE_COLS.map(() => {
      const c = C.el("span", "compare-value", t("value.none"));
      row.append(c);
      return c;
    });
    compareUi.cells.push(cells);
    table.append(row);
  }
}

function setCompareRow(cells, m, h) {
  if (!cells) return;
  const floats = !!(h && h.floats);
  const pending = floats ? "…" : t("value.none");
  cells[0].textContent = m ? m.tiltRmsDeg.toFixed(2) : pending;
  cells[1].textContent = m ? m.swayRmsCm.toFixed(1) : pending;
  cells[2].textContent = floats && Number.isFinite(h.tHeave) ? h.tHeave.toFixed(2) : t("value.none");
  cells[3].textContent = floats ? (h.draft * 100).toFixed(1) : t("value.none");
}

function updateCompare(m) {
  if (!compareUi) return;
  compareUi.group.hidden = ghosts.size === 0;
  if (!ghosts.size) return;
  const sig = compareSignature();
  if (sig !== compareUi.signature) { compareUi.signature = sig; renderCompareRows(); }
  setCompareRow(compareUi.cells[0], m, hyd);
  let i = 1;
  for (const g of ghosts.values()) setCompareRow(compareUi.cells[i++], g.summary, g.runner && g.runner.hyd);
}

function detrendCm(t, x) {
  let st = 0, sx = 0, stt = 0, stx = 0;
  const n = x.length;
  for (let i = 0; i < n; i++) { st += t[i]; sx += x[i]; stt += t[i] * t[i]; stx += t[i] * x[i]; }
  const den = n * stt - st * st;
  const slope = den !== 0 ? (n * stx - st * sx) / den : 0;
  const c = (sx - slope * st) / n;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] - (slope * t[i] + c);
  return out;
}

// -- RAO ----------------------------------------------------------------------

/**
 * Twenty regular-wave runs, one per period. This is the one place in the model
 * with genuine parallelism -- the periods do not depend on each other -- so the
 * pool takes a slice each. Without workers it is the same sweep, resumed under a
 * frame budget.
 */
function scheduleRao() {
  clearTimeout(raoTimer);
  raoTimer = setTimeout(() => startRao(generation), 450);
}

const nanRow = (period) => ({ period, tilt: NaN, sway: NaN, heave: NaN, rate: NaN, waveSlope: NaN });

/** A sweep is fully determined by the design and the depth, so that is the key. */
const raoKey = (design, depth) => `${JSON.stringify(design)}|${depth}`;

function cacheRao(key, rows) {
  raoCache.delete(key);
  raoCache.set(key, rows.slice());
  while (raoCache.size > RAO_CACHE_MAX) raoCache.delete(raoCache.keys().next().value);
}

/** The live design first, then each floating ghost: what the sweep has to cover. */
function raoDesigns() {
  const out = [{
    key: "live", name: t("series.cameraTilt"), role: "primary",
    design: { ...state.design, n_strips: RAO_STRIPS },
  }];
  for (const g of ghosts.values()) {
    if (!g.runner || !g.runner.hyd.floats) continue;
    out.push({
      key: g.preset.id, name: g.preset.name, role: "ghost", identity: g.preset.identity,
      design: { ...g.preset.design, n_strips: RAO_STRIPS },
    });
  }
  return out;
}

async function startRao(gen) {
  if (gen !== generation) return;
  if (!hyd.floats) {
    $("rao-status").textContent = t("rao.noEquilibrium");
    $("rao-progress").style.width = "0%";
    charts.rao.set([]);
    return;
  }
  const opts = { height: 0.06, depth: state.wave.depth, cycles: 14, settle: 8 };
  const periods = [];
  for (let i = 0; i < RAO_PERIODS; i++) periods.push(0.5 + (i * (4.0 - 0.5)) / (RAO_PERIODS - 1));

  const designs = raoDesigns();
  for (const d of designs) {
    d.cacheKey = raoKey(d.design, state.wave.depth);
    const hit = raoCache.get(d.cacheKey);
    d.cached = !!hit;
    d.rows = hit ? hit.slice() : new Array(periods.length).fill(null);
  }
  const pending = designs.filter((d) => !d.cached);
  const total = pending.length * periods.length;
  const label = (n) => (designs.length > 1
    ? t("rao.sweepingN", designs.length, n, total)
    : t("rao.sweeping", n, total));

  let done = 0;
  const onRow = (d, index, row) => {
    if (gen !== generation || d.rows[index]) return;
    d.rows[index] = row;
    done++;
    $("rao-status").textContent = label(done);
    $("rao-progress").style.width = `${(100 * done) / total}%`;
    drawRao(designs);
  };

  drawRao(designs);
  if (!total) { finishRao(designs); return; }   // every design already swept

  $("rao-progress").style.width = "0%";
  $("rao-status").textContent = label(0);

  const onMainThread = async () => {
    for (const d of pending) {
      await raoOnMainThread(gen, d.design, periods, opts, (i, row) => onRow(d, i, row), d.rows);
      if (gen !== generation) return;
    }
  };

  const threaded = await pool.ready();
  if (gen !== generation) return;

  if (threaded) {
    // Round-robin within each design, so partial results fill each curve evenly
    // rather than left to right; the live design's slices are queued first, so it
    // is the curve that completes first.
    const n = Math.max(1, Math.min(pool.size, periods.length));
    const jobs = [];
    for (const d of pending) {
      const slices = Array.from({ length: n }, () => []);
      periods.forEach((period, index) => slices[index % n].push({ index, period }));
      for (const slice of slices) {
        jobs.push(pool.submit({ kind: "rao", group: "rao", design: d.design, periods: slice, opts },
                              (m) => onRow(d, m.index, m.row)));
      }
    }
    try {
      await Promise.all(jobs);
    } catch (err) {
      if (err.cancelled || gen !== generation) return;
      await onMainThread();
    }
  } else {
    await onMainThread();
  }
  if (gen !== generation) return;
  for (const d of pending) if (d.rows.every(Boolean)) cacheRao(d.cacheKey, d.rows);
  finishRao(designs);
}

/** The same sweep, resumed a frame-budget at a time. */
function raoOnMainThread(gen, design, periods, opts, onRow, rows) {
  return new Promise((resolve) => {
    let i = 0;
    let it = null;
    const tick = () => {
      if (gen !== generation) { resolve(); return; }
      const started = performance.now();
      while (i < periods.length && performance.now() - started < FRAME_BUDGET_MS) {
        if (rows[i]) { i++; it = null; continue; }
        try {
          if (!it) it = raoPointChunked(design, periods[i], { ...opts, chunkSteps: FALLBACK_CHUNK });
          const s = it.next();
          if (s.done) { onRow(i, s.value); it = null; i++; }
        } catch {
          onRow(i, nanRow(periods[i]));
          it = null;
          i++;
        }
      }
      if (i < periods.length) { requestAnimationFrame(tick); return; }
      resolve();
    };
    requestAnimationFrame(tick);
  });
}

/** The verdict line stays about the live design; the ghosts are the context. */
function finishRao(designs) {
  let worst = null;
  for (const r of designs[0].rows) {
    if (r && Number.isFinite(r.tilt) && (!worst || r.tilt > worst.tilt)) worst = r;
  }
  $("rao-status").textContent = worst
    ? t("rao.worst", worst.tilt.toFixed(1), worst.period.toFixed(2))
    : t("rao.none");
  $("rao-progress").style.width = "0%";
  drawRao(designs);
}

function drawRao(designs) {
  const tp = peakPeriod();
  const series = [];
  for (const d of designs) {
    const rows = d.rows.filter(Boolean);
    if (!rows.length) continue;
    series.push({
      name: d.name, x: rows.map((r) => r.period), y: rows.map((r) => r.tilt),
      role: d.role, identity: d.identity,
    });
  }
  // The wave slope is a property of the sea, not of a hull, so one copy is drawn
  // and it is taken from whichever curve has been swept.
  const ref = designs[0].rows.filter(Boolean);
  if (ref.length) {
    series.push({
      name: t("series.waveSlope"), x: ref.map((r) => r.period), y: ref.map((r) => r.waveSlope),
      role: "reference",
    });
  }
  charts.rao.set(series, [
    { type: "band", from: 0.7 * tp, to: 1.4 * tp, tone: "teal" },
    ...(Number.isFinite(hyd.tHeave) && hyd.tHeave <= 4 ? [{ at: hyd.tHeave, tone: verdictTone("heave"), label: t("marker.tHeave") }] : []),
    ...(Number.isFinite(hyd.tPitch) && hyd.tPitch <= 4 ? [{ at: hyd.tPitch, tone: verdictTone("pitch"), label: t("marker.tPitch") }] : []),
  ]);
}

// -- self-test ----------------------------------------------------------------

async function doSelfTest() {
  const out = $("selftest-output");
  let doc = window.__SPAR_CASES__ || null;  // the bundled build carries them inline
  if (!doc) {
    out.textContent = t("st.loading");
    try {
      const res = await fetch("reference_cases.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      doc = await res.json();
    } catch (e) {
      out.innerHTML = t("st.loadFail", e.message);
      return;
    }
  }
  const r = runSelfTest(doc);
  const lines = [
    `<div class="st-head ${r.failed ? "is-bad" : "is-ok"}">${r.failed ? "\u2717" : "\u2713"} ` +
      `${r.failed ? t("st.failed", r.failed, r.total) : t("st.passed", r.total)}` +
      `</div>`,
    `<div class="st-sub">${t("st.sub", r.engineVersion, r.generated, r.worstError.toExponential(2))}</div>`,
  ];
  for (const g of r.groups) {
    const bad = g.checks.filter((c) => !c.ok);
    lines.push(
      `<div class="st-row"><span class="st-dot ${bad.length ? "is-bad" : "is-good"}"></span>` +
        `${g.name} <b>${g.checks.length - bad.length}/${g.checks.length}</b></div>`,
    );
    for (const c of bad.slice(0, 6)) {
      lines.push(`<div class="st-fail">${t("st.fail", c.label, fmtNum(c.got), fmtNum(c.want))}</div>`);
    }
    if (bad.length > 6) lines.push(`<div class="st-fail">${t("st.more", bad.length - 6)}</div>`);
  }
  out.innerHTML = lines.join("");
}

const fmtNum = (v) => (typeof v === "number" ? (Math.abs(v) < 1e-4 && v !== 0 ? v.toExponential(4) : v.toPrecision(8)) : String(v));

// -- pipe geometry ------------------------------------------------------------

const MIN_WALL_MM = 0.5;

/**
 * The wall is solid once the bore closes: `body.js` clamps the inner diameter
 * at 1e-4 m, which is a solid PVC rod and physically the right answer -- it just
 * ought to say so rather than keep reporting a wall thickness.
 */
const isSolid = (wallMm, odMm) => odMm - 2 * wallMm <= 0.1;

const maxWallMm = (odMm) => Math.max(MIN_WALL_MM, 0.5 * odMm);

/** Wall thickness in mm actually in force, nominal table included. */
const effectiveWallMm = (d) => pipeWall(d.pipe_d * 1e3, d.pipe_wall_mm) * 1e3;

/**
 * Outer diameter, wall and material density as three free dimensions.
 *
 * The nominal-wall toggle and the four standard-size buttons used to live here.
 * They pinned the wall to a pressure-pipe table, which is the wrong constraint for
 * a mast cut from whatever tube is to hand: what matters is the wall and the
 * material you actually have, so both are now plain numbers with no table behind
 * them. `pipeWall` still honours a null wall for the engine's own default, and
 * `reconcileDesign` resolves that to a number before any of this sees it.
 */
function buildPipeGeometry(group, d) {
  pipeCtl.d = C.slider({
    id: "c-piped", label: t("hull.pipeD"), min: 0.02, max: 0.075, step: 0.0005,
    value: d.pipe_d, def: DEF.design.pipe_d, unit: "mm", scale: 1000, dp: 1,
    onInput: (v) => {
      const patch = { pipe_d: v };
      if (state.design.pipe_wall_mm !== null && state.design.pipe_wall_mm !== undefined) {
        patch.pipe_wall_mm = Math.min(state.design.pipe_wall_mm, maxWallMm(v * 1000));
      }
      setDesign(patch);
      syncPipeRows();
      syncFoamRows();
    },
  });

  pipeCtl.wall = C.slider({
    id: "c-pipewall", label: t("hull.pipeWall"),
    min: MIN_WALL_MM, max: maxWallMm(d.pipe_d * 1000), step: 0.1,
    value: effectiveWallMm(d), def: effectiveWallMm(DEF.design), unit: "mm", dp: 1,
    format: (mm) => (isSolid(mm, state.design.pipe_d * 1000) ? [t("hull.pipeSolid"), ""] : [mm.toFixed(1), "mm"]),
    onInput: (v) => { setDesign({ pipe_wall_mm: v }); syncPipeRows(); },
  });

  // Density is the pipe's other material property, and the one that decides what
  // the tube weighs where it hurts. The range spans the plastics a mast is
  // plausibly cut from -- PP at the bottom, PVC-U at 1400, cast acrylic at the top.
  pipeCtl.rho = C.slider({
    id: "c-piperho", label: t("hull.pipeRho"), min: 850, max: 2000, step: 10,
    value: d.rho_pipe, def: DEF.design.rho_pipe, unit: "kg/m³", dp: 0, hint: t("hull.pipeRhoHint"),
    onInput: (v) => setDesign({ rho_pipe: v }),
  });
  track("rho_pipe", (x) => pipeCtl.rho.refresh(x.rho_pipe));

  group.append(pipeCtl.d.row, pipeCtl.wall.row, pipeCtl.rho.row);
  syncPipeRows();   // `syncControls` ends here too, so these need no `track`
}

/**
 * Push `state.design` back into every control that describes it.
 *
 * Loading a preset is the first thing that ever needed this: until now the
 * design only ever flowed outwards, and the one control that could be written to
 * from code was written to by hand, with a synthetic `input` event. Each control
 * registers the key it edits as it is built; the pipe rows, whose bounds move
 * with each other, stay the tail of the walk.
 */
function syncControls() {
  const d = state.design;
  for (const c of ctl) c.sync(d);
  syncPipeRows();
  syncFoamRows();
}

/** Register one design control under the `state.design` key it edits. */
function track(key, sync) { ctl.push({ key, sync }); }

/** Push the design's pipe geometry back into the controls that describe it. */
function syncPipeRows() {
  const d = state.design;
  const odMm = d.pipe_d * 1000;
  pipeCtl.d.refresh(d.pipe_d);
  pipeCtl.wall.setBounds(MIN_WALL_MM, maxWallMm(odMm));
  pipeCtl.wall.refresh(Math.min(Math.max(effectiveWallMm(d), MIN_WALL_MM), maxWallMm(odMm)));
}

/**
 * The one run of discs the foam sliders edit.
 *
 * `foam_stacks[0]` when the design has one; otherwise the shorthand, read as the
 * stack it stands for -- `foam_h` of `foam_d` discs butted against the pipe top --
 * so the first drag of any foam slider turns a shorthand design into the same
 * geometry spelled out, and nothing moves.
 */
function foamStack(d) {
  if (hasStacks(d)) return d.foam_stacks[0];
  const h = Math.min(snapFoamHeight(d.foam_h), d.pipe_len);
  return { at: Math.max(d.pipe_len - h, 0), d: d.foam_d, n: Math.round(h / FOAM_STEP) };
}

/**
 * Write one field of the single stack, keeping `foam_h`/`foam_d` matched to it the
 * way the named designs do, so a design stripped of its stacks keeps its foam.
 */
function setFoam(patch) {
  const d = state.design;
  const st = { ...foamStack(d), ...patch };
  st.n = Math.max(Math.round(st.n), 0);
  // The stack keeps its height when it is slid and its position when it is grown,
  // until it hits the pipe top: then it is the other number that gives.
  st.at = Math.min(Math.max(st.at, 0), Math.max(d.pipe_len - st.n * FOAM_STEP, 0));
  setDesign({ foam_stacks: st.n > 0 ? [st] : [], foam_h: st.n * FOAM_STEP, foam_d: st.d });
  syncFoamRows();
}

/**
 * Push the foam rows' bounds back where the pipe has moved them.
 *
 * Called from the pipe controls as well as from `syncControls`, because all of the
 * foam's limits are the pipe's dimensions: shortening the pipe shortens the stack
 * that is threaded onto it and the room it has to slide in, and fattening it eats
 * the disk from the inside. Guarded because `buildPipeGeometry` syncs once before
 * the foam group exists.
 */
function syncFoamRows() {
  if (!foamCtl.h) return;
  const d = state.design;
  const st = foamStack(d);
  const h = st.n * FOAM_STEP;
  foamCtl.h.setBounds(0, d.pipe_len);
  foamCtl.h.refresh(h);
  foamCtl.d.setBounds(d.pipe_d + MIN_FOAM_MARGIN, 0.2);
  foamCtl.d.refresh(st.d);
  foamCtl.at.setBounds(0, Math.max(d.pipe_len - h, 0));
  foamCtl.at.refresh(Math.min(st.at, Math.max(d.pipe_len - h, 0)));
  // Three sliders describe one run of discs. A design with several cannot be
  // edited through them without silently throwing the others away, so it holds them.
  const several = hasStacks(d) && d.foam_stacks.length > 1;
  foamCtl.h.setDisabled(several);
  foamCtl.d.setDisabled(several);
  foamCtl.at.setDisabled(several);
  if (foamCtl.note) {
    foamCtl.note.hidden = !several;
    if (several) foamCtl.note.textContent = t("foam.stacked", d.foam_stacks);
  }
}

// -- presets ------------------------------------------------------------------

function persist() {
  storageBlocked = !savePresets(presets);
}

/** A list from storage or a file may be over the limit; the tail loses its tick. */
/**
 * The first identity colour no other saved design holds -- or, with every colour
 * taken, none of the ticked ones. `except` is the preset asking, if any.
 */
function freeIdentity(except, onlyTicked = false) {
  const used = new Set(presets.filter((p) => p !== except && (!onlyTicked || p.on)).map((p) => p.identity));
  for (let i = 0; i < IDENTITIES; i++) if (!used.has(i)) return i;
  if (!onlyTicked) return freeIdentity(except, true);
  return presets.length % IDENTITIES;
}

/**
 * Two designs running side by side never share a colour: a ticked preset whose
 * colour another ticked preset already holds takes the first free one. Returns
 * whether anything changed, so the caller knows to save.
 */
function settleIdentities() {
  let changed = false;
  const held = new Set();
  for (const p of presets) {
    if (!p.on) continue;
    if (held.has(p.identity)) {
      for (let i = 0; i < IDENTITIES; i++) if (!held.has(i)) { p.identity = i; changed = true; break; }
    }
    held.add(p.identity);
  }
  return changed;
}

function clampGhosts() {
  let n = 0;
  for (const p of presets) if (p.on && ++n > MAX_GHOSTS) p.on = false;
  if (settleIdentities()) persist();
}

function loadPreset(preset) {
  // The explicit-stack default is spelled out because a row saved before this field
  // existed simply has no key for it, and `Object.assign` would then leave the
  // stacks of whatever design was loaded before standing in the new one.
  Object.assign(state.design, { foam_stacks: [], pipe_seal_above_foam: false, rod_mass: null },
    JSON.parse(JSON.stringify(preset.design)));
  reconcileDesign(state.design);
  syncControls();
  rebuild({ keepTime: true });
}

function exportPresets() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([exportJson(presets)], { type: "application/json" }));
  a.download = "spar-buoy-presets.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Merge by id, so an export re-imported over its own list round-trips exactly. */
function mergePresets(incoming) {
  for (const p of incoming) {
    const i = presets.findIndex((q) => q.id === p.id);
    if (i >= 0) presets[i] = p; else presets.push(p);
  }
  clampGhosts();
  persist();
  refreshGhosts();
  renderPresets();
}

const presetHandlers = {
  onToggle: (preset, on) => {
    preset.on = on && presets.filter((p) => p.on && p !== preset).length < MAX_GHOSTS;
    settleIdentities();
    persist();
    refreshGhosts();
    refreshPresetLocks();   // not a re-render: the control just clicked stays put
  },
  onRename: (preset, value) => {
    preset.name = String(value).trim().slice(0, 40) || preset.name;
    persist();
    updateMotion();   // the legend and the compare table both carry the name
  },
  onLoad: (preset) => loadPreset(preset),
  onDelete: (preset) => {
    presets = presets.filter((p) => p.id !== preset.id);
    persist();
    refreshGhosts();
    renderPresets();
  },
};

/**
 * The ghost budget, pushed into the checkboxes and the hint.
 *
 * Kept apart from `renderPresets` because ticking one preset must not replace the
 * row the pointer is on: that loses focus, and the control would vanish out from
 * under a keyboard user mid-interaction.
 */
function refreshPresetLocks() {
  const { hint, ticks } = presetUi;
  const on = presets.filter((p) => p.on).length;
  const full = on >= MAX_GHOSTS;
  for (const { preset, tick, setMark } of ticks) {
    tick.checked = !!preset.on;
    tick.disabled = full && !preset.on;
    setMark(preset.identity);
  }
  hint.textContent = storageBlocked
    ? t("presets.blocked")
    : !presets.length
      ? t("presets.empty")
      : full
        ? t("presets.full", MAX_GHOSTS)
        : t("presets.count", on, MAX_GHOSTS);
}

function renderPresets() {
  const { list } = presetUi;
  list.textContent = "";
  presetUi.ticks = [];
  for (const preset of presets) {
    const { row, tick, setMark } = presetRow(preset, presetHandlers);
    list.append(row);
    presetUi.ticks.push({ preset, tick, setMark });
  }
  refreshPresetLocks();
}

function buildPresetPanel() {
  const group = C.framed(t("presets.title"), t("presets.hint"));

  const name = C.el("input", "preset-new");
  name.type = "text";
  name.id = "c-presetname";
  name.placeholder = t("presets.placeholder");
  name.maxLength = 40;
  name.setAttribute("aria-label", t("presets.nameAria"));

  const bar = C.el("div", "preset-bar");
  bar.append(name, C.button({
    id: "c-presetsave", label: t("presets.save"), variant: "small",
    onClick: () => {
      presets.push(newPreset(name.value, state.design, presets.length, freeIdentity(null)));
      name.value = "";
      persist();
      renderPresets();
    },
  }));

  const list = C.el("div", "preset-list");
  list.id = "preset-list";
  const hint = C.el("p", "note");
  hint.id = "preset-hint";

  // A file input rather than a paste box: the export is a download, so the import
  // should be the file that download produced.
  const file = C.el("input");
  file.type = "file";
  file.id = "c-presetfile";
  file.accept = "application/json,.json";
  file.hidden = true;
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (!f) return;
    try {
      mergePresets(importJson(await f.text()));
    } catch (err) {
      presetUi.hint.textContent = t("presets.importFail", (err && err.message) || err);
    }
  });

  const io = C.el("div", "ctrl-buttons");
  const exportBtn = C.button({ id: "c-presetexport", label: t("presets.export"), variant: "small", onClick: exportPresets });
  exportBtn.title = t("presets.exportTitle");
  const importBtn = C.button({ id: "c-presetimport", label: t("presets.import"), variant: "small", onClick: () => file.click() });
  importBtn.title = t("presets.importTitle");
  io.append(exportBtn, importBtn);

  group.append(bar, list, hint, io, file);
  presetUi = { group, list, hint, name, ticks: [] };
  renderPresets();
  return group;
}

// -- build the panels ---------------------------------------------------------

function buildControls() {
  const col = $("controls");
  const d = state.design;

  // -- hull
  const g1 = C.group(t("hull.title"), t("hull.hint"));
  const ballast = C.slider({ id: "c-ballast", label: t("hull.ballast"), min: 0.1, max: 6, step: 0.01, value: d.m_ballast, def: DEF.design.m_ballast,
    unit: "g", scale: 1000, dp: 0,
    hint: t("hull.ballastHint"),
    onInput: (v) => setDesign({ m_ballast: v }) });
  track("m_ballast", (x) => ballast.refresh(x.m_ballast));
  const pipeLen = C.slider({ id: "c-pipelen", label: t("hull.pipeLen"), min: 0.1, max: 2.0, step: 0.01, value: d.pipe_len, def: DEF.design.pipe_len,
    unit: "cm", scale: 100, dp: 0,
    onInput: (v) => { setDesign({ pipe_len: v }); syncFoamRows(); } });
  track("pipe_len", (x) => pipeLen.refresh(x.pipe_len));
  g1.append(
    ballast.row,
    C.button({ id: "c-trim", label: t("hull.trim"), onClick: () => {
      const m = trimBallast(state.design, "pipe", state.trimFraction);
      if (m === null) { flash($("c-trim"), t("hull.trimFail")); return; }
      setDesign({ m_ballast: m });
      ballast.refresh(m);
    } }),
    C.slider({ id: "c-trimfrac", label: t("hull.trimFrac"), min: 0.05, max: 0.95, step: 0.01,
      value: state.trimFraction, def: DEF.trim, unit: "%", scale: 100, dp: 0,
      hint: t("hull.trimFracHint"),
      onInput: (v) => { state.trimFraction = v; } }).row,
    pipeLen.row,
  );
  buildPipeGeometry(g1, d);
  // Three builds, not two booleans: an open tube, a capped one, and the lake build --
  // open up to the top of the foam and plugged above it. The two engine fields are
  // written together so a design never carries a combination this select cannot show.
  const bore = (x) => (x.pipe_seal_above_foam ? "aboveFoam" : x.pipe_flooded ? "open" : "sealed");
  const flooded = C.select({ id: "c-flooded", label: t("hull.bore"), value: bore(d),
    options: [["open", t("hull.bore.open")], ["sealed", t("hull.bore.sealed")],
              ["aboveFoam", t("hull.bore.aboveFoam")]],
    hint: t("hull.boreHint"),
    onChange: (v) => setDesign({ pipe_flooded: v === "open", pipe_seal_above_foam: v === "aboveFoam" }) });
  track("pipe_flooded", (x) => { flooded.input.value = bore(x); });
  g1.append(flooded.row);

  // -- foam
  const g2 = C.group(t("foam.title"), t("foam.hint"));
  // Stepping in whole slabs, and capped at the pipe it is threaded onto: every
  // position of this slider is a disk that can actually be cut and fitted.
  // All three edit `foam_stacks[0]`; `syncFoamRows`, which `syncControls` ends on,
  // pushes them back, so none of them needs a `track`.
  const st0 = foamStack(d);
  foamCtl.h = C.slider({ id: "c-foamh", label: t("foam.h"), min: 0, max: d.pipe_len, step: FOAM_STEP,
    value: st0.n * FOAM_STEP, def: DEF.foam.n * FOAM_STEP, unit: "cm", scale: 100, dp: 0, hint: t("foam.hHint"),
    onInput: (v) => setFoam({ n: Math.round(v / FOAM_STEP) }) });
  foamCtl.d = C.slider({ id: "c-foamd", label: t("foam.d"), min: d.pipe_d + MIN_FOAM_MARGIN, max: 0.2,
    step: 0.001, value: st0.d, def: DEF.foam.d, unit: "mm", scale: 1000, dp: 0,
    onInput: (v) => setFoam({ d: v }) });
  foamCtl.at = C.slider({ id: "c-foamat", label: t("foam.at"), min: 0,
    max: Math.max(d.pipe_len - st0.n * FOAM_STEP, 0), step: 0.005, value: st0.at, def: DEF.foam.at,
    unit: "cm", scale: 100, dp: 1, hint: t("foam.atHint"),
    onInput: (v) => setFoam({ at: v }) });
  const foamH = foamCtl.h, foamD = foamCtl.d, foamAt = foamCtl.at;
  const foamRho = C.select({ id: "c-foamrho", label: t("foam.type"), value: String(d.rho_foam),
    options: [[String(MATERIALS.foam_eps), t("foam.eps")],
              [String(MATERIALS.foam_xps), t("foam.xps")],
              [String(MATERIALS.foam_pu), t("foam.pu")]],
    onChange: (v) => setDesign({ rho_foam: Number(v) }) });
  track("rho_foam", (x) => { foamRho.input.value = String(x.rho_foam); });
  const absorb = C.slider({ id: "c-absorb", label: t("foam.absorb"), min: 0, max: 0.3, step: 0.005, value: d.foam_absorption, def: DEF.design.foam_absorption,
    unit: "%", scale: 100, dp: 1, onInput: (v) => setDesign({ foam_absorption: v }) });
  track("foam_absorption", (x) => absorb.refresh(x.foam_absorption));
  foamCtl.note = C.el("p", "note ctrl-note", "");
  foamCtl.note.id = "foam-stacked";
  foamCtl.note.hidden = true;
  g2.append(foamH.row, foamD.row, foamAt.row, foamCtl.note, foamRho.row, absorb.row);

  // -- mast
  const g3 = C.group(t("mast.title"), t("mast.hint"));
  const rodLen = C.slider({ id: "c-rodlen", label: t("mast.rodLen"), min: 0.05, max: 1.5, step: 0.01, value: d.rod_len, def: DEF.design.rod_len,
    unit: "cm", scale: 100, dp: 0, onInput: (v) => setDesign({ rod_len: v }) });
  track("rod_len", (x) => rodLen.refresh(x.rod_len));
  const rodD = C.slider({ id: "c-rodd", label: t("mast.rodD"), min: 0.008, max: 0.05, step: 0.001, value: d.rod_d, def: DEF.design.rod_d,
    unit: "mm", scale: 1000, dp: 0, onInput: (v) => setDesign({ rod_d: v }) });
  track("rod_d", (x) => rodD.refresh(x.rod_d));
  // A stick weighed as a whole (`rod_mass`) is its own entry: it weighs the same at
  // any length, which no per-metre material can say. Picking it pins the rod at
  // what it weighs now; picking a material hands the mass back to the material.
  const rodKind = (x) => (x.rod_mass !== null && x.rod_mass !== undefined ? "fixed" : x.rod_material);
  const rodMat = C.select({ id: "c-rodmat", label: t("mast.rodMat"), value: rodKind(d),
    options: [["fixed", t("rod.fixed")],
              ...Object.entries(ROD_PRESETS).map(([k, v]) => [k, `${t(`rod.${k}`)} (${(v.kgPerM * 1000).toFixed(0)} g/m)`])],
    hint: t("mast.rodMatHint"),
    onChange: (v) => setDesign(v === "fixed"
      ? { rod_mass: rodMassPerM(state.design) * state.design.rod_len }
      : { rod_material: v, rod_lin_density: null, rod_mass: null }) });
  track("rod_material", (x) => { rodMat.input.value = rodKind(x); });
  const camMass = C.slider({ id: "c-cammass", label: t("mast.camMass"), min: 0.05, max: 0.6, step: 0.005, value: d.camera.mass, def: DEF.design.camera.mass,
    unit: "g", scale: 1000, dp: 0,
    onInput: (v) => setDesign({ camera: { ...state.design.camera, mass: v } }) });
  track("camera.mass", (x) => camMass.refresh(x.camera.mass));
  const ballastMat = C.select({ id: "c-ballastmat", label: t("mast.ballastMat"), value: String(d.rho_ballast),
    options: [[String(MATERIALS.steel), t("mat.steel")],
              [String(MATERIALS.lead), t("mat.lead")],
              [String(MATERIALS.stainless), t("mat.stainless")]],
    onChange: (v) => setDesign({ rho_ballast: Number(v) }) });
  track("rho_ballast", (x) => { ballastMat.input.value = String(x.rho_ballast); });
  g3.append(rodLen.row, rodD.row, rodMat.row, camMass.row, ballastMat.row);

  // -- sea
  const g4 = C.framed(t("sea.title"), t("sea.hint"));
  const modeRow = C.select({ id: "c-wavemode", label: t("sea.mode"), value: state.wave.mode,
    options: [["preset", t("sea.mode.preset")], ["custom", t("sea.mode.custom")],
              ["wind", t("sea.mode.wind")], ["regular", t("sea.mode.regular")]],
    onChange: (v) => { setWave({ mode: v }); syncWaveRows(); } }).row;
  const presetRow = C.select({ id: "c-preset", label: t("sea.condition"), value: state.wave.preset,
    options: Object.entries(PRESETS).map(([k, v]) =>
      [k, t("sea.condLine", t(`sea.cond.${k}`), (v.hs * 100).toFixed(0), v.tp)]),
    onChange: (v) => setWave({ preset: v }) }).row;
  const hsRow = C.slider({ id: "c-hs", label: t("sea.hs"), min: 0.01, max: 0.6, step: 0.005,
    value: state.wave.hs, def: DEF.wave.hs, unit: "cm", scale: 100, dp: 1, onInput: (v) => setWave({ hs: v }) }).row;
  const tpRow = C.slider({ id: "c-tp", label: t("sea.tp"), min: 0.5, max: 3.5, step: 0.05,
    value: state.wave.tp, def: DEF.wave.tp, unit: "s", dp: 2, onInput: (v) => setWave({ tp: v }) }).row;
  const rhRow = C.slider({ id: "c-regh", label: t("sea.regH"), min: 0.01, max: 0.6, step: 0.005,
    value: state.wave.regularH, def: DEF.wave.regularH, unit: "cm", scale: 100, dp: 1, onInput: (v) => setWave({ regularH: v }) }).row;
  const rtRow = C.slider({ id: "c-regt", label: t("sea.regT"), min: 0.4, max: 4.0, step: 0.02,
    value: state.wave.regularT, def: DEF.wave.regularT, unit: "s", dp: 2, onInput: (v) => setWave({ regularT: v }) }).row;
  const compRow = C.slider({ id: "c-comp", label: t("sea.components"), min: 8, max: 48, step: 1,
    value: state.wave.components, def: DEF.wave.components, unit: "", dp: 0, onInput: (v) => setWave({ components: v }) }).row;
  const fetchRow = C.slider({ id: "c-fetch", label: t("sea.fetch"), min: 50, max: 8000, step: 50,
    value: state.wave.fetch, def: DEF.wave.fetch, unit: "m", dp: 0, onInput: (v) => setWave({ fetch: v }) }).row;
  g4.append(modeRow, presetRow, hsRow, tpRow, rhRow, rtRow, fetchRow,
    C.slider({ id: "c-depth", label: t("sea.depth"), min: 0.6, max: 30, step: 0.1, value: state.wave.depth, def: DEF.wave.depth,
      unit: "m", dp: 1, onInput: (v) => setWave({ depth: v }) }).row,
    C.slider({ id: "c-wind", label: t("sea.wind"), min: 0, max: 20, step: 0.1, value: state.wave.windSpeed, def: DEF.wave.windSpeed,
      unit: "m/s", dp: 1, hint: t("sea.windHint"), onInput: (v) => setWave({ windSpeed: v }) }).row,
    C.slider({ id: "c-gust", label: t("sea.gust"), min: 0, max: 0.6, step: 0.01, value: state.wave.gust, def: DEF.wave.gust,
      unit: "%", scale: 100, dp: 0, onInput: (v) => setWave({ gust: v }) }).row,
    compRow,
  );

  // Grouped by what they act on: the saved designs, the hull being drawn, the sea.
  const design = C.framed(t("frame.design"));
  design.append(g1, g2, g3);
  col.append(buildPresetPanel(), design, g4);

  function syncWaveRows() {
    const m = state.wave.mode;
    presetRow.hidden = m !== "preset";
    hsRow.hidden = m !== "custom";
    tpRow.hidden = m !== "custom";
    rhRow.hidden = m !== "regular";
    rtRow.hidden = m !== "regular";
    fetchRow.hidden = m !== "wind";
    compRow.hidden = m === "regular";
  }
  syncWaveRows();
}

function flash(node, text) {
  const old = node.textContent;
  node.textContent = text;
  node.disabled = true;
  setTimeout(() => { node.textContent = old; node.disabled = false; }, 1400);
}

function buildReadouts() {
  const col = $("readouts");

  const s1 = C.group(t("read.still"));
  const defs1 = [
    ["draft", "cm"], ["mass", "g"], ["volume", "cm³"],
    ["ballastd", "mm"],
    ["awp", "cm²"], ["gm", "cm"], ["freeboard", "cm"],
    ["theave", "s"], ["tpitch", "s"], ["heel", "°"],
  ];
  for (const [k, unit] of defs1) { reads[k] = C.readout(t(`read.${k}`), unit); s1.append(reads[k].row); }

  const s2 = C.group(t("read.motion"), t("read.motionHint"));
  const defs2 = [
    ["tilt", "°"], ["tiltPeak", "°"],
    ["rate", "°/s"], ["ratePeak", "°/s"],
    ["sway", "cm"], ["swayPeak", "cm"],
    ["heave", "cm"], ["drift", "cm/s"],
    ["clearance", "cm"],
    ["fdom", "Hz"], ["tdom", "s"],
  ];
  for (const [k, unit] of defs2) { reads[k] = C.readout(t(`read.${k}`), unit); s2.append(reads[k].row); }

  col.append(s1, s2);
}

function buildChips() {
  const strip = $("verdict");
  chips.heave = C.gauge(t("chip.heave"));
  chips.pitch = C.gauge(t("chip.pitch"));
  chips.stability = C.gauge(t("chip.stability"));
  chips.waterline = C.gauge(t("chip.waterline"));
  strip.append(chips.heave.node, chips.pitch.node, chips.stability.node, chips.waterline.node);
}

function buildCharts() {
  charts.tilt = new LineChart($("chart-tilt"), {
    symmetric: true, minSpan: 0.4, tipDp: 2, xUnit: " s",
  });
  charts.sway = new LineChart($("chart-sway"), {
    symmetric: true, minSpan: 1.0, tipDp: 2, xUnit: " s",
  });
  charts.psd = new LineChart($("chart-psd"), {
    logY: true, xMin: 0, xMax: 2.5,
    formatY: expFmt, tipDp: 4, xUnit: " Hz",
  });
  charts.rao = new LineChart($("chart-rao"), {
    xMin: 0.5, xMax: 4,
    tipDp: 2, xUnit: " s", yMin: 0, minSpan: 1.0,
    scaleTo: (s) => s.name !== t("series.waveSlope"),
  });
  relabelCharts();
}

/**
 * Axis labels, which are the only part of a chart that is language-dependent.
 *
 * They are pushed into the existing charts rather than rebuilt with them: a
 * `LineChart` registers pointer handlers on its canvas, so a second instance over
 * the same canvas would leave the first one alive and redrawing stale series
 * under the new one.
 */
function relabelCharts() {
  charts.tilt.opts.yLabel = t("axis.deg");
  charts.tilt.opts.xLabel = t("axis.s");
  charts.sway.opts.yLabel = t("axis.cm");
  charts.sway.opts.xLabel = t("axis.s");
  charts.psd.opts.yLabel = t("axis.psd");
  charts.psd.opts.xLabel = t("axis.hz");
  charts.rao.opts.yLabel = t("axis.raoY");
  charts.rao.opts.xLabel = t("axis.raoX");
  for (const c of Object.values(charts)) c.draw();
}

// -- boot ---------------------------------------------------------------------

/**
 * Rebuild every piece of UI that was built from the dictionary.
 *
 * `state` is untouched, so the design, the sea and the preset list survive the
 * switch; the charts are relabelled rather than rebuilt, for the reason given on
 * `relabelCharts`. The final `rebuild` is what puts the numbers back into the
 * freshly created readouts.
 */
function applyLanguage() {
  applyStatic();
  $("btn-play").textContent = t(state.running ? "btn.pause" : "btn.run");
  buildPrefs();
  buildSpeed();
  ctl.length = 0;
  reads = {};
  chips = {};
  $("controls").textContent = "";
  $("readouts").textContent = "";
  $("verdict").textContent = "";
  compareUi = null;
  presetUi = null;
  buildChips();
  buildControls();
  buildReadouts();
  buildCompare();
  relabelCharts();
  rebuild({ keepTime: true });
}

// -- theme ------------------------------------------------------------------------

const THEME_KEY = "spar-buoy.theme";

/** `light`, `dark` or `auto`; auto is no attribute at all, so the system decides. */
function currentTheme() {
  const v = document.documentElement.dataset.theme;
  return v === "light" || v === "dark" ? v : "auto";
}

function setTheme(v) {
  const root = document.documentElement;
  if (v === "light" || v === "dark") root.dataset.theme = v; else delete root.dataset.theme;
  try {
    if (v === "light" || v === "dark") localStorage.setItem(THEME_KEY, v); else localStorage.removeItem(THEME_KEY);
  } catch { /* session-only */ }
  redrawForTheme();
}

/**
 * A drawing never keeps one theme's colours on the other theme's sheet: every
 * canvas re-reads the tokens and draws again. The scene does so on its next frame.
 */
let themeSeg = null;
function redrawForTheme() {
  invalidateTheme();
  if (themeSeg) themeSeg.set(currentTheme());
  for (const c of Object.values(charts)) c.draw();
  if (runner) drawStackKey($("stack-key"), runner.body, hyd);
}

/** Language and theme, each a segmented line of words. */
function buildPrefs() {
  const box = $("prefs");
  box.textContent = "";
  const langSeg = C.segmented({
    id: "c-lang", label: t("lang.label"), value: lang(), options: LANGS,
    onChange: (v) => { if (setLang(v)) applyLanguage(); },
  });
  themeSeg = C.segmented({
    id: "c-theme", label: t("theme.label"), value: currentTheme(),
    options: [["light", t("theme.light")], ["dark", t("theme.dark")], ["auto", t("theme.auto")]],
    onChange: setTheme,
  });
  box.append(langSeg.node, themeSeg.node);
}

/** Playback speed, as a ruler like every other number on the page. */
function buildSpeed() {
  const slot = $("speed-slot");
  slot.textContent = "";
  const sp = C.slider({
    id: "c-speed", label: t("transport.speed"), min: 0.1, max: 3, step: 0.05,
    value: state.speed, def: 1, unit: "×", dp: 2,
    onInput: (v) => { state.speed = v; },
  });
  slot.append(sp.row);
}

/** Each legend entry gets a sample of the actual mark it names. */
function buildLegendMarks() {
  for (const n of document.querySelectorAll("#scene-legend [data-mark]")) {
    const kind = n.dataset.mark;
    if (n.querySelector(".mark")) continue;
    n.prepend(kind === "ghost" ? C.markSample("box", 0, ghostDash(0)) : C.markSample(kind));
  }
}

/**
 * Put the named designs in the saved list, once per browser.
 *
 * The list is the visitor's own, so this only runs when there is nothing stored
 * under the current key -- a first visit, or the first visit after the key was
 * bumped. Rows are matched by name, so anything `loadPresets` carried over under a
 * legacy key is not duplicated.
 */
function seedDesignPresets() {
  if (hasStoredPresets()) return;
  const known = new Set(presets.map((p) => p.name));
  for (const name of DESIGN_PRESET_NAMES) {
    if (known.has(name)) continue;
    presets.push(newPreset(name, reconcileDesign(designPresetCopy(name)), presets.length));
  }
  persist();
}

function boot() {
  applyStatic();
  reconcileDesign(state.design);   // the shipped design predates the drilled foam
  DEF = {
    design: JSON.parse(JSON.stringify(state.design)),
    foam: { ...foamStack(state.design) },
    wave: { ...state.wave },
    trim: state.trimFraction,
  };
  buildPrefs();
  buildSpeed();
  buildLegendMarks();
  scene = new Scene($("scene"));
  motion = new MotionWindow(30, SAMPLE_DT);
  presets = loadPresets();
  seedDesignPresets();
  clampGhosts();
  buildChips();
  buildControls();
  buildReadouts();
  buildCompare();
  buildCharts();
  syncGhosts();   // the ticked presets become ghosts; `rebuild` gives them runners
  refreshPresetLocks();   // and their rows show the dash each one is drawn with

  $("btn-play").addEventListener("click", () => {
    state.running = !state.running;
    $("btn-play").textContent = t(state.running ? "btn.pause" : "btn.run");
    $("btn-play").dataset.state = state.running ? "on" : "off";
    updateStatus();
  });
  $("btn-reset").addEventListener("click", () => rebuild({ keepTime: false }));
  $("btn-selftest").addEventListener("click", () => {
    const p = $("selftest");
    p.hidden = !p.hidden;
    if (!p.hidden) doSelfTest();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redrawForTheme);
  // `data-theme` set from outside the toggle -- a console, a test -- redraws too.
  new MutationObserver(redrawForTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  // Canvas text is set in Plex; once the faces arrive, draw again with them.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redrawForTheme);
  new ResizeObserver(() => { for (const c of Object.values(charts)) c.draw(); })
    .observe($("charts"));

  rebuild({ keepTime: false });
  requestAnimationFrame((t) => { lastFrame = t; frame(t); });
}

/**
 * A handle on the live objects, for driving the page from a console or a headless
 * browser. Nothing in the page reads it; it exists so that the claims this feature
 * rests on -- that a ghost is in lockstep with the live runner, that four of them
 * still fit a frame -- can be measured rather than asserted.
 */
globalThis.__SPAR__ = {
  state, ghosts, charts, chips, reads, pool,
  get runner() { return runner; },
  get hyd() { return hyd; },
  get wave() { return wave; },
  get motion() { return motion; },
  get presets() { return presets; },
  get compare() { return compareUi; },
  rebuild, loadPreset, syncControls, renderPresets, persist,
};

boot();
