// Pipe coupler: joins two lengths of the same pipe end to end.
//
// It lives inside the pipe. A spigot goes into each end, and between them a
// collar a hair under the pipe's outside diameter takes the two ends square, so
// the joint is flush: the foam discs, drilled to the pipe, still slide over it.
//
//        ┌┐  ┌┐   spigot into the upper pipe, a lightening bore down from
//        ││  ││   its tip, ending flat
//        │└──┘│
//      ┌─┘    └─┐ collar, flush with the pipe; the bulkhead between the bores
//      └─┐ /\ ┌─┘
//        │/  \│
//        ││  ││   spigot into the lower pipe, tip on the bed; its bore ends
//        └┘  └┘   in a cone, so it prints with nothing to bridge
//
// With the bores blind it is also a bulkhead. Put the joint where the pipe has
// to be sealed anyway -- the top of the foam, on lake-1m -- and the coupler is
// the seal.

import { ringSection, glandRows } from '../src/oring.js';
import { spigot, pipeProfile, W, MIN_LAND, MIN_WALL } from '../src/spigot.js';
import { csg, lathe, toMesh } from '../src/csg.js';
import { pinHole, pinNotches, NOTCH } from '../src/pin.js';

export const PART = {
  id: 'coupler',
  title: 'Pipe coupler',
  file: 'pipe-coupler',
  blurb: 'Joins two lengths of pipe flush, and can be the seal.',
  mate: 'pipes',
};

export const GROUPS = [
  { id: 'collar', label: 'Collar', open: true,
    note: 'The collar is the only part of the coupler you can see from outside.' },
  { id: 'couplerBore', label: 'Lightening bores', open: false,
    note: 'Printed as it stands, the end of the lower bore is the one ceiling in the part.' },
];

export const PARAMS = [
  { key: 'collarWidth', label: 'Collar width', unit: 'mm', min: 2, max: 12, step: 0.5, def: 4, group: 'collar',
    help: 'The band of plastic between the two pipe ends. Both ends butt against it, so it is what sets the pipe length: add it to the two pieces you cut.' },
  { key: 'collarUnder', label: 'Collar under the pipe', unit: 'mm', min: 0, max: 1.5, step: 0.05, def: 0.2, group: 'collar',
    help: 'How much smaller the collar is than the pipe outside, on the diameter. A printed outside comes out a touch big, and a proud collar would stop the foam discs sliding over the joint.' },
  { key: 'cpTest', label: 'Test piece', unit: '', min: 0, max: 1, step: 1, def: 0, group: 'collar', bool: true,
    help: 'A short one, one ring each side, no pin, no bores. Proves the fit and that the collar is flush before you print the real one.' },

  { key: 'cpBore', label: 'Lightening bores', unit: 'mm', min: 0, max: 16, step: 0.5, def: 10, group: 'couplerBore',
    help: 'Diameter of a blind hole into each spigot from its tip, the same both sides. It saves a few grams and costs little strength. 0 leaves the coupler solid. It is held to leave 2 mm of wall under the groove floors.' },
  { key: 'cpBoreDepth', label: 'Bore depth', unit: 'mm', min: 0, max: 60, step: 0.5, def: 60, group: 'couplerBore',
    help: 'From each spigot tip to the deepest point of its bore. It never goes closer than 2 mm to the pin hole, or than half the bulkhead to the middle of the collar, whatever this says, so the coupler stays a seal: the readout gives the depth you actually got.' },
  { key: 'cpBoreEnd', label: 'Lower bore end slope', unit: '°', min: 0, max: 60, step: 5, def: 45, group: 'couplerBore',
    help: 'As it prints, the lower bore ends in a ceiling and the upper one in a floor. So the upper one always ends flat, and this is how the lower one ends. 45\u00b0 or more ends it in a cone that prints with nothing to bridge. 0 ends it flat, a bridge the width of the bore, for a little more weight saved. In between is a ceiling that is neither.' },
  { key: 'cpBulkhead', label: 'Bulkhead', unit: 'mm', min: 2, max: 20, step: 0.5, def: 4, group: 'couplerBore',
    help: 'The least solid material left between the two bores. The bores also stop short of the pin holes, which usually leaves more than this.' },
  { key: 'cpThrough', label: 'Bore right through', unit: '', min: 0, max: 1, step: 1, def: 0, group: 'couplerBore', bool: true,
    help: 'Only for a joint in the flooded part of the pipe, where the water has to reach past it. Through, the coupler is no longer a seal, and a pin hole would reach the bore.' },
];

