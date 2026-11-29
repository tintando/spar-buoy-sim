/**
 * One axisymmetric slice of the stack, in body coordinates.
 *
 * `s` runs along the body axis, s = 0 at the bottom of the ballast.
 *
 * Three areas per unit length, and keeping them distinct is what stops the
 * classic sealed/flooded double-count:
 *
 *   aDisp  volume displaced by the *structure* -- the full outer circle sealed,
 *          the wall annulus only when flooded, because water inside a flooded
 *          member is part of the lake, not part of the displaced volume.
 *   aExt   outer envelope. Drives added mass and Froude-Krylov, which see the
 *          outer surface whether or not the member is flooded.
 *   aInt   interior of a flooded member. That water is carried as *entrained*
 *          mass: it adds inertia and is driven by the pressure gradient, but is
 *          exactly neutrally buoyant, so it contributes no net static force.
 *
 * `aDisp + aInt === aExt` always. The self-test checks that identity.
 *
 * Two inner diameters, not one: `dInner` bounds the *material* and `dFlood` the
 * *void open to the lake*, and they are only the same thing on a bare pipe. Where
 * the pipe runs through the foam disk the section is foam from `foamD` in to
 * `pipeD`, then pipe wall, then the bore: the material stops at `dInner = pipeD`
 * while the water -- if the pipe is open -- only reaches `dFlood = the bore`.
 * Collapsing the two would either flood the foam or seal the pipe.
 *
 * `dInner === dOuter` is legal and deliberate: the *material-free member*, a
 * segment with no wall of its own whose mass is carried entirely in `extraMass`.
 * Flooded, it is a tube of zero wall thickness -- `aDisp = 0`, `aInt = aExt` -- so
 * it displaces nothing while still presenting its outer envelope to drag and added
 * mass, and still carrying the water it encloses as entrained mass. That is what
 * the rod is: an open-ended stick of unknown section that no one should be counting
 * on for lift. Only `dInner > dOuter` -- a void wider than the envelope bounding it
 * -- is rejected.
 */

import { MATERIALS, annulusArea, circleArea, secondMoment } from "./constants.js";

/**
 * A sphere's mean cross-section over its own diameter, as a fraction of its
 * equatorial circle: (pi D^3 / 6) / D / (pi D^2 / 4) = 2/3. Every "per unit
 * length" area of a sphere segment is that fraction of the equator, which is
 * exactly what makes `aDisp * length === volumeDisplaced` hold for it too.
 */
export const SPHERE_AREA_FACTOR = 2 / 3;

/**
 * Blunt-body axial drag relative to a flat disk: Cd_sphere / Cd_disk ~ 0.47/1.17.
 * `cd_a` stays a disk-referenced coefficient, and a spherical end simply
 * presents less of it.
 */
export const SPHERE_END_CD_FACTOR = 0.4;

/**
 * `shape` is "cylinder" (an annulus of constant diameter) or "sphere" (a solid
 * ball, `length === dOuter`). The sphere exists for the ballast: a lump of steel
 * on the end of the pipe is a ball, not a slug of pipe-diameter stock, and
 * drawing it as one is the only way its size reads correctly on the page. Its
 * diameter follows from its mass and density, so buoyancy and displacement track
 * the weight with no extra design variable.
 */
export class Segment {
  constructor({
    name, s0, s1, dOuter, dInner = 0, dFlood = 0, rho = MATERIALS.pvc, flooded = false,
    extraMass = 0, cdN = 1.2, caN = 1.0, caA = 0.0, windArea = 0, shape = "cylinder",
  }) {
    if (s1 < s0) throw new Error(`segment ${name}: s1 < s0`);
    if (dInner > dOuter && dOuter > 0) throw new Error(`segment ${name}: dInner > dOuter`);
    if (dFlood <= 0) dFlood = dInner;
    if (dFlood > dInner + 1e-12) throw new Error(`segment ${name}: dFlood > dInner -- the void must lie inside the material`);
    if (flooded && dFlood <= 0) throw new Error(`segment ${name}: flooded but solid`);
    if (shape !== "cylinder" && shape !== "sphere") throw new Error(`segment ${name}: unknown shape ${shape}`);
    if (shape === "sphere") {
      if (flooded || dInner > 0) throw new Error(`segment ${name}: a sphere is solid`);
      if (Math.abs(s1 - s0 - dOuter) > 1e-12) throw new Error(`segment ${name}: a sphere's length must equal its diameter`);
    }
    Object.assign(this, { name, s0, s1, dOuter, dInner, dFlood, rho, flooded, extraMass, cdN, caN, caA, windArea, shape });
  }

