/**
 * Still-water equilibrium, stability and natural periods. Mirrors spar/hydrostatics.py.
 *
 * For a slender spar BM = I_wp/V is tiny -- a 50 mm pipe piercing the surface has
 * I_wp of order 3e-7 m^4 -- so stability is essentially "is B above G?".
 */

import { Body } from "./body.js";
import { G, RHO_AIR } from "./constants.js";

export function displacedVolume(body, z0, eta = 0) {
  let v = 0, moment = 0;
  for (let i = 0; i < body.n; i++) {
    const zLo = z0 + body.sLo[i];
    const zHi = z0 + body.sHi[i];
    let frac = (eta - zLo) / Math.max(zHi - zLo, 1e-12);
    frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
    const dv = frac * body.aDisp[i] * body.ds[i];
    v += dv;
    moment += dv * (body.sLo[i] + 0.5 * frac * body.ds[i]);
  }
  return { v, sB: v > 0 ? moment / v : 0 };
}

export function internalVolume(body, z0, eta = 0) {
  const out = new Float64Array(body.n);
  for (let i = 0; i < body.n; i++) {
    const zLo = z0 + body.sLo[i];
    const zHi = z0 + body.sHi[i];
    let frac = (eta - zLo) / Math.max(zHi - zLo, 1e-12);
    frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
    out[i] = frac * body.aInt[i] * body.ds[i];
  }
  return out;
}

/**
 * Bisect on keel elevation until buoyancy balances the structural weight.
 *
 * Entrained water is left out of the balance on purpose: inside a flooded member
 * it is in free communication with the lake, so its weight is exactly cancelled
 * by its own buoyancy. It reappears in the inertia, which is where it matters.
 */
export function solveEquilibrium(body, tol = 1e-9, iters = 200) {
  const rho = body.rhoWater;
  const weight = body.mStruct * G;
  const net = (z0) => rho * displacedVolume(body, z0).v * G - weight;

  let lo = -(body.sTop + 1.0), hi = 1.0;
  if (net(lo) < 0) {
    return { floats: false, note: "sinks: fully submerged buoyancy is below its weight", massStruct: body.mStruct };
  }
  if (net(hi) > 0) {
    return { floats: false, note: "no waterline found above the stack", massStruct: body.mStruct };
  }
  // net() decreases with keel elevation: deep -> lots of buoyancy, high -> none.
  for (let i = 0; i < iters; i++) {
    const mid = 0.5 * (lo + hi);
    if (net(mid) > 0) lo = mid; else hi = mid;
    if (hi - lo < tol) break;
  }
  return assemble(body, 0.5 * (lo + hi));
}

function assemble(body, z0) {
  const rho = body.rhoWater;
  const { v, sB } = displacedVolume(body, z0);
  const dvInt = internalVolume(body, z0);
  const { mTotal, sCg: sCgI, iCg } = body.inertia(dvInt);

  const sWl = -z0; // body-axis coordinate of the waterline
  const seg = body.segmentAt(sWl);
  // Asked at the waterline, not of the segment as a whole: on the ballast ball
  // both shrink to nothing at the poles and peak at the equator.
  const aWp = seg ? seg.aWpAt(sWl) : 0;
  const iWp = seg ? seg.iWpAt(sWl) : 0;
  const name = seg ? seg.name : sWl > body.sTop ? "above the stack" : "below the keel";

  const kb = sB, kg = body.sCgStruct;
  const bm = v > 0 ? iWp / v : 0;
  const gm = kb + bm - kg;

  const a33 = body.segments[0].heaveAddedMass(rho);

  let a55 = 0;
  for (let i = 0; i < body.n; i++) {
    const zLo = z0 + body.sLo[i], zHi = z0 + body.sHi[i];
    let frac = (0 - zLo) / Math.max(zHi - zLo, 1e-12);
    frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
    const dvExt = frac * body.aExt[i] * body.ds[i];
    const lever = body.sLo[i] + 0.5 * frac * body.ds[i] - sCgI;
    a55 += rho * body.caN[i] * dvExt * lever * lever;
  }

  const tHeave = aWp > 0 ? 2 * Math.PI * Math.sqrt((mTotal + a33) / (rho * G * aWp)) : NaN;
  const tPitch = gm > 0 && v > 0 ? 2 * Math.PI * Math.sqrt((iCg + a55) / (rho * G * v * gm)) : NaN;

  const { freeboard, submergence } = perComponent(body, z0);

  return {
    floats: true, z0, draft: -z0, volume: v,
    mass: mTotal, massStruct: body.mStruct, massEntrained: mTotal - body.mStruct,
    kb, kg, kgInertial: sCgI, bm, gm, aWp, iWp,
    iPitch: iCg, a33, a55, tHeave, tPitch,
    waterlineComponent: name, freeboard, submergence,
    cameraHeight: z0 + body.sCamera,
    note: "",
    get stable() { return this.gm > 0; },
  };
}

