// Solid booleans, for the few features that are not solids of revolution: the
// window in the socket wall, the ridge across its floor, the carriage. It is
// manifold-3d (vendor/manifold), which only ever returns closed, oriented
// 2-manifolds -- the same promise lathe.js keeps for the turned parts.
//
// Its solids live in WebAssembly memory and are not garbage collected. So all
// of it happens inside `csg(fn)`: every solid made in there is freed on the
// way out, and what comes back is plain meshes, { positions, indices }.

import Module from '../vendor/manifold/manifold.js';
import { revolve, SEGMENTS } from './lathe.js';

const wasm = await Module();
wasm.setup();
export const { Manifold } = wasm;

let live = null;
const track = (o) => { if (live && o && typeof o.delete === 'function') live.push(o); return o; };
const proto = Object.getPrototypeOf(Manifold.cube(1));
for (const k of Object.getOwnPropertyNames(proto)) {
  if (k === 'constructor' || k.startsWith('_') || typeof proto[k] !== 'function') continue;
  const f = proto[k];
  proto[k] = function (...a) {
    const r = f.apply(this, a);
    if (Array.isArray(r)) r.forEach(track); else track(r);
    return r;
  };
}
for (const k of ['ofMesh', 'cube', 'cylinder', 'sphere', 'extrude', 'revolve', 'union', 'difference', 'intersection', 'hull']) {
  const f = Manifold[k];
  Manifold[k] = (...a) => track(f.apply(Manifold, a));
}

export function csg(fn) {
  const outer = live;
  live = [];
  try { return fn(); }
  finally {
    for (const o of live) if (!o.isDeleted()) o.delete();
    live = outer;
  }
}

/** A Manifold as a plain mesh. */
export function toMesh(m) {
  const g = m.getMesh();
  return { positions: Float32Array.from(g.vertProperties), indices: Uint32Array.from(g.triVerts) };
}

/** A plain mesh (or a lathe profile) as a Manifold. */
export function fromMesh(mesh) {
  return Manifold.ofMesh(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
}

/** A lathe profile turned into a solid, vertex for vertex the same as lathe.js makes it. */
export function lathe(profile, segs = SEGMENTS) {
  return fromMesh(revolve(profile, segs));
}

export const box = (x0, x1, y0, y1, z0, z1) =>
  Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
/** A polygon in the (y, z) plane, anticlockwise, swept along x from x0 to x1. */
export const prismX = (poly, x0, x1) =>
  Manifold.extrude(poly, x1 - x0).rotate([90, 0, 90]).translate([x0, 0, 0]);
export const cyl =(r, z0, z1, segs = SEGMENTS) => Manifold.cylinder(z1 - z0, r, r, segs).translate([0, 0, z0]);

// Everything here is built the way it sits in the buoy and turned for the bed
// last. Half a turn about y: x and z change sign.
export const halfTurn = (m, dz = 0) => m.rotate([0, 180, 0]).translate([0, 0, dz]);
