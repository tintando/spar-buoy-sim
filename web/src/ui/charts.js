/**
 * Small canvas charts: one scale places marks, ticks and labels; every label
 * names a value the chart reaches; every colour comes from a role, resolved
 * against the theme tokens at draw time, so a theme switch is just a redraw.
 *
 * Drawn the way the rest of the page is: no frame and no background, 1.5 px
 * axes with mono ticks, a few faint gridlines on the value axis only. The live
 * design is the 2 px ink line, each saved design a 2 px line in its identity
 * colour, reference curves grey and dashed; series are named at their line ends
 * rather than in a legend; the crosshair is the cursor, so it is rose.
 */

import { LABEL_FONT, NUM_FONT_SM, fitCanvas, identityStroke, theme } from "./theme.js";

const PAD = { l: 54, r: 12, t: 28, b: 46 };
/** Longest end label before it is elided -- a preset's name is the user's. */
const LABEL_CHARS = 12;

const elide = (s) => (s.length > LABEL_CHARS ? `${s.slice(0, LABEL_CHARS - 1)}…` : s);

/**
 * `scaleTo` as a series name, a list of names or a predicate, resolved to one
 * predicate. A reference curve that diverges (a wave slope going as 1/T^2) must
 * not flatten the curve the chart is about -- and with ghosts, the range has to
 * come from *every* curve of the right kind, not just the first.
 */
function scaleToPredicate(scaleTo) {
  if (scaleTo === undefined || scaleTo === null) return () => true;
  if (typeof scaleTo === "function") return scaleTo;
  if (Array.isArray(scaleTo)) return (s) => scaleTo.includes(s.name);
  return (s) => s.name === scaleTo;
}

