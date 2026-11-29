/**
 * The animated cross-section: the buoy tilting and heaving in a moving wave
 * surface, drawn to scale.
 *
 * To scale matters here. A 9 cm foam in a 2 m view really is a sliver, and a
 * 23 mm rod really is a hair -- exaggerating the body's width would also
 * exaggerate how much of a wavelength it spans, which is the whole question the
 * simulator exists to answer. A draft scale down the left reads in centimetres,
 * the way draft marks do on a hull.
 *
 * It is drawn as a section on a drawing sheet, to be read from a chair: the
 * water a flat teal tint under one teal line, the buoy the one subject with a
 * 3 px ink outline, its foam in ochre, its parts named by notes on leader lines,
 * G and B as large cobalt and violet points with their names beside them, each
 * saved design a dashed outline filled with its own identity colour, and rose
 * only for the camera -- the point the whole page is watching -- and the path it
 * has just travelled.
 */

import { t } from "../i18n.js";
import { LABEL_FONT, NOTE_FONT, NUM_FONT_SM, fitCanvas, ghostDash, identityStroke, identityTint, theme } from "./theme.js";
import { silhouette } from "./presets.js";

const TRACE_SECONDS = 6;
/** Room on the left for the draft scale and its labels. */
const SCALE_GUTTER = 52;

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.trace = [];
    this.viewX = 0;
    this.showTrace = true;
    this.showMarks = true;
    this._outline = null;
    this._outlineBody = null;
  }

  reset() { this.trace.length = 0; }

  pushTrace(time, x, z) {
    this.trace.push([time, x, z]);
    while (this.trace.length && time - this.trace[0][0] > TRACE_SECONDS) this.trace.shift();
  }

  /**
   * @param {object} s - { runner, hyd, wave, t, y, waterlineS, sCb, ghosts }
   *
   * `ghosts` is `[{ silhouette, y, sRef, name, index, identity, z0, sTop }]`: saved
   * designs running in this same sea, drawn as dashed, tinted outlines under the
   * live buoy in their identity colours. They
   * carry no waterline, no G/B markers and no part notes -- the point of an
   * overlay is that the subject stays legible on top of it.
   */
  draw(s) {
    const { ctx, w, h } = fitCanvas(this.canvas);
    const th = theme();
    const { runner, hyd, wave } = s;
    const body = runner.body;
    ctx.clearRect(0, 0, w, h);

    // --- view box, equal aspect ------------------------------------------
    const ghosts = s.ghosts || [];
    let bodyTop = hyd.floats ? hyd.z0 + body.sTop : body.sTop;
    let bodyBot = hyd.floats ? hyd.z0 : -body.sTop;
    // A ghost that floats higher or hangs deeper than the live design has to be
    // inside the frame, or the comparison silently crops the thing being compared.
    for (const g of ghosts) {
      bodyTop = Math.max(bodyTop, g.z0 + g.sTop);
      bodyBot = Math.min(bodyBot, g.z0);
    }
    const zHi = bodyTop + 0.18;
    const zLo = bodyBot - 0.16;
    const zSpan = Math.max(0.6, zHi - zLo);
    const scale = (h - 8) / zSpan;              // px per metre
    const xSpan = (w - 8) / scale;
    const buoyX = s.y[0];
    this.viewX += (buoyX - this.viewX) * 0.02;  // let local motion show, don't lock on
    const x0 = this.viewX - xSpan / 2;

    const PX = (x) => 4 + (x - x0) * scale;
    const PY = (z) => 4 + (zHi - z) * scale;

    // --- water: one flat tint, one ink hairline for the surface -------------
    const surf = new Float64Array(Math.ceil(w) + 1);
    for (let px = 0; px <= w; px++) surf[px] = wave.etaAt(x0 + (px - 4) / scale, s.t);

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let px = 0; px <= w; px++) ctx.lineTo(px, PY(surf[px]));
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = th.tealTint;
    ctx.fill();

    ctx.beginPath();
    for (let px = 0; px <= w; px++) {
      const y = PY(surf[px]);
      if (px === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.strokeStyle = th.teal;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // still-water datum: a boundary, so dashed 4 3
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = th.teal;
    ctx.lineWidth = 1.5;
    const yDatum = Math.round(PY(0));
    ctx.beginPath(); ctx.moveTo(SCALE_GUTTER, yDatum); ctx.lineTo(w, yDatum); ctx.stroke();
    ctx.restore();

    // --- draft scale, set in from the left edge -----------------------------
    ctx.font = NUM_FONT_SM;
    ctx.strokeStyle = th.ink;
    ctx.lineWidth = 1.5;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    // Majors far enough apart that a 14 px label never crowds the next one.
    const stepCm = [10, 25, 50, 100].find((c) => (c / 100) * scale >= 44) || 100;
    const minorCm = stepCm / 5;
    const xRule = 10;
    ctx.beginPath(); ctx.moveTo(xRule, 30); ctx.lineTo(xRule, PY(zLo) - 2); ctx.stroke();
    for (let cm = Math.ceil((zLo * 100) / minorCm) * minorCm; cm <= zHi * 100; cm += minorCm) {
      const y = Math.round(PY(cm / 100));
      if (y < 30) continue;
      const major = Math.abs(cm / stepCm - Math.round(cm / stepCm)) < 1e-6;
      ctx.beginPath(); ctx.moveTo(xRule, y); ctx.lineTo(xRule + (major ? 9 : 5), y); ctx.stroke();
      if (major) {
        ctx.fillStyle = cm === 0 ? th.text : th.textMuted;
        ctx.fillText(`${Math.round(cm)}`, xRule + 13, y);
      }
    }
    ctx.fillStyle = th.textMuted;
    ctx.textBaseline = "top";
    ctx.fillText("cm", xRule + 13, 6);

    // --- the camera's recent path: rose, the trail of the point being watched -
    if (this.showTrace && this.trace.length > 2) {
      const tNow = s.t;
      ctx.lineWidth = 2;
      ctx.strokeStyle = th.rose;
      for (let i = 1; i < this.trace.length; i++) {
        const [ta, xa, za] = this.trace[i - 1];
        const [, xb, zb] = this.trace[i];
        const age = (tNow - ta) / TRACE_SECONDS;
        ctx.globalAlpha = Math.max(0, 0.9 * (1 - age));
        ctx.beginPath();
        ctx.moveTo(PX(xa), PY(za));
        ctx.lineTo(PX(xb), PY(zb));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // --- body-to-screen ---------------------------------------------------
    // One buoy's placement is exactly its state vector and its reference point,
    // so a factory over those two serves the live body and every ghost alike.
    const makePt = (y, sRef) => {
      const ang = y[2];
      const ax = Math.sin(ang), az = Math.cos(ang);
      const nx = Math.cos(ang), nz = -Math.sin(ang);
      return (sAxis, offTrue) => {
        const off = offTrue;
        const dx = (sAxis - sRef) * ax + off * nx;
        const dz = (sAxis - sRef) * az + off * nz;
        return [PX(y[0] + dx), PY(y[1] + dz)];
      };
    };
    const pt = makePt(s.y, runner.fm.sRef);

    const outlinePath = (line, at) => {
      ctx.beginPath();
      for (let i = 0; i < line.length; i++) {
        const [sa, r] = line[i];
        const [x, y] = at(sa, -r);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = line.length - 1; i >= 0; i--) {
        const [sa, r] = line[i];
        const [x, y] = at(sa, r);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    // --- ghosts: saved designs, grey and dashed, each in its own rhythm -------
    // Under the live body: a saved design should be readable against the live
    // one without ever obscuring it.
    ctx.font = LABEL_FONT;
    const ghostTags = [];   // named over their tops once the live body is drawn
    for (const g of ghosts) {
      const line = g.silhouette;
      if (!line || line.length < 2) continue;
      const gpt = makePt(g.y, g.sRef);
      const stroke = identityStroke(th, g.identity);
      outlinePath(line, gpt);
      ctx.fillStyle = identityTint(th, g.identity);
      ctx.fill();
      ctx.save();
      ctx.setLineDash(ghostDash(g.identity));
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      if (g.name) {
        const [tx, ty] = gpt(g.sTop, 0);
        ghostTags.push({ text: g.name, x: tx, y: ty - 16 - 22 * g.index, color: stroke });
      }
    }

    // --- the body: sheet-filled sections, the ballast solid -------------------
    for (const seg of body.segments) {
      const r = 0.5 * seg.dOuter;
      ctx.beginPath();
      if (seg.isSphere) {
        // The ballast is a ball, so draw one -- a rectangle of the same extent
        // reads as more metal than there is, and as another length of pipe.
        const [cx, cy] = pt(seg.sCg, 0);
        ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
      } else {
        const [ax1, ay1] = pt(seg.s0, -r);
        const [ax2, ay2] = pt(seg.s1, -r);
        const [ax3, ay3] = pt(seg.s1, r);
        const [ax4, ay4] = pt(seg.s0, r);
        ctx.moveTo(ax1, ay1); ctx.lineTo(ax2, ay2); ctx.lineTo(ax3, ay3); ctx.lineTo(ax4, ay4);
        ctx.closePath();
      }
      // Steel in section is the one dense thing on the sheet, so it is solid ink;
      // the foam is ochre, the identity it keeps in the legend; the rest is navy.
      ctx.fillStyle = seg.name === "ballast" ? th.ink : seg.name === "foam" ? th.ochreTint : th.navyTint;
      ctx.fill();
    }

    // --- hollow members, drawn as tubes rather than as solid bars ----------
    //
    // A hollow segment drawn as one closed shape hides the two things that
    // decide what it does. Drawing the narrower diameters puts them back:
    //
    //   dInner  where the segment's own material stops. On the drilled foam that
    //           is the pipe passing through it, drawn as its two wall lines, so
    //           the disk reads as a collar on a continuous pipe rather than as a
    //           block the pipe ends underneath.
    //   dFlood  the bore. Open, it is in free communication with the lake and
    //           stands at the outside waterline, so it is drawn that way -- water
    //           tint below, sheet above -- and the water is the entrained mass the
    //           readout charges for. Sealed, the whole column is air.
    //
    // A pipe wall is thin -- 2 mm on a 25 mm pipe -- and the whole 1.9 m stack has
    // to fit the canvas, so at true scale the wall is a third of a pixel per side.
    // The wall gets a floor: the *bore* is narrowed to leave MIN_WALL_PX of pipe
    // showing, never the pipe widened, which keeps every outside diameter true to
    // scale and fudges only the hole.
    const MIN_WALL_PX = 1;
    const wlS = Number.isFinite(s.waterlineS) ? s.waterlineS : Infinity;

    const band = (sa, sb, d, fill) => {
      const r = 0.5 * d;
      const [q1x, q1y] = pt(sa, -r);
      const [q2x, q2y] = pt(sb, -r);
      const [q3x, q3y] = pt(sb, r);
      const [q4x, q4y] = pt(sa, r);
      ctx.beginPath();
      ctx.moveTo(q1x, q1y); ctx.lineTo(q2x, q2y); ctx.lineTo(q3x, q3y); ctx.lineTo(q4x, q4y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    // The dry part of a bore is plain sheet, so water reads against white.
    const dry = (sa, sb, d) => band(sa, sb, d, th.sheet);
    const wall = (sa, sb, r) => {
      for (const side of [-r, r]) {
        const [ax, ay] = pt(sa, side);
        const [bx, by] = pt(sb, side);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      }
    };

    // Where the water inside the pipe ends: the top of the wet bore, and whether
    // a seal or the free surface stops it. Labelled once the body is drawn.
    let boreTop = null, boreSurface = null, boreAny = false, boreDryAt = null;
    ctx.strokeStyle = th.ink;
    ctx.lineWidth = 1.5;
    for (const seg of body.segments) {
      if (seg.isSphere || seg.dFlood <= 0) continue;
      const drilled = seg.dInner > seg.dFlood;
      const dBore = Math.max(1e-6, Math.min(seg.dFlood, (drilled ? seg.dInner : seg.dOuter) - 2 * MIN_WALL_PX / scale));
      if (dBore > 0) {
        // An open bore is in free communication with the lake: the solver fills
        // each strip to the outside surface there, so the column on screen is the
        // entrained mass the readouts charge for. A sealed bore is air throughout.
        const sWet = seg.flooded ? Math.min(seg.s1, Math.max(seg.s0, wlS)) : seg.s0;
        if (seg.name !== "rod") {
          boreAny = true;
          if (sWet > seg.s0) band(seg.s0, sWet, dBore, th.tealTint);
          if (sWet < seg.s1) dry(sWet, seg.s1, dBore);
          if (seg.flooded && sWet > seg.s0 && (boreTop === null || sWet > boreTop.s)) {
            const next = body.segments[body.segments.indexOf(seg) + 1];
            boreTop = {
              s: sWet, r: 0.5 * dBore, free: sWet < seg.s1 - 1e-9,
              sealed: !!next && next.name === "pipe" && !next.flooded,
            };
          }
          if (seg.flooded && sWet > seg.s0 && sWet < seg.s1) boreSurface = { s: sWet, r: 0.5 * dBore };
          if (!seg.flooded && boreDryAt === null) boreDryAt = { s: seg.s0, r: 0.5 * dBore };
          wall(seg.s0, seg.s1, 0.5 * dBore);
        }
      }
      // The pipe through the drilled foam, as its outside wall lines.
      if (drilled) wall(seg.s0, seg.s1, 0.5 * seg.dInner);
    }
    // The free surface inside the pipe, in the lake's own teal line.
    if (boreSurface) {
      const [x1, y1] = pt(boreSurface.s, -boreSurface.r);
      const [x2, y2] = pt(boreSurface.s, boreSurface.r);
      ctx.strokeStyle = th.teal;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = th.ink;
      ctx.lineWidth = 1.5;
    }

    // --- the outline: 2 px, the one subject of the drawing -------------------
    if (this._outlineBody !== body) { this._outline = silhouette(body); this._outlineBody = body; }
    outlinePath(this._outline, pt);
    ctx.strokeStyle = th.ink;
    ctx.lineWidth = 3;
    ctx.lineJoin = "miter";
    ctx.stroke();
    // Joins between segments of one width still mark a change of member.
    ctx.lineWidth = 2;
    for (let i = 1; i < body.segments.length; i++) {
      const lo = body.segments[i - 1], hi = body.segments[i];
      if (lo.isSphere || hi.isSphere) continue;
      // The pipe runs on through the drilled foam, so there is no join to draw there.
      const tube = (sg) => sg.name === "pipe" || sg.name === "foam";
      if (tube(lo) && tube(hi)) continue;
      const r = 0.5 * Math.min(lo.dOuter, hi.dOuter);
      const [x1, y1] = pt(hi.s0, -r);
      const [x2, y2] = pt(hi.s0, r);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // The seal: where an open run of pipe gives way to a sealed one above it -- the
    // plug over the foam on a pipe sealed above it -- drawn as a bar across the tube,
    // so the flooded bore visibly ends there rather than fading into the air column.
    for (let i = 1; i < body.segments.length; i++) {
      const lo = body.segments[i - 1], hi = body.segments[i];
      if (!lo.flooded || hi.flooded || hi.name !== "pipe" || lo.name === "rod") continue;
      const r = 0.5 * hi.dOuter;
      const [x1, y1] = pt(hi.s0, -r);
      const [x2, y2] = pt(hi.s0, r);
      ctx.strokeStyle = th.ink;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // Draft marks: two short ink ticks outside the hull where the surface cuts it.
    if (Number.isFinite(s.waterlineS) && s.waterlineS > 0) {
      const rHere = 0.5 * (body.segmentAt(s.waterlineS)?.dOuter ?? 0.05);
      const gap = 4 / scale, len = 14 / scale;
      ctx.strokeStyle = th.ink;
      ctx.lineWidth = 2;
      for (const sgn of [-1, 1]) {
        const [a1, b1] = pt(s.waterlineS, sgn * (rHere + gap));
        const [a2, b2] = pt(s.waterlineS, sgn * (rHere + gap + len));
        ctx.beginPath(); ctx.moveTo(a1, b1); ctx.lineTo(a2, b2); ctx.stroke();
      }
    }

    // The lens: the camera's optical centre, which is the point the height readout
    // and the camera trace both follow -- not the middle of the box.
    if (body.segment("camera")) {
      const [lx, ly] = pt(body.sCamera, 0);
      ctx.beginPath();
      ctx.arc(lx, ly, 5, 0, Math.PI * 2);
      ctx.fillStyle = th.rose;
      ctx.fill();
      ctx.strokeStyle = th.paper;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // --- G / B: two points of interest, each in its identity colour -------
    if (this.showMarks && hyd.floats) {
      const [gx, gy] = pt(body.sCgStruct, 0);
      const [bx, by] = pt(s.sCb ?? hyd.kb, 0);
      // Metacentre: for a spar BM is a fraction of a millimetre, so it is not
      // pretended to be a separate point; the G-B construction line is enough.
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = th.textMuted;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(bx, by); ctx.stroke();
      ctx.restore();
      drawPoint(ctx, bx, by, th.violet, th);
      drawPoint(ctx, gx, gy, th.cobalt, th);
      // Named beside the point, to the left of the axis: the part notes have the right.
      const [nx, ny] = [Math.cos(s.y[2]), -Math.sin(s.y[2])];
      const tag = (x, y, text, color) => {
        ctx.font = LABEL_FONT;
        const tw = ctx.measureText(text).width;
        const lx = x - 16 * nx, ly = y - 16 * ny;
        ctx.fillStyle = th.sheet;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(lx - tw - 4, ly - 10, tw + 8, 20);
        ctx.globalAlpha = 1;
        ctx.fillStyle = color;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(text, lx, ly);
      };
      // Labels at least a line apart, however close the two points sit.
      const sep = Math.abs(gy - by) < 22 ? (gy > by ? 11 : -11) : 0;
      tag(gx, gy + sep, t("legend.g"), th.cobalt);
      tag(bx, by - sep, t("legend.b"), th.violet);
    }

    // --- the wet/dry boundary inside the pipe, named on the left -------------
    if (this.showMarks && hyd.floats && boreAny) {
      const top = boreTop || boreDryAt;
      if (top) {
        const text = !boreTop ? t("bore.dry")
          : boreTop.free ? t("bore.level")
            : boreTop.sealed ? t("bore.seal") : t("bore.full");
        const [ex, ey] = pt(top.s, -top.r - MIN_WALL_PX / scale);
        const [nx, ny] = [Math.cos(s.y[2]), -Math.sin(s.y[2])];
        const lx = ex - 46 * nx, ly = ey - 46 * ny - 14;
        ctx.strokeStyle = boreTop ? th.teal : th.textMuted;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(ex - 2, ey); ctx.lineTo(lx + 4, ly); ctx.stroke();
        ctx.font = LABEL_FONT;
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = th.sheet;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(lx - tw - 4, ly - 11, tw + 8, 22);
        ctx.globalAlpha = 1;
        ctx.fillStyle = boreTop ? th.teal : th.textMuted;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(text, lx, ly);
      }
    }

    // --- the saved designs' names, over the tops of their outlines ----------
    ctx.font = LABEL_FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const tag of ghostTags) {
      const tw = ctx.measureText(tag.text).width;
      const y = Math.max(14, tag.y);
      ctx.fillStyle = th.sheet;
      ctx.fillRect(tag.x - tw / 2 - 4, y - 10, tw + 8, 20);
      ctx.fillStyle = tag.color;
      ctx.fillText(tag.text, tag.x, y);
    }

    // --- part notes on leader lines ---------------------------------------
    if (this.showMarks) this._partNotes(ctx, body, pt, th, w, h);

    // --- scale bar: |-- 20 cm --| in the bottom-right corner ---------------
    const barM = zSpan > 2.4 ? 0.5 : 0.2;
    const barPx = Math.round(barM * scale);
    const bx0 = Math.round(w - 20 - barPx), by0 = Math.round(h - 18);
    const label = `${(barM * 100).toFixed(0)} cm`;
    ctx.font = NUM_FONT_SM;
    const tw = ctx.measureText(label).width;
    const mid = bx0 + barPx / 2;
    ctx.strokeStyle = th.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx0, by0 - 6); ctx.lineTo(bx0, by0 + 6);
    ctx.moveTo(bx0 + barPx, by0 - 6); ctx.lineTo(bx0 + barPx, by0 + 6);
    // The value breaks the bar where it fits, and sits over it where it does not.
    const inline = tw + 24 <= barPx;
    if (inline) {
      ctx.moveTo(bx0, by0); ctx.lineTo(mid - tw / 2 - 6, by0);
      ctx.moveTo(mid + tw / 2 + 6, by0); ctx.lineTo(bx0 + barPx, by0);
    } else {
      ctx.moveTo(bx0, by0); ctx.lineTo(bx0 + barPx, by0);
    }
    ctx.stroke();
    ctx.fillStyle = th.text;
    ctx.textAlign = inline ? "center" : "right";
    ctx.textBaseline = inline ? "middle" : "bottom";
    ctx.fillText(label, inline ? mid : bx0 + barPx, inline ? by0 : by0 - 8);
  }

  /**
   * One italic note per member, to the right of the buoy, each on a leader line
   * routed with right-angle bends from the member's edge. Notes too close to
   * each other are pushed apart; the leaders take up the difference.
   */
  _partNotes(ctx, body, pt, th, w, h) {
    const keys = { ballast: "part.ballast", pipe: "part.pipe", foam: "part.foam", rod: "part.rod", camera: "part.camera" };
    // The longest run of each member carries its note.
    const best = new Map();
    for (const seg of body.segments) {
      if (!keys[seg.name] || seg.length <= 0) continue;
      const had = best.get(seg.name);
      if (!had || seg.length > had.length) best.set(seg.name, seg);
    }
    const notes = [];
    for (const [name, seg] of best) {
      const r = seg.isSphere ? 0.5 * seg.dOuter : 0.5 * seg.dOuter;
      const [ax, ay] = pt(seg.sCg, r);
      notes.push({ text: t(keys[name]), ax, ay, color: name === "foam" ? th.ochre : null });
    }
    if (!notes.length) return;
    const colX = Math.max(...notes.map((n) => n.ax)) + 32;
    if (colX > w - 60) return;   // no room beside the buoy: the drawing goes without
    notes.sort((a, b) => a.ay - b.ay);
    let last = -Infinity;
    for (const n of notes) { n.ly = Math.max(n.ay, last + 24); last = n.ly; }
    let floor = h - 40;
    for (let i = notes.length - 1; i >= 0; i--) {
      if (notes[i].ly > floor) notes[i].ly = floor;
      floor = notes[i].ly - 24;
    }
    ctx.font = NOTE_FONT;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1.5;
    for (const n of notes) {
      const elbow = Math.round(colX - 12);
      const ly = Math.round(n.ly);
      ctx.strokeStyle = th.textMuted;
      ctx.beginPath();
      ctx.moveTo(n.ax + 3, Math.round(n.ay));
      ctx.lineTo(elbow, Math.round(n.ay));
      ctx.lineTo(elbow, ly);
      ctx.lineTo(colX - 4, ly);
      ctx.stroke();
      const tw = ctx.measureText(n.text).width;
      ctx.fillStyle = th.sheet;
      ctx.fillRect(colX - 2, ly - 11, tw + 6, 22);
      ctx.fillStyle = n.color || th.textMuted;
      ctx.fillText(n.text, colX + 1, ly);
    }
  }
}

/**
 * A point of interest: 14 px across, in its identity colour, with a 2 px
 * paper halo so it reads over the water, the foam or the solid ballast.
 */
function drawPoint(ctx, x, y, color, th) {
  ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = color; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.strokeStyle = th.paper; ctx.lineWidth = 2; ctx.stroke();
}

/**
 * A tiny static diagram of the stack, end to end: the submerged length on a
 * water tint, the members as outlines, the ballast solid.
 */
export function drawStackKey(canvas, body, hyd) {
  const { ctx, w, h } = fitCanvas(canvas);
  const th = theme();
  ctx.clearRect(0, 0, w, h);
  if (!body) return;
  const total = body.sTop;
  const pad = 6;
  const usable = w - pad * 2;
  const px = (s) => pad + (s / total) * usable;
  const yMid = Math.round(h / 2);
  const hFor = (d) => Math.max(4, Math.min(h - 10, d * 340));

  if (hyd?.floats) {
    const x = Math.round(px(hyd.draft)) + 0.5;
    ctx.fillStyle = th.tealTint;
    ctx.fillRect(0, 2, x, h - 4);
    ctx.strokeStyle = th.teal;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x, h - 2); ctx.stroke();
  }

  ctx.lineWidth = 1.5;
  for (const seg of body.segments) {
    const hh = hFor(seg.dOuter);
    const x0 = px(seg.s0);
    const wSeg = Math.max(1.5, px(seg.s1) - x0);
    ctx.strokeStyle = th.ink;
    if (seg.isSphere) {
      // The axes of this key are scaled differently, so the ball is an ellipse
      // here -- still round enough to read as the ball it is.
      ctx.beginPath();
      ctx.ellipse(x0 + wSeg / 2, yMid, wSeg / 2, hh / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = th.ink;
      ctx.fill();
      continue;
    }
    const top = Math.round(yMid - hh / 2) + 0.5;
    ctx.fillStyle = seg.name === "foam" ? th.ochreTint : th.navyTint;
    ctx.fillRect(x0, top, wSeg, Math.round(hh));
    // Same overlays as the big scene, so the key shows the pipe running the whole
    // length and the disk sitting on it rather than above it.
    if (seg.dFlood > 0) {
      const drilled = seg.dInner > seg.dFlood;
      let hMat = hh;
      if (drilled) {
        hMat = Math.max(3, Math.min(hh, hFor(seg.dInner)));
        const yt = Math.round(yMid - hMat / 2) + 0.5, yb = Math.round(yMid + hMat / 2) - 0.5;
        ctx.beginPath(); ctx.moveTo(x0, yt); ctx.lineTo(x0 + wSeg, yt); ctx.moveTo(x0, yb); ctx.lineTo(x0 + wSeg, yb); ctx.stroke();
      }
      const hb = Math.min(hh, Math.max(4, seg.dFlood * 260), hMat - 2);
      if (hb > 0 && seg.name !== "rod") {
        // As in the scene: an open bore stands at the waterline, teal below,
        // and anything above it or sealed is dry, plain sheet.
        const xWet = seg.flooded && hyd?.floats ? Math.min(px(seg.s1), Math.max(x0, px(hyd.draft))) : x0;
        ctx.fillStyle = th.tealTint;
        if (xWet > x0) ctx.fillRect(x0, yMid - hb / 2, xWet - x0, hb);
        const xEnd = x0 + wSeg;
        if (xEnd > xWet) {
          ctx.fillStyle = th.sheet;
          ctx.fillRect(xWet, yMid - hb / 2, xEnd - xWet, hb);
        }
      }
    }
    ctx.strokeRect(x0, top, wSeg, Math.round(hh));
  }
}
