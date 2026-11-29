// Foam stop: keeps the foam discs from sliding up the pipe.
//
// The discs are drilled to the pipe and float, so under water they push up the
// pipe with all their lift. This is a sleeve that slides over the pipe and is
// held by the coupler's lower pin, drilled through sleeve, pipe and spigot
// together. Below the pin it opens out in a low curve into a wide flat ring, and
// the top disc pushes up on the whole of that ring. The stop stays below the
// collar, so the upper pin is free to be anything.
//
//              ║   ║       the joint, just above the stop
//
//            ┌┐   ┌┐
//            ││() ││     lower pin, through the sleeve and the pipe
//        ___╱│    │╲___   the flare, curving out
//     │_____│     │_____│   flat ring, on the foam
//    ═══════════════════════  top of the foam
//
// It prints as it is fitted, the ring on the bed: every face from there up leans
// in, and the pin hole is a teardrop.

import * as coupler from '../pipe-coupler/part.js';
import { csg, lathe, cyl, toMesh } from '../src/csg.js';
import { pinHole } from '../src/pin.js';

export const PART = {
  id: 'foam',
  title: 'Foam stop',
  file: 'foam-stop',
  blurb: 'Pinned to the pipe with the coupler’s lower pin, it opens out into a wide, low, flat ring that the top foam disc pushes up against.',
  mate: 'coupler, pipe & foam',
  pose: 'fitted',
};

// lake-1m, from spar/presets.py: five 149 × 30 mm XPS discs whose top is 48.0 cm
// up a 125.4 cm pipe. Their lift is (998 - 35) kg/m³ × 2.54 L × g = 24.0 N.
const FOAM_D = 149, FOAM_TOP = 480, PIPE_LEN = 1254, DISC_H = 30;
const WATER = 0.998;           // g/cm³
const GRAMS_PER_CM = 4.9;      // the sealed pipe's waterplane, 4.9 cm²
const EDGE = 0.5;              // 45° off every edge that slides over something
export const LAND = 1;                // sleeve between the top of the flare and the pin hole

export const GROUPS = [
  { id: 'fsShape', label: 'Foam stop', open: true,
    note: 'Its pin is the coupler’s lower one, so the foam ends up just below the joint: the readout says where to cut the pipe for that.' },
];

export const PARAMS = [
  { key: 'fsContact', label: 'Ring diameter', unit: 'mm', min: 30, max: 140, step: 1, def: 70, group: 'fsShape',
    help: 'Across the flat ring the top disc pushes on. It is flat right in to the bore, so the foam bears on the whole annulus. Wider spreads the lift and keeps the disc square. Every 5 mm wider is about 2 g more, though only half a gram of that is left under water.' },
  { key: 'fsRim', label: 'Ring thickness', unit: 'mm', min: 1.5, max: 6, step: 0.1, def: 2, group: 'fsShape',
    help: 'At the outside edge, where the flare has run out. The lift is spread thin, so this is about stiffness and a clean edge, not strength.' },
  { key: 'fsFlare', label: 'Flare height', unit: 'mm', min: 2, max: 40, step: 0.5, def: 6, group: 'fsShape',
    help: 'How far up the sleeve the curve from the ring reaches. Taller is stiffer, and puts the pin, and so the joint, that much further above the foam: every millimetre here floods 0.4 g more of the bore.' },
  { key: 'fsWall', label: 'Sleeve wall', unit: 'mm', min: 1.5, max: 5, step: 0.1, def: 2.5, group: 'fsShape',
    help: 'Round the pipe. The pin hole goes through it, and the pin ends flush with it.' },
  { key: 'fsAbove', label: 'Sleeve past the pin', unit: 'mm', min: 1, max: 12, step: 0.5, def: 5.5, group: 'fsShape',
    help: 'Plastic above the pin hole. The foam pushes the stop up onto the pin, so this is what the pin would tear out through. Keep a pin diameter or more.' },
  { key: 'fsClear', label: 'Clearance on the pipe', unit: 'mm', min: 0.1, max: 1.5, step: 0.05, def: 0.4, group: 'fsShape',
    help: 'On the diameter. It has to slide over the pipe and the coupler’s collar; the pin, not the fit, holds it.' },
  { key: 'fsLift', label: 'Foam lift', unit: 'N', min: 1, max: 100, step: 0.5, def: 24, group: 'fsShape',
    help: 'Only for the readout. Five 149 × 30 mm XPS discs under water lift 24 N, all of it onto this ring. Waves add to it a little, briefly.' },
];

