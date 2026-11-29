/**
 * The buoy: a bottom-up stack of segments, discretised into strips.
 * Mirrors spar/body.py.
 *
 * Rigid-body reference point: the equations of motion are written about a fixed
 * point (the dry structural CG). Gravity acts only on the structure, at the
 * structural CG -- the entrained water of a flooded member is exactly neutrally
 * buoyant, so its weight is cancelled by its own buoyancy and it contributes
 * inertia alone.
 */

import { Segment, cameraDEquiv, cameraVolume, cameraWindArea, defaultCamera } from "./components.js";
import { FOAM_STEP, MATERIALS, RHO_WATER, ROD_PRESETS, annulusArea, circleArea, pipeWall, snapFoamHeight } from "./constants.js";

/** Every free dimension of the buoy, in SI units. */
export function defaultDesign() {
  return {
    m_ballast: 1.5,
    rho_ballast: MATERIALS.steel,
    pipe_len: 1.0,
    pipe_d: 0.05,
    pipe_wall_mm: null,
    pipe_flooded: false,
    pipe_seal_above_foam: false,
    rho_pipe: MATERIALS.pvc,
    foam_h: 0.21,
    foam_d: 0.09,
    foam_stacks: [],
    rho_foam: MATERIALS.foam_xps,
    foam_absorption: 0.0,
    rod_len: 0.6,
    rod_d: 0.023,
    rod_material: "generic",
    rod_lin_density: null,
    rod_mass: null,
    camera: defaultCamera(),
    cd_n: 1.2,
    cd_a: 1.5,
    ca_n: 1.0,
    ca_a: 0.0,
    rho_water: RHO_WATER,
    n_strips: 160,
  };
}

export function rodMassPerM(d) {
  // A whole-rod mass wins: a stick weighs what it weighs whatever length it is cut to.
  if (d.rod_mass !== null && d.rod_mass !== undefined && d.rod_len > 0) return d.rod_mass / d.rod_len;
  if (d.rod_lin_density !== null && d.rod_lin_density !== undefined) return d.rod_lin_density;
  const preset = ROD_PRESETS[d.rod_material];
  if (!preset) throw new Error(`unknown rod material ${d.rod_material}`);
  return preset.kgPerM;
}

/**
 * The full partition of the pipe into bare runs and drilled-foam runs.
 *
 * Returns an ordered array of `[kind, s0, s1, dOrNull]` with `kind` either
 * `"pipe"` or `"foam"`, covering `[0, pipe_len]` with no gap and no overlap,
 * measured from the **bottom of the pipe**. The disks are drilled and threaded
 * onto the pipe, so they never lengthen the stack -- they convert stretches of it
 * into fat sections.
 *
 * `foam_stacks`, when non-empty, overrides `foam_h`/`foam_d`; the shorthand is
 * expressed as one stack butted against the top of the pipe, so both ways of
 * saying where the foam goes produce the same geometry by construction.
 *
 * Every normalisation lives here rather than on the design object, so that the
 * JavaScript and Python engines agree on the geometry they build from the same
 * numbers: slab snapping, capping at the pipe, ordering, the overlap check, and
 * the requirement that a disk be fatter than the pipe it is drilled over.
 * Mirrors `foam_layout` in spar/body.py.
 */
