/**
 * Form controls for the design panel. Every control gets a stable id, because
 * the platform carries form values, focus and scroll across a republish.
 *
 * They are drawn from the same few parts: a hairline, an ink stroke, a mono
 * value, and rose for whatever differs from where it started.
 */

import { t } from "../i18n.js";

/** The one DOM helper; `presets.js` composes its rows with it too. */
export const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const SVG_NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/**
 * A group inside a frame: a heading and, when there is something to say, a note.
 * A group that is a frame of its own is built with `framed` instead.
 */
export function group(title, hint) {
  const wrap = el("section", "group");
  wrap.append(el("h3", "group-title", title));
  if (hint) wrap.append(el("p", "note group-note", hint));
  return wrap;
}

/**
 * A top-level region: a hairline rectangle with its name sitting on the top
 * border. `hint` becomes the frame's note, for a frame that is a single group.
 */
export function framed(label, hint) {
  const wrap = el("section", "frame");
  wrap.append(el("h2", "frame-label", label));
  if (hint) wrap.append(el("p", "note group-note", hint));
  return wrap;
}

// -- the ruler ----------------------------------------------------------------

/** Half the thumb's width: the distance the thumb's tip is kept from each end. */
const THUMB_HALF = 7;

function niceStep(span, target) {
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  return (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
}

/** `left` for a point at fraction `f` of the track, matching the native thumb travel. */
const along = (f) => `calc(${THUMB_HALF}px + ${(f * 100).toFixed(3)}% - ${(f * 2 * THUMB_HALF).toFixed(3)}px)`;

/**
 * The tick marks under a slider's track, in display units: majors at round
 * values, minors between them, and a mono label under the outer majors.
 */
function drawRuler(ruler, lo, hi, def) {
  ruler.querySelector(".ruler-ticks")?.remove();
  ruler.querySelector(".ruler-labels")?.remove();
  ruler.querySelector(".ruler-default")?.remove();
  if (!(hi > lo)) return;
  const span = hi - lo;
  const major = niceStep(span, 4);
  let minor = major / 5;
  if (span / minor > 40) minor = major / 2;
  if (span / minor > 40) minor = major;

  const svg = svgEl("svg", { class: "ruler-ticks", viewBox: "0 0 1000 9", preserveAspectRatio: "none", "aria-hidden": "true" });
  const labels = el("div", "ruler-labels");
  labels.setAttribute("aria-hidden", "true");
  const majors = [];
  const eps = minor * 1e-6;
  for (let v = Math.ceil((lo - eps) / minor) * minor; v <= hi + eps; v += minor) {
    const f = (v - lo) / span;
    const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
    const x = (f * 1000).toFixed(2);
    svg.append(svgEl("line", { x1: x, x2: x, y1: 0, y2: isMajor ? 9 : 5, class: isMajor ? "major" : "minor" }));
    if (isMajor) majors.push([v, f]);
  }
  // The outer two majors carry a value, and the middle one when there is room.
  const labelled = majors.length <= 2 ? majors
    : majors.length <= 4 ? [majors[0], majors[majors.length - 1]]
      : [majors[0], majors[Math.floor(majors.length / 2)], majors[majors.length - 1]];
  const dp = Math.max(0, Math.min(3, Math.ceil(-Math.log10(major) + 1e-9)));
  for (const [v, f] of labelled) {
    const s = el("span", null, Number(v.toFixed(dp)).toString());
    s.style.left = along(f);
    if (f < 0.08) s.classList.add("at-start");
    else if (f > 0.92) s.classList.add("at-end");
    labels.append(s);
  }
  ruler.append(svg, labels);

  if (Number.isFinite(def) && def >= lo - eps && def <= hi + eps) {
    const mark = el("span", "ruler-default");
    mark.setAttribute("aria-hidden", "true");
    mark.style.left = along((def - lo) / span);
    ruler.append(mark);
  }
}

/**
 * A labelled slider drawn as a ruler.
 * @param {object} o - { id, label, min, max, step, value, def, unit, scale, dp, onInput, hint, format }
 *
 * `format(value)` overrides the readout, for the cases where a number is not the
 * most useful thing to say -- a pipe wall at half the outer diameter is better
 * read as "solid" than as "18.8 mm". It returns the text, or `[text, unit]`.
 *
 * `def` is the value the page opened with. The ruler marks it with a rose tick
 * above the track, the readout turns rose once the slider has left it, and
 * clicking the readout (or double-clicking the track) puts it back.
 *
 * Returns `refresh(value)` and `setBounds(min, max)`; a bound that moves with
 * another control (the wall can never exceed half the diameter) needs the range
 * itself to change, not just a clamp on the way out.
 */
export function slider(o) {
  const row = el("div", "ctrl ctrl-slider");
  const head = el("div", "ctrl-head");
  const lab = el("label", "ctrl-name", o.label);
  lab.htmlFor = o.id;
  const val = el("button", "ctrl-value");
  val.type = "button";
  const num = el("span", "num");
  const unitEl = el("span", "unit");
  val.append(num, unitEl);
  head.append(lab, val);

  const ruler = el("div", "ruler");
  const input = el("input");
  input.type = "range";
  input.id = o.id;
  input.min = o.min;
  input.max = o.max;
  input.step = o.step;
  input.value = o.value;
  ruler.append(input);

  const scale = o.scale ?? 1;
  const dp = o.dp ?? 0;
  const def = Number.isFinite(o.def) ? o.def : null;
  const tol = Math.max(Number(o.step) || 0, 1e-12) * 0.5 + 1e-12;
  const atDefault = (v) => def === null || Math.abs(v - def) <= tol;

  const show = (override) => {
    const v = override !== undefined ? override : Number(input.value);
    let text, unit = o.unit || "";
    const f = o.format ? o.format(v) : null;
    if (Array.isArray(f)) [text, unit] = f;
    else if (typeof f === "string") { text = f; unit = ""; }
    else text = (v * scale).toFixed(dp);
    num.textContent = text;
    unitEl.textContent = unit;
    unitEl.hidden = !unit;
    const changed = !atDefault(Number(input.value));
    val.classList.toggle("is-changed", changed);
    val.tabIndex = changed ? 0 : -1;
    val.title = changed ? t("ctrl.reset") : "";
    val.setAttribute("aria-label", `${o.label}: ${text} ${unit}`.trim() + (changed ? `. ${t("ctrl.reset")}` : ""));
  };
  const reset = () => {
    if (def === null || input.disabled || atDefault(Number(input.value))) return;
    const lo = Number(input.min), hi = Number(input.max);
    input.value = Math.min(hi, Math.max(lo, def));
    show();
    o.onInput(Number(input.value));
  };
  const reticks = () => drawRuler(ruler, Number(input.min) * scale, Number(input.max) * scale, def === null ? NaN : def * scale);

  reticks();
  show();
  input.addEventListener("input", () => { show(); o.onInput(Number(input.value)); });
  input.addEventListener("dblclick", reset);
  val.addEventListener("click", reset);
  row.append(head, ruler);
  if (o.hint) row.append(el("p", "note ctrl-note", o.hint));
  return {
    row, input,
    refresh: (v, displayAs) => { if (v !== null && v !== undefined) input.value = v; show(displayAs); },
    setBounds: (min, max) => {
      const moved = Number(input.min) !== Number(min) || Number(input.max) !== Number(max);
      input.min = min;
      input.max = max;
      const v = Number(input.value);
      if (v < min || v > max) input.value = Math.min(max, Math.max(min, v));
      if (moved) reticks();
      show();
    },
    setDisabled: (on) => { input.disabled = !!on; row.classList.toggle("is-disabled", !!on); },
  };
}

export function select(o) {
  const row = el("div", "ctrl ctrl-select-row");
  const lab = el("label", "ctrl-name", o.label);
  lab.htmlFor = o.id;
  const box = el("span", "select");
  const sel = el("select", "ctrl-select");
  sel.id = o.id;
  for (const [value, text] of o.options) {
    const opt = el("option", null, text);
    opt.value = value;
    sel.append(opt);
  }
  sel.value = o.value;
  sel.addEventListener("change", () => o.onChange(sel.value));
  const caret = svgEl("svg", { class: "select-caret", viewBox: "0 0 24 24", "aria-hidden": "true" });
  const turn = svgEl("g");
  turn.append(svgEl("path", { d: "M18.5 9 L12 15.5 L5.5 9" }));
  caret.append(turn);
  box.append(sel, caret);
  row.append(lab, box);
  if (o.hint) row.append(el("p", "note ctrl-note", o.hint));
  return { row, input: sel };
}

export function toggle(o) {
  const row = el("div", "ctrl ctrl-inline");
  const input = el("input", "check");
  input.type = "checkbox";
  input.id = o.id;
  input.checked = !!o.value;
  input.addEventListener("change", () => o.onChange(input.checked));
  const lab = el("label", "ctrl-name", o.label);
  lab.htmlFor = o.id;
  row.append(input, lab);
  if (o.hint) row.append(el("p", "note ctrl-note", o.hint));
  return { row, input };
}

/**
 * A set of two to four exclusive words, the selected one underlined in ink:
 * `italiano · english`, `light · dark · auto`.
 */
export function segmented(o) {
  const wrap = el("span", "seg");
  wrap.id = o.id;
  wrap.setAttribute("role", "group");
  if (o.label) wrap.setAttribute("aria-label", o.label);
  const buttons = [];
  o.options.forEach(([value, text], i) => {
    if (i) {
      const dot = el("span", "seg-sep", "·");
      dot.setAttribute("aria-hidden", "true");
      wrap.append(dot);
    }
    const b = el("button", "seg-opt", text);
    b.type = "button";
    b.dataset.value = value;
    b.addEventListener("click", () => { set(value); o.onChange(value); });
    buttons.push(b);
    wrap.append(b);
  });
  const set = (value) => {
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.value === value));
  };
  set(o.value);
  return { node: wrap, set };
}

