// The cross pin's hole, printed into a spigot, and the notches outside that
// show where it is once the pipe hides it.
//
// The hole is a teardrop, point up on the bed, so it prints without support.
// The pipe goes on over it, so the notches go on the part's outside, at both
// ends of the hole, where they can still be seen. Line the drill up with a notch,
// put it the pin's distance from the pipe end, and it finds the printed hole.

import { Manifold } from './csg.js';

/** A teardrop of diameter d across x, centred at height z, `reach` either side of the axis. */
export function pinHole(d, z, reach) {
  const r = d / 2, pts = [];
  for (let i = 0; i <= 36; i++) {
    const t = ((135 + (270 * i) / 36) * Math.PI) / 180;
    pts.push([r * Math.cos(t), z + r * Math.sin(t)]);
  }
  pts.push([0, z + r * Math.SQRT2]);
  return Manifold.extrude([pts], 2 * reach).rotate([90, 0, 90]).translate([-reach, 0, 0]);
}

/** A 90° V groove `depth` into a surface of radius R, at both ends of x, from z0 to z1. */
export function pinNotches(R, depth, z0, z1) {
  const w = depth + 1;
  const v = [[R - depth, 0], [R + 1, -w], [R + 1, w]];
  const one = Manifold.extrude([v], z1 - z0).translate([0, 0, z0]);
  return one.add(one.rotate([0, 0, 180]));
}

/** Turned about the axis, so a hole and notches across x lie across y instead. */
export const acrossY = (m) => m.rotate([0, 0, 90]);

export const NOTCH = 0.6;