export function foamLayout(d) {
  const pipeLen = Math.max(d.pipe_len, 0);
  const runs = [];
  const stacks = Array.isArray(d.foam_stacks) ? d.foam_stacks : [];
  if (stacks.length) {
    for (const st of stacks) {
      const at = Math.min(Math.max(Number(st.at) || 0, 0), pipeLen);
      // A stack running off the top is cut short at it, the same way an over-tall
      // single disk always has been: the pipe is what it is threaded onto.
      const h = Math.min(Math.max(Math.round(Number(st.n)) || 0, 0) * FOAM_STEP, pipeLen - at);
      if (h > 0) runs.push([at, h, Number(st.d)]);
    }
    runs.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < runs.length; i++) {
      if (runs[i][0] < runs[i - 1][0] + runs[i - 1][1] - 1e-12) {
        throw new Error(
          `foam stacks overlap: one runs ${(runs[i - 1][0] * 1e2).toFixed(1)}-` +
          `${((runs[i - 1][0] + runs[i - 1][1]) * 1e2).toFixed(1)} cm up the pipe and the next ` +
          `starts at ${(runs[i][0] * 1e2).toFixed(1)} cm`);
      }
    }
  } else {
    const foamH = Math.min(snapFoamHeight(d.foam_h), pipeLen);
    if (foamH > 0) runs.push([pipeLen - foamH, foamH, d.foam_d]);
  }

  for (const [, , dia] of runs) {
    if (dia <= d.pipe_d) {
      throw new Error(`foam diameter ${(dia * 1e3).toFixed(0)} mm must exceed the pipe it is threaded onto (${(d.pipe_d * 1e3).toFixed(0)} mm)`);
    }
  }

  const out = [];
  let at = 0;
  for (const [a, h, dia] of runs) {
    if (a > at) out.push(["pipe", at, a, null]);
    out.push(["foam", a, a + h, dia]);
    at = a + h;
  }
  if (pipeLen > at) out.push(["pipe", at, pipeLen, null]);
  return out;
}