const COLLAR_EDGE = 0.4;

export function build(P0) {
  const P = P0.cpTest ? { ...P0, spigotLen: 12, pipeRings: 1, pinDia: 0, cpBore: 0 } : P0;
  const warn = [], note = [];
  // The two spigots point opposite ways as printed, so each has its grooves'
  // 45° on its own upper side. That gives the coupler a right way up.
  const sp = spigot(P, true), spDown = spigot(P, false);
  warn.push(...sp.warn); note.push(...sp.note);
  const L = sp.L, Wc = P.collarWidth;
  const z0 = L, z1 = L + Wc, zc = L + Wc / 2, zTop = 2 * L + Wc;
  const Rc = (P.pipeOD - P.collarUnder) / 2;
  if (Rc < P.pipeID / 2 + 0.6)
    warn.push(`The collar is only ${(Rc - P.pipeID / 2).toFixed(2)} mm wider than the bore: the pipe ends have almost nothing to butt on.`);

  // -- outside, from the bottom tip up
  const pr = [];
  for (const [r, u] of [...spDown.pts].reverse()) pr.push([r, z0 - u]);
  pr.push([Rc - COLLAR_EDGE, z0], [Rc, z0 + COLLAR_EDGE], [Rc, z1 - COLLAR_EDGE], [Rc - COLLAR_EDGE, z1]);
  for (const [r, u] of sp.pts) pr.push([r, z1 + u]);

  // -- inside, from the top back down
  let rB = Math.min(P.cpBore / 2, sp.g.root / 2 - MIN_WALL);
  if (P.cpBore > 0 && P.cpBore / 2 > rB + 1e-9)
    warn.push(`The bore is held to ⌀${(2 * rB).toFixed(1)}, which leaves ${MIN_WALL} mm under the groove floors.`);
  let kind = rB > 0 ? (P.cpThrough ? 'through' : 'blind') : 'solid';
  // `top` and `bot` are the deepest each bore may reach: half the bulkhead
  // either side of the middle of the collar, and clear of its pin hole so the
  // hole never reaches the bore. They go no further than asked, so the two
  // are always the same depth. As printed the upper one ends in a floor, so it
  // ends flat; the lower one ends in a ceiling, a cone of the given slope.
  let top = zTop, bot = 0, coneH = 0;
  if (kind === 'blind') {
    const pinReach = sp.pin ? sp.pin.u + sp.pin.d / 2 + MIN_LAND : 0;
    top = Math.max(zc + P.cpBulkhead / 2, z1 + pinReach, zTop - P.cpBoreDepth);
    bot = zTop - top;
    if (bot < 3) {
      note.push('There is less than 3 mm of spigot for a bore behind the pins and bulkhead, or it was asked for less, so the coupler is solid.');
      kind = 'solid';
    }
    coneH = Math.min(rB * Math.tan((P.cpBoreEnd * Math.PI) / 180), bot);
    if (kind === 'blind' && P.cpBoreEnd > 0 && P.cpBoreEnd < 45)
      note.push(`A lower bore end sloped at ${P.cpBoreEnd}° is a ceiling that is neither a bridge nor self-supporting: 0 bridges it, 45 or more needs nothing.`);
  }
  if (kind === 'solid') pr.push([0, zTop], [0, 0]);
  else if (kind === 'through') pr.push([rB, zTop], [rB, 0]);
  else pr.push([rB, zTop], [rB, top], [0, top], [0, bot], [rB, bot - coneH], [rB, 0]);

  if (kind === 'through' && sp.pin)
    warn.push('A pin hole through the land would meet the through bore, and the bore is open to the pipe on both sides. Fine in the flooded part of the pipe; anywhere sealed, drop the pin or blank the bore.');

  // -- what it fits
  const rings = [
    ...spDown.ringsAt.map((u) => ringSection(sp.g).map(([r, z]) => [r, z0 - u + z])),
    ...sp.ringsAt.map((u) => ringSection(sp.g).map(([r, z]) => [r, z1 + u + z])),
  ];
  const mates = [
    { kind: 'pipe', profile: pipeProfile(P, z0, -1, L + 45) },
    { kind: 'pipe', profile: pipeProfile(P, z1, +1, L + 45) },
    ...rings.map((profile) => ({ kind: 'ring', profile })),
  ];

  const Wpipe = W.tube(P.pipeOD, P.pipeID);
  const hollow = kind === 'solid' ? 0 : 2 * rB;
  const sections = [
    { at: 'groove floor', w: W.tube(sp.g.root, hollow) },
    ...(sp.pin ? [{ at: 'pin hole', w: W.drilled(2 * sp.Rs, kind === 'through' ? hollow : 0, sp.pin.d) }] : []),
  ];
  const weakest = sections.reduce((a, b) => (b.w < a.w ? b : a));

  if (!sp.pin)
    note.push('No pins: only the rings’ grip holds the two pipes together, and the ballast hangs off this joint whenever the buoy is lifted.');
  if (kind === 'blind')
    note.push(`At the seal, the lower bore is a ${((Math.PI * rB * rB * (bot - coneH) + (Math.PI * rB * rB * coneH) / 3) / 1000).toFixed(1)} cm³ pocket that traps air under the bulkhead. Tiny, but it is lift the model does not have; a solid coupler traps none.`);
  if (P.cpTest)
    note.push('Test piece: one ring a side. Push two pipe offcuts on; they should go firmly by hand, seat on the collar, and the collar should not catch a fingernail run across the joint.');

  // The pin holes are printed, across x, and the collar is notched at both ends
  // of them: it is the one part of the coupler still in sight once the pipes are on.
  const pins = sp.pin ? [z0 - sp.pin.u, z1 + sp.pin.u] : [];
  let solid = null, volume = null;
  if (sp.pin) csg(() => {
    let m = lathe(pr);
    for (const z of pins) m = m.subtract(pinHole(sp.pin.d, z, Rc + 1));
    m = m.subtract(pinNotches(Rc, NOTCH, z0 - 0.5, z1 + 0.5));
    solid = toMesh(m);
    volume = m.volume();
  });

  const ends = P.cpBoreEnd > 0 ? `the upper ending flat, the lower in a ${P.cpBoreEnd}° cone` : 'both ending flat';
  const labels = {
    solid: 'solid: a bulkhead',
    blind: `blind ⌀${(2 * rB).toFixed(1)} × ${bot.toFixed(1)} deep each side, ${ends} · ${(top - bot).toFixed(1)} mm of bulkhead between them`,
    through: `⌀${(2 * rB).toFixed(1)} right through, not a seal`,
  };
  return {
    profile: pr, solid, volume, mates, warn, note,
    fitted: { flip: false },
    pins,
    name: `${PART.file}${P.cpTest ? '-test' : ''}-pipe${P.pipeOD}x${P.pipeID}`,
    rows: [
      ['Prints', 'one spigot on the bed, as the STL stands'
        + (kind !== 'blind' ? '' : P.cpBoreEnd >= 45 ? ' · lower bore end a cone, nothing to bridge'
          : P.cpBoreEnd > 0 ? ` · lower bore end a ${P.cpBoreEnd}° ceiling` : ` · lower bore end a ⌀${(2 * rB).toFixed(1)} bridge`)],
      ['Spigots', `⌀${(2 * sp.Rs).toFixed(2)}, ${L.toFixed(1)} into each pipe`],
      ['Rings', `${2 * sp.grooves.length} × ${sp.g.id} × ${sp.g.cs} mm`],
      ...glandRows(sp.g),
      ['Collar', `⌀${(2 * Rc).toFixed(2)} × ${Wc} mm, ${(P.collarUnder / 2).toFixed(2)} a side under the pipe`],
      ['Pins', sp.pin
        ? `⌀${sp.pin.d}, one each side, centred ${sp.pin.u} mm from the pipe end, the first groove ${(sp.grooves[0][0] - sp.pin.u - sp.pin.d / 2).toFixed(1)} past it · printed, the collar notched in line`
        : 'none'],
      ['Core', labels[kind]],
      ['Overall', `${zTop.toFixed(1)} mm long; the pipe grows by ${Wc} mm`],
      ['Weakest section', `${weakest.w.toFixed(0)} mm³ at the ${weakest.at} · the pipe’s own is ${Wpipe.toFixed(0)}`],
    ],
  };
}
