// The spigot that goes into the PVC pipe. Both parts carry the same one, so a
// fit proved on one test print holds for the other.
//
// It is laid out along `u`, measured from the face the pipe end butts on,
// outwards to the tip:
//
//   face ── corner relief ── pin land ── groove · land · groove ── tip land ── lead-in
//
// The pin land comes first because it is the only stretch of spigot that is
// allowed to have a hole drilled through it. Everything between the pipe end and
// the first ring is on the lake side of the seal already, so a pin hole there
// lets nothing new in. A hole past the first ring would open the sealed pipe.

import { gland, grooveCut } from './oring.js';

export const LEAD_R = 0.8;       // tip lead-in: 0.8 mm off the radius…
export const LEAD_L = 2.2;       // …over 2.2 mm, about 20°, so the pipe edge rides up it
export const CORNER = 0.5;       // 45° relief in the corner the pipe end sits against
export const MIN_LAND = 2;       // least metal between grooves, or between a groove and a hole
export const MIN_WALL = 2;       // least wall under a groove floor, round a bore

/** Where `n` grooves of width `w` go between `a` and `b`: one in the middle, or spread end to end. */
export function place(n, w, a, b) {
  if (n <= 1) { const c = (a + b) / 2; return [[c - w / 2, c + w / 2]]; }
  const gap = (b - a - n * w) / (n - 1);
  return Array.from({ length: n }, (_, i) => [a + i * (w + gap), a + i * (w + gap) + w]);
}

// `up` says which way the spigot points as printed: true if it rises from its face.
export function spigot(P, up = true) {
  const warn = [], note = [];
  const g = gland({
    kind: 'piston', mate: P.pipeID, cs: P.csPipe,
    squeeze: P.squeeze / 100, widthFactor: P.grooveWidth, overhang: P.grooveOverhang,
  });
  warn.push(...g.warn);
  const Rs = (P.pipeID - P.pipeClear) / 2;
  const pin = P.pinDia > 0 ? { d: P.pinDia, u: P.pinFromEnd } : null;
  const pinLand = pin ? pin.u + pin.d / 2 + P.pinToRing : CORNER + MIN_LAND;
  const tipLand = LEAD_L + 1.5;
  const n = P.pipeRings;
  const need = pinLand + n * g.span + (n - 1) * MIN_LAND + tipLand;
  const L = Math.max(P.spigotLen, need);
  if (L > P.spigotLen + 1e-9)
    warn.push(`The spigot has been lengthened from ${P.spigotLen} to ${L.toFixed(1)} mm to fit ${n} groove${n > 1 ? 's' : ''}${pin ? ' behind the pin' : ''}.`);
  const grooves = place(n, g.span, pinLand, L - tipLand);

  if (pin && pin.u - pin.d / 2 < pin.d)
    warn.push(`The pin hole is ${(pin.u - pin.d / 2).toFixed(1)} mm of PVC from the end of the pipe. Under a pull it will tear out through the end; keep at least one pin diameter (${pin.d} mm) of pipe in front of it.`);
  if (Rs - g.root / 2 < 0.8)
    warn.push(`The spigot stands only ${(Rs - g.root / 2).toFixed(2)} mm proud of its groove floors: the ring has almost nothing to sit behind. Raise the squeeze or take a thinner ring.`);
  if (P.pipeClear / 2 > 0.35)
    note.push(`${(P.pipeClear / 2).toFixed(2)} mm a side between spigot and pipe is loose: the joint will rock on its rings. Fine for the seal at this depth, not for a stiff joint.`);

  // (r, u) from the face out to the tip
  const pts = [[Rs + CORNER, 0], [Rs, CORNER]];
  const ringsAt = [];
  for (const [u0] of grooves) {
    const cut = grooveCut(Rs, g, u0, up);
    pts.push(...cut.pts);
    ringsAt.push(cut.mid);
  }
  pts.push([Rs, L - LEAD_L], [Rs - LEAD_R, L]);

  return { g, Rs, L, grooves, ringsAt, pin, pinLand, pts, warn, note };
}

/** The pipe as the preview draws it: `len` of it from its end at z0, heading `dir`, bore edge bevelled. */
export function pipeProfile(P, z0, dir, len) {
  const ro = P.pipeOD / 2, ri = P.pipeID / 2;
  return [[ri + 1, z0], [ro, z0], [ro, z0 + dir * len], [ri, z0 + dir * len], [ri, z0 + dir * 2]];
}

// Bending strength goes as the section modulus, so the joint is compared with
// the pipe on that: W = I / c.
export const W = {
  tube: (Do, Di = 0) => (Math.PI * (Do ** 4 - Di ** 4)) / (32 * Do),
  // a hole of diameter d straight through, bending in the plane of the hole
  drilled: (Do, Di, d) => (Math.PI * (Do ** 4 - Di ** 4)) / (32 * Do) - (d * (Do ** 3 - Di ** 3)) / (6 * Do),
};