/**
 * Freeboard and submerged fraction per component *name*, not per segment.
 *
 * A mid-pipe foam stack splits the pipe into two runs, so two segments share the
 * name `"pipe"` and a plain `obj[name] = ...` would silently keep whichever came
 * last. Aggregating instead: freeboard is the highest top any run of that name
 * reaches, and submergence is the length-weighted mean over its runs, which is what
 * "how much of the pipe is under water" means when the pipe is in pieces.
 *
 * One segment per name -- every design the foam_h/foam_d shorthand can express --
 * takes the single-run path and returns exactly the numbers it always did.
 * Mirrors `_per_component` in spar/hydrostatics.py.
 */
function perComponent(body, z0) {
  const freeboard = {}, runs = {};
  for (const seg of body.segments) {
    const top = z0 + seg.s1;
    if (!(seg.name in freeboard) || top > freeboard[seg.name]) freeboard[seg.name] = top;
    const sub = Math.min(1, Math.max(0, (-z0 - seg.s0) / Math.max(seg.length, 1e-12)));
    (runs[seg.name] ||= []).push([sub, seg.length]);
  }
  const submergence = {};
  for (const [name, rows] of Object.entries(runs)) {
    if (rows.length === 1) { submergence[name] = rows[0][0]; continue; }
    let total = 0, weighted = 0, most = 0;
    for (const [sub, length] of rows) { total += length; weighted += sub * length; most = Math.max(most, sub); }
    submergence[name] = total > 0 ? weighted / total : most;
  }
  return { freeboard, submergence };
}

/** Static heel angle, degrees, under a steady beam wind. */
export function windHeel(body, hyd, windSpeed, cd = 1.2) {
  if (!hyd.floats || hyd.gm <= 0 || windSpeed <= 0) return 0;
  let moment = 0;
  for (const seg of body.segments) {
    if (seg.windArea <= 0) continue;
    const sDry0 = Math.max(seg.s0, -hyd.z0);
    if (sDry0 >= seg.s1) continue;
    const area = seg.windArea * ((seg.s1 - sDry0) / seg.length);
    const f = 0.5 * RHO_AIR * cd * area * windSpeed * windSpeed;
    moment += f * (0.5 * (sDry0 + seg.s1) - hyd.kgInertial);
  }
  const restoring = body.rhoWater * G * hyd.volume * hyd.gm;
  if (restoring <= 0) return NaN;
  return (Math.asin(Math.min(1, moment / restoring)) * 180) / Math.PI;
}

/**
 * Ballast mass that puts the waterline at `fraction` along `component`.
 *
 * The default is the pipe, and it has to be: the rod displaces nothing, so no
 * ballast puts a *floating* waterline on it -- asked for the rod, the bisection
 * sees the draft error jump straight from "floating on the foam" to "drowned" and
 * converges on that cliff.
 *
 * A flooded 25 mm pipe pierces the surface on 1.1 cm^2 of wall annulus: one
 * centimetre of freeboard is 1.1 grams. You do not pick the ballast, you trim it
 * -- so the tool does the same.
 */
export function trimBallast(design, component = "pipe", fraction = 0.5, bounds = [0.02, 12.0], tol = 1e-6) {
  const draftError = (m) => {
    const body = new Body({ ...design, m_ballast: m });
    const hyd = solveEquilibrium(body);
    if (!hyd.floats) return hyd.note.startsWith("sinks") ? Infinity : -Infinity;
    // The whole component, not its first run: foam mid-pipe splits the pipe into
    // several segments that all answer to "pipe", and aiming at the stub below the
    // discs is a target no ballast can reach.
    const span = body.componentSpan(component);
    if (!span) return NaN;
    return hyd.draft - (span[0] + fraction * (span[1] - span[0]));
  };
  let [lo, hi] = bounds;
  const eLo = draftError(lo), eHi = draftError(hi);
  if (!(Number.isFinite(eLo) || Number.isFinite(eHi))) return null;
  // More ballast always means more draft, so the error increases monotonically.
  if (eLo > 0 || eHi < 0) return null;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (draftError(mid) < 0) lo = mid; else hi = mid;
    if (hi - lo < tol) break;
  }
  return 0.5 * (lo + hi);
}