export function button(o) {
  const b = el("button", `btn${o.variant ? ` btn-${o.variant}` : ""}`, o.label);
  b.type = "button";
  b.id = o.id;
  b.addEventListener("click", o.onClick);
  return b;
}

/**
 * A label/value row in a readout table. `set(text, note)` -- a note marks the
 * value as outside its acceptable range: a rose underline and a short italic
 * reason beneath, never a red badge.
 */
export function readout(label, unit) {
  const row = el("div", "readout");
  row.append(el("span", "readout-label", label));
  const v = el("span", "readout-value", t("value.none"));
  const u = el("span", "readout-unit", unit || "");
  const n = el("p", "note readout-note");
  n.hidden = true;
  row.append(v, u, n);
  let shown = null;
  return {
    row,
    /** `state` is "ok" | "warn" | "bad" for a value judged against a limit. */
    set: (text, note, state = null) => {
      if (state !== shown) {
        for (const k of VERDICTS) v.classList.toggle(`v-${k}`, k === state);
        v.querySelector(".verdict-glyph")?.remove();
        shown = state;
      }
      const glyph = v.querySelector(".verdict-glyph");
      v.textContent = text;
      if (state) v.prepend(glyph || verdictGlyph(state));
      n.hidden = !note;
      n.textContent = note || "";
      n.className = `note readout-note${state ? ` v-${state}` : ""}`;
    },
  };
}