/** Bottom-up stack: ballast, pipe interleaved with foam-on-pipe, rod, camera. */
export function buildSegments(d) {
  const segs = [];
  let s = 0;

  // Ballast: a ball of its material hung on the bottom of the pipe. Its diameter
  // is not a design variable -- it follows from the mass and the density,
  // D = (6 m / (pi rho))^(1/3), so displacement tracks the weight automatically.
  // A ball is also what a real weight on the end of a pipe looks like, which the
  // old pipe-diameter slug did not: at 1.5 kg of steel that slug was a
  // 50 mm x 97 mm cylinder indistinguishable from the pipe above it, where the
  // ball is 71 mm across and reads as what it is.
  const vBallast = d.m_ballast / d.rho_ballast;
  const dBallast = vBallast > 0 ? Math.cbrt((6 * vBallast) / Math.PI) : 0;
  if (dBallast > 0) {
    segs.push(new Segment({
      name: "ballast", s0: s, s1: s + dBallast, dOuter: dBallast,
      rho: d.rho_ballast, cdN: d.cd_n, caN: d.ca_n, caA: d.ca_a, shape: "sphere",
    }));
    s += dBallast;
  }

  // The pipe, walked section by section up `foamLayout`'s partition. A run of N
  // identical disks is ONE segment of height N*FOAM_STEP rather than N segments:
  // physically identical, and it keeps the segment count -- and with it
  // `_discretise`'s floor of two strips per segment -- proportional to the geometry
  // rather than to the slab thickness.
  //
  // Sealed members carry end caps; flooded ones carry wall only. The caps go onto
  // the first sealed section built, whichever kind it turns out to be -- with the
  // foam anywhere but the very bottom that is a bare run, but a stack sitting at the
  // bottom of the pipe has to carry them itself or they vanish from the mass.
  //
  // `pipe_seal_above_foam` floods every section up to the top of the highest foam
  // run and seals the rest. That top is always a boundary of the layout, so no
  // section needs splitting; the two caps -- the seal and the top plug where the rod
  // goes in -- ride on the first sealed run, the one they bound.
  const wall = pipeWall(d.pipe_d * 1e3, d.pipe_wall_mm);
  const dBore = Math.max(d.pipe_d - 2 * wall, 1e-4);
  const layout = foamLayout(d);
  const foamTops = layout.filter((r) => r[0] === "foam").map((r) => r[2]);
  const foamTop = foamTops.length ? Math.max(...foamTops) : null;
  let caps = 2 * circleArea(d.pipe_d) * wall * d.rho_pipe;
  for (const [kind, a, b, dia] of layout) {
    const flooded = d.pipe_seal_above_foam && foamTop !== null ? b <= foamTop + 1e-12 : !!d.pipe_flooded;
    const capMass = flooded ? 0 : caps;
    if (kind === "pipe") {
      segs.push(new Segment({
        name: "pipe", s0: s + a, s1: s + b, dOuter: d.pipe_d, dInner: dBore,
        rho: d.rho_pipe, flooded, extraMass: capMass,
        cdN: d.cd_n, caN: d.ca_n, caA: d.ca_a,
        // Whatever of the pipe stands above the surface catches wind like the rod does.
        windArea: d.pipe_d * (b - a),
      }));
    } else {
      // Foam, with the pipe running through it. The section is three materials at
      // three radii -- foam from the disk diameter in to the pipe, then pipe wall,
      // then the bore -- so it is booked as a foam annulus (`dInner = pipe_d` gives
      // the right foam volume) carrying the pipe wall as extra mass, with the bore
      // tracked separately by `dFlood`.
      //
      // The bore is the part that is easy to get wrong in both directions. It is
      // *empty*, so no foam mass belongs there -- but a sealed pipe's bore still
      // displaces, and on the default design that is 299 cm^3, a fifth of the whole
      // foam section's displacement. Booking the section as "foam annulus plus pipe
      // wall" and stopping there would quietly throw 300 g of buoyancy away. What the
      // drilling really costs is the swap of foam for PVC over the wall annulus:
      // 158 g of pipe where 4 g of foam used to be, and at the top of the pipe, where
      // added weight hurts KG most.
      const h = b - a;
      const vFoam = annulusArea(dia, d.pipe_d) * h;
      const soaked = d.foam_absorption * vFoam * d.rho_water;
      const pipeInFoam = annulusArea(d.pipe_d, dBore) * h * d.rho_pipe;
      segs.push(new Segment({
        name: "foam", s0: s + a, s1: s + b, dOuter: dia, dInner: d.pipe_d, dFlood: dBore,
        rho: d.rho_foam, flooded, extraMass: soaked + pipeInFoam + capMass,
        cdN: d.cd_n, caN: d.ca_n, caA: d.ca_a, windArea: dia * (b - a),
      }));
    }
    if (!flooded) caps = 0;
  }
  s += Math.max(d.pipe_len, 0);

  // Rod: uniform diameter, mass set by a linear density -- and it displaces
  // *nothing*.
  //
  // Modelled as solid stock the 23 mm rod would displace 415 g/m against 123 g/m
  // of weight, so every centimetre submerged would push up with 292 g/m of net
  // lift, and designs were leaning on it. The rod is a mast, not a float: a stick
  // of unknown section -- the presets alone span a solid PVC bar and a 1 mm carbon
  // tube -- and the one thing all of them share is that nobody should be counting
  // on it for buoyancy.
  //
  // So it is built as the material-free member of components.js, flooded: zero wall
  // thickness, mass in `extraMass`. `aDisp = 0` and the water it encloses rides
  // along as entrained mass, which keeps `aDisp + aInt === aExt` intact. Drag and
  // added mass still see the full 23 mm envelope: an open-ended tube, not an
  // invisible one.
  if (d.rod_len > 0) {
    const lin = rodMassPerM(d);
    segs.push(new Segment({
      name: "rod", s0: s, s1: s + d.rod_len, dOuter: d.rod_d,
      dInner: d.rod_d, dFlood: d.rod_d, rho: 0, flooded: true,
      extraMass: lin * d.rod_len,
      cdN: d.cd_n, caN: d.ca_n, caA: d.ca_a,
      windArea: d.rod_d * d.rod_len,
    }));
    s += d.rod_len;
  }

  const cam = d.camera;
  if (cam.height > 0) {
    segs.push(new Segment({
      name: "camera", s0: s, s1: s + cam.height, dOuter: cameraDEquiv(cam),
      rho: cam.mass / Math.max(cameraVolume(cam), 1e-9),
      cdN: 1.1, caN: d.ca_n, caA: d.ca_a, windArea: cameraWindArea(cam),
    }));
    s += cam.height;
  }
  return segs;
}

export class Body {
  constructor(design) {
    this.design = design;
    this.rhoWater = design.rho_water;
    this.segments = buildSegments(design);
    if (!this.segments.length) throw new Error("design produced an empty stack");
    this.sTop = this.segments[this.segments.length - 1].s1;
    this._discretise(design.n_strips);
    this._massProperties();
  }