/** The (r, z) profile, the foam's top at z = 0, and where the pin goes. */
export function layout(P) {
  const Rb = (P.pipeOD + P.fsClear) / 2, Rs = Rb + P.fsWall, Rf = P.fsContact / 2;
  const e = P.fsRim, rh = P.pinDia / 2;
  const a = Math.max(0, Rf - Rs), b = P.fsFlare;
  const zFlare = e + b;
  const zPin = zFlare + LAND + rh;
  const zTop = zPin + rh + P.fsAbove;
  const ch = Math.min(EDGE, e / 2, P.fsWall / 2);
  const pr = [[Rb + ch, 0], [Rf - ch, 0], [Rf, ch], [Rf, e]];
  // the flare: a quarter ellipse, level with the ring at its edge and upright
  // where it meets the sleeve, so it leans in all the way up
  const N = 24;
  for (let i = 1; i < N; i++) {
    const f = (i / N) * (Math.PI / 2);
    pr.push([Rs + a - a * Math.sin(f), e + b - b * Math.cos(f)]);
  }
  pr.push([Rs, zFlare], [Rs, zTop - ch], [Rs - ch, zTop], [Rb + ch, zTop], [Rb, zTop - ch], [Rb, ch]);
  return { Rb, Rs, Rf, e, a, b, rh, zFlare, zPin, zTop, pr };
}