const VERDICTS = ["ok", "warn", "bad"];

/**
 * The second cue on a verdict, so it survives without colour: a tick for ok, a
 * warning triangle for marginal, a cross for fails. Drawn in currentColor.
 */
export function verdictGlyph(state) {
  const svg = svgEl("svg", {
    class: `verdict-glyph`, viewBox: "0 0 16 16", width: 16, height: 16,
    role: "img", "aria-label": t(`verdict.${state}`),
  });
  const path = {
    ok: "M3 8.5 L6.5 12 L13 4.5",
    warn: "M8 2 L14.5 14 L1.5 14 Z M8 6.5 V10 M8 11.8 V12.2",
    bad: "M3.5 3.5 L12.5 12.5 M12.5 3.5 L3.5 12.5",
  }[state];
  svg.append(svgEl("path", { d: path }));
  return svg;
}

/**
 * One of the four verdicts over the drawing: a key value with its unit, judged
 * ok, marginal or failing. The judgement is colour (green, amber, red, the
 * convention everyone reads), a 2 px underline in that colour, a glyph, and a
 * word or two saying why.
 */
export function gauge(label) {
  const c = el("div", "gauge");
  const name = el("span", "gauge-label", label);
  const line = el("span", "gauge-line");
  const glyph = el("span", "gauge-glyph");
  const val = el("span", "gauge-value", t("value.none"));
  const unit = el("span", "gauge-unit", "");
  line.append(glyph, val, unit);
  const note = el("span", "note gauge-note", "");
  c.append(name, line, note);
  let shown = null;
  return {
    node: c,
    set: ({ value, unit: u = "", state = null, why = "", title = "" }) => {
      val.textContent = value;
      unit.textContent = u;
      unit.hidden = !u;
      if (state !== shown) {
        for (const k of VERDICTS) c.classList.toggle(`v-${k}`, k === state);
        glyph.textContent = "";
        if (state) glyph.append(verdictGlyph(state));
        shown = state;
      }
      note.textContent = why || "";
      c.title = title || "";
    },
  };
}