  /** Split every segment into strips, roughly proportional to its length. */
  _discretise(nTotal) {
    const totalLen = this.segments.reduce((a, s) => a + s.length, 0);
    const s = [], ds = [], aDisp = [], aExt = [], aInt = [], dOut = [];
    const cdN = [], caN = [], caA = [], segId = [], linMass = [], wind = [];
    this.segments.forEach((seg, i) => {
      if (seg.length <= 0) return;
      const n = Math.max(2, Math.round((nTotal * seg.length) / totalLen));
      const w = seg.length / n;
      for (let j = 0; j < n; j++) {
        const lo = seg.s0 + j * w;
        s.push(lo + 0.5 * w);
        ds.push(w);
        if (seg.isSphere) {
          // Effective areas from the *exact* strip volumes, so the sphere's
          // displacement and mass come out right at any strip count; the
          // diameter for drag and added mass is the local one.
          const aEff = seg.stripVolume(lo, lo + w) / w;
          aDisp.push(aEff); aExt.push(aEff); aInt.push(0);
          dOut.push(seg.dAt(lo + 0.5 * w));
          linMass.push(seg.rho * aEff);
        } else {
          aDisp.push(seg.aDisp); aExt.push(seg.aExt); aInt.push(seg.aInt);
          dOut.push(seg.dOuter);
          linMass.push(seg.mass / seg.length);
        }
        cdN.push(seg.cdN); caN.push(seg.caN); caA.push(seg.caA);
        segId.push(i);
        wind.push(seg.windArea / seg.length);
      }
    });
    const F = (a) => Float64Array.from(a);
    this.s = F(s); this.ds = F(ds);
    this.aDisp = F(aDisp); this.aExt = F(aExt); this.aInt = F(aInt);
    this.dOut = F(dOut); this.cdN = F(cdN); this.caN = F(caN); this.caA = F(caA);
    this.segId = Int32Array.from(segId);
    this.linMass = F(linMass); this.windPerM = F(wind);
    this.n = this.s.length;
    this.sLo = new Float64Array(this.n);
    this.sHi = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.sLo[i] = this.s[i] - 0.5 * this.ds[i];
      this.sHi[i] = this.s[i] + 0.5 * this.ds[i];
    }
    // Scratch buffers, reused every force evaluation.
    this._buf = {};
    for (const k of ["frac", "sCen", "xCen", "zCen", "xMid", "eta", "dvDisp", "dvExt", "dvInt",
                     "u", "w", "du", "dw", "fx", "fz"]) {
      this._buf[k] = new Float64Array(this.n);
    }
    this._active = new Uint8Array(this.n);
  }

  _massProperties() {
    let m = 0, ms = 0;
    for (const seg of this.segments) { m += seg.mass; ms += seg.mass * seg.sCg; }
    this.mStruct = m;
    this.sCgStruct = m ? ms / m : 0;
    let i = 0;
    for (const seg of this.segments) {
      i += seg.iTransverse + seg.mass * Math.pow(seg.sCg - this.sCgStruct, 2);
    }
    this.iStruct = i;
  }

  segment(name) { return this.segments.find((s) => s.name === name) || null; }

  /**
   * Axis coordinates the whole component covers, bottom to top, or null.
   *
   * A mid-pipe foam stack splits the pipe into several segments that all answer to
   * `"pipe"`, and `segment()` returns whichever comes first -- the 3 cm stub under
   * the discs, say. Anything positioning the waterline along a component wants the
   * component, not its first run. Identical to `[seg.s0, seg.s1]` for a single run.
   */
  componentSpan(name) {
    const runs = this.segments.filter((s) => s.name === name);
    if (!runs.length) return null;
    return [Math.min(...runs.map((s) => s.s0)), Math.max(...runs.map((s) => s.s1))];
  }

  segmentAt(s) {
    return this.segments.find((seg) => seg.s0 - 1e-12 <= s && s <= seg.s1 + 1e-12) || null;
  }

  /** Axis coordinate of the camera's optical centre, `lens_at` above its bottom. */
  get sCamera() {
    const cam = this.segment("camera");
    if (!cam) return this.sTop;
    const lensAt = Number.isFinite(this.design.camera.lens_at) ? this.design.camera.lens_at : 0.5 * cam.length;
    return cam.s0 + Math.min(lensAt, cam.length);
  }

  /** Unit vector along the body axis, (x, z), for a right-handed pitch about +y. */
  static axis(pitch) { return [Math.sin(pitch), Math.cos(pitch)]; }

  /**
   * Slice the strip set against an instantaneous free surface.
   *
   * `etaFn` is a number (flat), or a function filling `out.eta` given `out.xMid`.
   * `activeMask`, if given, marks the strips that could possibly be wet; the rest
   * are taken as dry without evaluating anything.
   *
   * The partial-strip fraction is what keeps the forces smooth as the waterline
   * creeps along a component.
   */
  wettedGeometry(xRef, zRef, sRef, pitch, eta, activeMask = null) {
    const [ax, az] = Body.axis(pitch);
    const b = this._buf;
    const n = this.n;
    for (let i = 0; i < n; i++) b.xMid[i] = xRef + (this.s[i] - sRef) * ax;

    if (typeof eta === "function") eta(b.xMid, b.eta, activeMask);
    else for (let i = 0; i < n; i++) b.eta[i] = eta;

    for (let i = 0; i < n; i++) {
      if (activeMask && !activeMask[i]) {
        b.frac[i] = 0; b.dvDisp[i] = 0; b.dvExt[i] = 0; b.dvInt[i] = 0;
        b.sCen[i] = this.sLo[i];
        b.xCen[i] = xRef + (this.sLo[i] - sRef) * ax;
        b.zCen[i] = zRef + (this.sLo[i] - sRef) * az;
        continue;
      }
      const zLo = zRef + (this.sLo[i] - sRef) * az;
      const zHi = zRef + (this.sHi[i] - sRef) * az;
      const dz = zHi - zLo;
      const surf = b.eta[i];
      let frac;
      if (Math.abs(dz) < 1e-9) {
        frac = surf > 0.5 * (zLo + zHi) ? 1 : 0;
      } else {
        frac = (surf - Math.min(zLo, zHi)) / Math.abs(dz);
        frac = frac < 0 ? 0 : frac > 1 ? 1 : frac;
      }
      b.frac[i] = frac;
      // The submerged part runs from the lower end towards the upper one.
      const up = dz >= 0;
      const sFrom = up ? this.sLo[i] : this.sHi[i];
      const sTo = up ? this.sHi[i] : this.sLo[i];
      const sCen = sFrom + 0.5 * frac * (sTo - sFrom);
      b.sCen[i] = sCen;
      b.xCen[i] = xRef + (sCen - sRef) * ax;
      b.zCen[i] = zRef + (sCen - sRef) * az;
      b.dvDisp[i] = frac * this.aDisp[i] * this.ds[i];
      b.dvExt[i] = frac * this.aExt[i] * this.ds[i];
      b.dvInt[i] = frac * this.aInt[i] * this.ds[i];
    }
    return b;
  }

  /**
   * Total mass, inertial-CG axis coordinate and pitch inertia about it.
   * `dvInt` is the per-strip submerged interior volume of flooded members.
   */
  inertia(dvInt) {
    let mEntr = 0, moment = 0;
    for (let i = 0; i < this.n; i++) {
      const m = this.rhoWater * dvInt[i];
      mEntr += m;
      moment += m * this.s[i];
    }
    if (mEntr <= 0) return { mTotal: this.mStruct, sCg: this.sCgStruct, iCg: this.iStruct };
    const mTot = this.mStruct + mEntr;
    const sCg = (this.mStruct * this.sCgStruct + moment) / mTot;
    const shift = sCg - this.sCgStruct;
    let iCg = this.iStruct + this.mStruct * shift * shift;
    for (let i = 0; i < this.n; i++) {
      const m = this.rhoWater * dvInt[i];
      if (m) iCg += m * Math.pow(this.s[i] - sCg, 2);
    }
    return { mTotal: mTot, sCg, iCg };
  }
}