function niceTicks(lo, hi, count = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [lo];
  const raw = (hi - lo) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

const fmt = (v, dp = 2) => (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(dp));

/** Decimals a tick label needs, taken from the step so "0.0 0.0 0.0" cannot happen. */
function dpFor(ticks) {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : Math.abs(ticks[0]) || 1;
  if (!Number.isFinite(step) || step === 0) return 2;
  return Math.max(0, Math.min(5, Math.ceil(-Math.log10(step))));
}

/**
 * How a series is stroked, from its role. `primary` is the live design;
 * `ghost` a saved one (its `ghostIndex` picks the dash); `reference` a curve of
 * the sea rather than of a hull.
 */
function strokeFor(s, th) {
  if (s.role === "ghost") {
    const c = identityStroke(th, s.identity || 0);
    return { color: c, width: 2, dash: null, label: c };
  }
  if (s.role === "reference") return { color: th.off, width: 1.5, dash: [4, 3], label: th.textMuted };
  if (s.role === "compare") return { color: th.rose, width: 2, dash: null, label: th.roseText };
  return { color: th.ink, width: 2, dash: null, label: th.text };
}

const markerColor = (tone, th) => (tone === "rose"
  ? { line: th.rose, text: th.roseText }
  : tone === "bad" || tone === "warn"
    ? { line: th[tone], text: th[tone] }
  : tone === "teal"
    ? { line: th.teal, text: th.teal }
    : { line: th.ink, text: th.textMuted });

const bandFill = (tone, th) => (tone === "rose" ? th.roseTint : tone === "teal" ? th.tealTint : th.navyTint);

export class LineChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} opts - { yLabel, xLabel, logY, yMin, yMax, xMin, xMax, formatY, formatX }
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.series = [];
    this.markers = [];
    this.hover = null;
    canvas.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      this.hover = { x: e.clientX - r.left, y: e.clientY - r.top };
      this.draw();
    });
    canvas.addEventListener("pointerleave", () => { this.hover = null; this.draw(); });
  }

  /** series: [{ name, x, y, role, ghostIndex }]; markers: [{ type: "band", from, to, tone } | { at, tone, label }] */
  set(series, markers = []) {
    this.series = series;
    this.markers = markers;
    this.draw();
  }

  _scales(w, h, pad) {
    const o = this.opts;
    const setsYFor = scaleToPredicate(o.scaleTo);
    let xMin = o.xMin, xMax = o.xMax, yMin = o.yMin, yMax = o.yMax;
    if (xMin === undefined || xMax === undefined || yMin === undefined || yMax === undefined) {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      for (const s of this.series) {
        const setsY = setsYFor(s);
        for (let i = 0; i < s.x.length; i++) {
          const xv = s.x[i], yv = s.y[i];
          if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
          if (o.logY && yv <= 0) continue;
          if (xv < a) a = xv; if (xv > b) b = xv;
          if (setsY) { if (yv < c) c = yv; if (yv > d) d = yv; }
        }
      }
      if (!Number.isFinite(a)) { a = 0; b = 1; }
      if (!Number.isFinite(c)) { c = 0; d = 1; }
      if (xMin === undefined) xMin = a;
      if (xMax === undefined) xMax = b;
      if (yMin === undefined) yMin = o.logY ? c : Math.min(0, c) === 0 && c >= 0 ? (o.zeroBase === false ? c : 0) : c;
      if (yMax === undefined) yMax = d;
      if (yMax === yMin) { yMax = yMin + 1; }
      if (!o.logY) {
        const padY = 0.08 * (yMax - yMin);
        yMax += padY;
        if (o.symmetric) { const m = Math.max(Math.abs(yMin), Math.abs(yMax)); yMin = -m; yMax = m; }
        else yMin -= padY;
        // A design that barely moves would otherwise get an axis of all zeroes.
        if (o.minSpan && yMax - yMin < o.minSpan) {
          const mid = 0.5 * (yMin + yMax);
          yMin = mid - o.minSpan / 2;
          yMax = mid + o.minSpan / 2;
        }
      }
    }
    const px = (v) => pad.l + ((v - xMin) / (xMax - xMin || 1)) * (w - pad.l - pad.r);
    const py = this.opts.logY
      ? (v) => {
          const lo = Math.log10(Math.max(yMin, 1e-14)), hi = Math.log10(Math.max(yMax, 1e-13));
          const t = (Math.log10(Math.max(v, 1e-14)) - lo) / (hi - lo || 1);
          return h - pad.b - t * (h - pad.t - pad.b);
        }
      : (v) => h - pad.b - ((v - yMin) / (yMax - yMin || 1)) * (h - pad.t - pad.b);
    return { xMin, xMax, yMin, yMax, px, py };
  }

  draw() {
    const { ctx, w, h } = fitCanvas(this.canvas);
    const th = theme();
    const o = this.opts;
    ctx.clearRect(0, 0, w, h);
    if (!this.series.length) return;

    // Once there is more than one line, each is named at its end, in a margin
    // kept clear on the right for the names.
    const named = this.series.filter((s) => s.name);
    const pad = { ...PAD };
    if (named.length >= 2) {
      ctx.font = LABEL_FONT;
      const widest = Math.max(...named.map((s) => ctx.measureText(elide(s.name)).width));
      pad.r = Math.min(112, Math.ceil(widest) + 12);
    }
    const sc = this._scales(w, h, pad);
    const x0 = pad.l, x1 = w - pad.r, y0 = pad.t, y1 = h - pad.b;

    // -- bands, under everything: the wave band is a tint without an edge -------
    for (const m of this.markers) {
      if (m.type !== "band") continue;
      const a = Math.max(x0, sc.px(m.from)), b = Math.min(x1, sc.px(m.to));
      if (b <= a) continue;
      ctx.fillStyle = bandFill(m.tone, th);
      ctx.fillRect(a, y0, b - a, y1 - y0);
    }

    // -- value-axis gridlines and ticks ----------------------------------------
    ctx.font = NUM_FONT_SM;
    ctx.lineWidth = 1.5;
    let yTicks = o.logY ? logTicks(sc.yMin, sc.yMax) : niceTicks(sc.yMin, sc.yMax, Math.max(2, Math.min(5, Math.floor((y1 - y0) / 40))));
    if (o.logY) {
      const room = Math.max(1, Math.floor((y1 - y0) / 24));
      const every = Math.ceil(yTicks.length / room);
      if (every > 1) yTicks = yTicks.filter((_, i) => i % every === 0);
    }
    const yDp = o.yDp ?? dpFor(yTicks);
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (const v of yTicks) {
      const y = Math.round(sc.py(v));
      if (y < y0 - 1 || y > y1 + 1) continue;
      ctx.strokeStyle = th.lineFaint;
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      ctx.strokeStyle = th.line;
      ctx.beginPath(); ctx.moveTo(x0 - 5, y); ctx.lineTo(x0, y); ctx.stroke();
      ctx.fillStyle = th.textMuted;
      ctx.fillText(o.formatY ? o.formatY(v) : fmt(v, yDp), x0 - 8, y);
    }
    const xTicks = niceTicks(sc.xMin, sc.xMax, Math.max(2, Math.min(6, Math.floor((x1 - x0) / 56))));
    const xDp = o.xDp ?? dpFor(xTicks);
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const v of xTicks) {
      const x = Math.round(sc.px(v));
      if (x < x0 - 1 || x > x1 + 1) continue;
      ctx.strokeStyle = th.line;
      ctx.beginPath(); ctx.moveTo(x, y1); ctx.lineTo(x, y1 + 5); ctx.stroke();
      ctx.fillStyle = th.textMuted;
      ctx.fillText(o.formatX ? o.formatX(v) : fmt(v, xDp), x, y1 + 8);
    }
    this._dp = { x: xDp, y: yDp };

    // -- axes, and the zero line on a signed chart -----------------------------
    ctx.strokeStyle = th.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); ctx.lineTo(x1, y1);
    ctx.stroke();
    if (!o.logY && sc.yMin < 0 && sc.yMax > 0) {
      const y = Math.round(sc.py(0));
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    }

    // -- vertical markers: dashed cutoffs, labelled in mono --------------------
    let lane = 0;
    const placed = [];
    for (const m of this.markers) {
      if (m.type === "band") continue;
      const x = Math.round(sc.px(m.at));
      if (x < x0 || x > x1) continue;
      const col = markerColor(m.tone, th);
      ctx.save();
      ctx.strokeStyle = col.line;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
      ctx.restore();
      if (m.label) {
        ctx.font = NUM_FONT_SM;
        const tw = ctx.measureText(m.label).width;
        const right = x + 4 + tw > x1;
        const lx = right ? x - 4 - tw : x + 4;
        // Stack labels down the panel and skip any that still will not fit.
        const ly = y0 + 2 + lane * 18;
        const box = [lx, ly, lx + tw, ly + 17];
        const clash = placed.some((q) => !(box[2] < q[0] || box[0] > q[2] || box[3] < q[1] || box[1] > q[3]));
        if (!clash && ly + 17 < y1) {
          ctx.fillStyle = th.sheet;
          ctx.fillRect(lx - 3, ly - 1, tw + 6, 18);
          ctx.fillStyle = col.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          ctx.fillText(m.label, lx, ly);
          placed.push(box);
          lane = (lane + 1) % 4;
        }
      }
    }

    // -- series: references and ghosts first, so the live line is on top -------
    const order = [...this.series].sort((a, b) => (a.role === "primary") - (b.role === "primary"));
    ctx.lineJoin = "round"; ctx.lineCap = "butt";
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0 - 2, x1 - x0, y1 - y0 + 2); ctx.clip();
    for (const s of order) {
      const st = strokeFor(s, th);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < s.x.length; i++) {
        const yv = s.y[i];
        if (!Number.isFinite(yv) || (o.logY && yv <= 0)) { started = false; continue; }
        const x = sc.px(s.x[i]), y = sc.py(yv);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      ctx.setLineDash(st.dash || []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // -- axis units, in mono: the y unit over its axis, the x unit at the end ---
    ctx.fillStyle = th.textMuted;
    ctx.font = NUM_FONT_SM;
    if (o.yLabel) {
      ctx.textAlign = "left"; ctx.textBaseline = "top";
      ctx.fillText(o.yLabel, 0, 2);
    }
    if (o.xLabel) {
      ctx.textAlign = "right"; ctx.textBaseline = "bottom";
      ctx.fillText(o.xLabel, x1, h - 1);
    }

    // -- direct labels at the line ends, in the right margin --------------------
    if (named.length >= 2) {
      ctx.font = LABEL_FONT;
      const ends = [];
      for (const s of named) {
        let i = s.x.length - 1;
        while (i >= 0 && !(Number.isFinite(s.y[i]) && (!o.logY || s.y[i] > 0))) i--;
        if (i < 0) continue;
        const ex = Math.min(x1, sc.px(s.x[i]));
        const ey = Math.min(y1, Math.max(y0, sc.py(s.y[i])));
        ends.push({ s, ex, ey, text: elide(s.name) });
      }
      ends.sort((a, b) => a.ey - b.ey);
      // A crowd is pushed apart downwards, then back up from the axis if it ran
      // off the bottom; a short leader joins a label that had to move.
      let last = -Infinity;
      for (const e of ends) { e.ly = Math.max(e.ey, last + 18); last = e.ly; }
      let floor = y1;
      for (let i = ends.length - 1; i >= 0; i--) {
        if (ends[i].ly > floor) ends[i].ly = floor;
        floor = ends[i].ly - 18;
      }
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      for (const e of ends) {
        const st = strokeFor(e.s, th);
        if (Math.abs(e.ly - e.ey) > 2 || e.ex < x1 - 1) {
          ctx.strokeStyle = th.line; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(e.ex + 2, e.ey); ctx.lineTo(x1 + 4, e.ly); ctx.stroke();
        }
        ctx.fillStyle = st.label;
        ctx.fillText(e.text, x1 + 7, e.ly);
      }
    }

    // -- crosshair + tooltip ----------------------------------------------------
    if (this.hover && this.hover.x >= x0 && this.hover.x <= x1) {
      const xv = sc.xMin + ((this.hover.x - x0) / (x1 - x0)) * (sc.xMax - sc.xMin);
      const rows = [];
      for (const s of this.series) {
        if (!s.name || !s.x.length) continue;
        let bi = 0, bd = Infinity;
        for (let i = 0; i < s.x.length; i++) {
          const d = Math.abs(s.x[i] - xv);
          if (d < bd) { bd = d; bi = i; }
        }
        rows.push({ s, name: s.name, v: s.y[bi], x: s.x[bi] });
      }
      if (rows.length) {
        // The crosshair belongs at the pointer, not at series 0's nearest sample:
        // ghosts share the sample interval but not the sample grid, so one series
        // cannot speak for the rest. Each dot still sits on its own nearest value.
        const cx = Math.round(sc.px(xv));
        ctx.strokeStyle = th.rose; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, y0); ctx.lineTo(cx, y1); ctx.stroke();
        for (const r of rows) {
          const y = sc.py(r.v);
          if (!Number.isFinite(y) || y < y0 || y > y1) continue;
          const st = strokeFor(r.s, th);
          ctx.beginPath(); ctx.arc(cx, y, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = st.color;
          ctx.fill();
          ctx.strokeStyle = th.paper; ctx.lineWidth = 2; ctx.stroke();
        }
        const lines = [`${o.formatX ? o.formatX(xv) : fmt(xv, Math.max(1, this._dp?.x ?? 1))}${o.xUnit || ""}`]
          .concat(rows.map((r) => `${elide(r.name)}  ${o.formatY ? o.formatY(r.v) : fmt(r.v, o.tipDp ?? Math.max(2, this._dp?.y ?? 2))}`));
        ctx.font = NUM_FONT_SM;
        const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
        const tH = lines.length * 19 + 12;
        let bx = cx + 10, by = y0 + 4;
        if (bx + tw > x1) bx = cx - tw - 10;
        if (bx < 0) bx = 0;
        ctx.fillStyle = th.sheet;
        ctx.strokeStyle = th.line;
        ctx.lineWidth = 1;
        roundRect(ctx, Math.round(bx) + 0.5, Math.round(by) + 0.5, tw, tH, 3);
        ctx.fill(); ctx.stroke();
        ctx.textAlign = "left"; ctx.textBaseline = "top";
        lines.forEach((l, i) => {
          ctx.fillStyle = i === 0 ? th.textMuted : i - 1 < rows.length ? strokeFor(rows[i - 1].s, th).label : th.text;
          ctx.fillText(l, bx + 10, by + 7 + i * 19);
        });
      }
    }
  }
}

function logTicks(lo, hi) {
  const out = [];
  const a = Math.floor(Math.log10(Math.max(lo, 1e-14)));
  const b = Math.ceil(Math.log10(Math.max(hi, 1e-13)));
  for (let e = a; e <= b; e++) out.push(Math.pow(10, e));
  return out;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const expFmt = (v) => {
  if (v === 0) return "0";
  const e = Math.log10(Math.abs(v));
  return Number.isInteger(e) ? (e >= -2 && e <= 3 ? String(Math.pow(10, e)) : `1e${e}`) : v.toPrecision(2);
};