/**
 * A sample of an actual mark, for a legend or a table: a short stroke with the
 * series' colour and dash, or a small region with its edge and tint.
 *
 * kind: "line" (the live design, ink) | "series" (a saved design: `identity`
 * picks its colour) | "box" (a saved design's silhouette) | "trace" | "water" |
 * "foam" | "dry" | "g" | "b"
 */
export function markSample(kind, identity = null, dash = null) {
  const svg = svgEl("svg", { class: `mark mark-${kind}`, viewBox: "0 0 26 18", width: 26, height: 18, "aria-hidden": "true" });
  const idCls = identity === null || identity === undefined ? "" : `id-${((identity % 4) + 4) % 4}`;
  if (kind === "line" || kind === "series" || kind === "trace") {
    const l = svgEl("line", { x1: 1, x2: 25, y1: 9, y2: 9 });
    if (idCls) l.setAttribute("class", idCls);
    if (dash) l.setAttribute("stroke-dasharray", dash.join(" "));
    svg.append(l);
  } else if (kind === "box") {
    const r = svgEl("rect", { x: 2, y: 3, width: 22, height: 12, rx: 1, class: idCls });
    if (dash) r.setAttribute("stroke-dasharray", dash.join(" "));
    svg.append(r);
  } else if (kind === "water") {
    svg.append(svgEl("rect", { x: 1, y: 6, width: 24, height: 11 }), svgEl("line", { x1: 1, x2: 25, y1: 6, y2: 6 }));
  } else if (kind === "dry") {
    svg.append(svgEl("rect", { x: 2, y: 4, width: 22, height: 10 }));
  } else if (kind === "foam") {
    svg.append(svgEl("rect", { x: 4, y: 2, width: 18, height: 14 }));
  } else if (kind === "g" || kind === "b") {
    svg.append(svgEl("circle", { cx: 13, cy: 9, r: 7, class: "dot" }), svgEl("circle", { cx: 13, cy: 9, r: 8, class: "halo" }));
  }
  return svg;
}