  get isSphere() { return this.shape === "sphere"; }
  get length() { return this.s1 - this.s0; }
  get radius() { return 0.5 * this.dOuter; }

  // -- mean areas: constant along a cylinder, volume-preserving on a sphere --
  get aExt() { return this.isSphere ? SPHERE_AREA_FACTOR * circleArea(this.dOuter) : circleArea(this.dOuter); }
  get aInt() { return this.flooded ? circleArea(this.dFlood) : 0; }
  get aDisp() { return this.aExt - this.aInt; }
  get aMaterial() {
    return this.isSphere ? SPHERE_AREA_FACTOR * circleArea(this.dOuter) : annulusArea(this.dOuter, this.dInner);
  }

  /**
   * Waterplane second moment at the widest section. Only a reference value on a
   * sphere, where it varies along the axis -- `iWpAt` is what the hydrostatics
   * actually asks.
   */
  get iWp() { return this.iWpAt(this.sCg); }

  // -- local geometry: where the free surface actually is --------------------

  /** Outer diameter at axis coordinate `s`. */
  dAt(s) {
    if (!this.isSphere) return this.dOuter;
    const r = this.radius;
    const u = s - this.sCg;
    return 2 * Math.sqrt(Math.max(r * r - u * u, 0));
  }

  /** Waterplane area if the free surface cuts this segment at `s`. */
  aWpAt(s) { return this.isSphere ? circleArea(this.dAt(s)) : this.aDisp; }

  /** Waterplane second moment if the free surface cuts this segment at `s`. */
  iWpAt(s) {
    if (this.isSphere) return secondMoment(this.dAt(s));
    return this.flooded ? secondMoment(this.dOuter, this.dFlood) : secondMoment(this.dOuter);
  }

  /**
   * Exact displaced volume between two axis coordinates.
   *
   * Integrating the local circle in closed form rather than sampling it keeps the
   * sphere's mass and displacement exact at any strip count -- the midpoint rule
   * would leave an O(1/n^2) error in both, and a ballast segment only gets a
   * handful of strips.
   */
  stripVolume(sLo, sHi) {
    if (!this.isSphere) return this.aDisp * (sHi - sLo);
    const r = this.radius;
    const clamp = (u) => Math.min(r, Math.max(-r, u));
    const a = clamp(sLo - this.sCg);
    const b = clamp(sHi - this.sCg);
    const cap = (u) => r * r * u - (u * u * u) / 3;
    return Math.PI * (cap(b) - cap(a));
  }

  // -- bulk properties -------------------------------------------------------
  get mass() { return this.aMaterial * this.length * this.rho + this.extraMass; }
  get volumeDisplaced() { return this.aDisp * this.length; }
  get volumeInternal() { return this.aInt * this.length; }
  get sCg() { return 0.5 * (this.s0 + this.s1); }

  /** Pitch inertia about the segment's own CG. */
  get iTransverse() {
    if (this.isSphere) return 0.4 * this.mass * this.radius * this.radius;
    const rOut = 0.5 * this.dOuter, rIn = 0.5 * this.dInner;
    return this.mass * ((this.length * this.length) / 12 + (rOut * rOut + rIn * rIn) / 4);
  }

  // -- the end of the stack that faces the water -----------------------------

  /** Axial added mass of this segment taken as the bottom of the stack. */
  heaveAddedMass(rho) {
    if (this.isSphere) return 0.5 * rho * ((Math.PI * Math.pow(this.dOuter, 3)) / 6);
    return (rho * Math.pow(this.dOuter, 3)) / 3;  // circular disk in heave, (8/3) rho a^3
  }

  /** Frontal area for axial form drag, already scaled for bluntness. */
  get endDragArea() {
    const area = circleArea(this.dOuter);
    return this.isSphere ? SPHERE_END_CD_FACTOR * area : area;
  }
}

/**
 * Insta360 X5-ish: 204 g in a small box on top of the rod. `cg_offset` places the
 * mass only; the optical centre is `lens_at` metres above the camera's bottom.
 */
export const defaultCamera = () => ({
  mass: 0.204, width: 0.046, depth: 0.04, height: 0.12, cg_offset: 0.5, lens_at: 0.10,
});

export const cameraWindArea = (c) => c.width * c.height;
export const cameraVolume = (c) => c.width * c.depth * c.height;
/** Diameter of the cylinder with the same horizontal section area. */
export const cameraDEquiv = (c) => Math.sqrt((4 * c.width * c.depth) / Math.PI);