export function build(P) {
  const warn = [], note = [];
  const G = layout(P);
  const { Rb, Rs, Rf, zPin, zTop } = G;

  if (!P.pinDia)
    warn.push('No pin: nothing holds the stop down, and the foam will push it up the pipe. It is held by the coupler’s lower pin and nothing else.');
  if (Rf < Rs + 3)
    warn.push(`The ring is only ${(Rf - Rs).toFixed(1)} mm wider than the sleeve: it hardly opens out, and the foam bears on a narrow edge.`);
  if (P.pinDia && P.fsAbove < P.pinDia)
    warn.push(`Only ${P.fsAbove} mm of sleeve above the pin hole. The foam pushes the stop up onto the pin, so keep at least the pin’s ${P.pinDia} mm.`);
  if (P.fsRim < 1.6 && Rf - Rs > 15)
    note.push('A thin ring this wide flexes at its edge: the disc then bears on the inside of the ring more than the outside.');

  // -- where it puts the joint: the lower pin is pinFromEnd below the lower pipe's end
  const c = coupler.build({ ...P, cpTest: 0 });
  const zJoint = zPin + P.pinFromEnd;                   // the lower pipe's end, under the collar
  const dz = zJoint - c.mates[0].profile[0][1];         // the lower pipe starts at the collar's foot
  const lower = FOAM_TOP + zJoint, upper = PIPE_LEN - P.collarWidth - lower;
  const zUpperPin = c.pins.length ? c.pins[1] + dz : null;
  if (zUpperPin != null && zTop > zUpperPin - P.pinDia / 2 - 1)
    warn.push(`The sleeve reaches past the coupler’s upper pin hole. Shorten it, or the upper pin has to go through the stop as well.`);

  // -- the solid: turned, and the pin hole cut across it
  const res = csg(() => {
    const m = P.pinDia ? lathe(G.pr).subtract(pinHole(P.pinDia, zPin, Rs + 1)) : lathe(G.pr);
    return { solid: toMesh(m), volume: m.volume() };
  });

  // -- what it fits: the coupler where the pin puts it, its pipes and rings, the top disc
  const shift = (pts) => pts.map(([r, z]) => [r, z + dz]);
  const pinMesh = (z, half) => csg(() => toMesh(cyl(P.pinDia / 2 - 0.02, -half, half, 48).rotate([0, 90, 0]).translate([0, 0, z])));
  const mates = [
    c.solid
      ? { kind: 'coupler', mesh: { positions: c.solid.positions.map((v, i) => (i % 3 === 2 ? v + dz : v)), indices: c.solid.indices } }
      : { kind: 'coupler', profile: shift(c.profile) },
    ...c.mates.map((m) => ({ ...m, profile: shift(m.profile), mate: true })),
    { kind: 'foam', profile: [[P.pipeOD / 2, -DISC_H], [FOAM_D / 2, -DISC_H], [FOAM_D / 2, -0.05], [P.pipeOD / 2, -0.05]] },
    ...(P.pinDia ? [{ kind: 'pin', mesh: pinMesh(zPin, Rs - 0.05) }] : []),
    ...(zUpperPin != null ? [{ kind: 'pin', mesh: pinMesh(zUpperPin, P.pipeOD / 2 - 0.05) }] : []),
  ];

  // -- the numbers
  const area = (Math.PI * (Rf ** 2 - Rb ** 2)) / 100;            // cm²
  const kPa = (P.fsLift / (area * 100)) * 1000;
  const vol = res.volume / 1000;
  const wet = vol * (P.density - WATER);                           // its weight under water, g
  // with the collar centred on the foam's top, as the coupler README has it,
  // the bore was sealed from there; now it is sealed from the collar up
  const flooded = Math.max(0, zJoint + P.collarWidth / 2);
  const lost = (Math.PI * (P.pipeID / 2) ** 2 * flooded) / 1000;   // g of lift, the joint moved up the bore
  const tearArea = 4 * P.fsAbove * P.fsWall;                       // two walls, two shear planes each

  return {
    profile: G.pr, solid: res.solid, volume: res.volume, warn, note, mates,
    fitted: { flip: false },
    name: `${PART.file}-d${P.fsContact}-pipe${P.pipeOD}`,
    rows: [
      ['Prints', 'as fitted, the ring on the bed · every face above leans in · the pin hole a teardrop'],
      ['Ring on the foam', `⌀${P.fsContact} flat to the bore, ${area.toFixed(1)} cm² · ${kPa.toFixed(1)} kPa under ${P.fsLift} N (XPS takes 200 or more)`],
      ['Flare', `${P.fsRim} thick at the edge, curving up ${P.fsFlare} mm to the sleeve`],
      ['Sleeve', `⌀${(2 * Rb).toFixed(2)} bore, ${(P.fsClear / 2).toFixed(2)} a side on the pipe · ⌀${(2 * Rs).toFixed(1)} outside`],
      ['Pin', P.pinDia
        ? `⌀${P.pinDia}, ${zPin.toFixed(1)} above the foam, ${(2 * Rs).toFixed(1)} long, flush both sides`
        : 'none'],
      ...(P.pinDia ? [['  tear-out', `${tearArea.toFixed(0)} mm² of plastic above the hole · ${(P.fsLift / tearArea).toFixed(2)} MPa`]] : []),
      ['Overall', `⌀${P.fsContact} × ${zTop.toFixed(1)} mm`],
      ['Joint', `lower pipe end ${zJoint.toFixed(1)} above the foam · cut the lower pipe ${(lower / 10).toFixed(1)} cm, the upper ${(upper / 10).toFixed(1)} cm`],
      ['  to drill', zTop <= zJoint
        ? `push the stop up until its top is ${(zJoint - zTop).toFixed(1)} below the joint, drill through its hole`
        : `mark the pipe ${(zTop - zJoint).toFixed(1)} above the joint, bring the stop’s top to it, drill through its hole`],
      ['Under water', `weighs ${wet.toFixed(1)} g, and the joint ${flooded.toFixed(1)} mm higher floods ${lost.toFixed(1)} g of bore · about ${((wet + lost) / GRAMS_PER_CM).toFixed(1)} cm more draft`],
    ],
  };
}
