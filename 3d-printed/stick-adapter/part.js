// Stick adapter: caps the top of the pipe and holds the stick.
//
// Drawn as it sits in the buoy, which is also how it prints unless told
// otherwise, spigot on the bed:
//
//      ┌─┐  ┌─┐ mouth
//      │ │  │ │ socket for the stick, two rod rings
//      │ │  │ │
//      │ ──── │ bulkhead: it seals the pipe
//      └─┐  ┌─┘ shoulder: the pipe end sits under it, on a flat seat
//        │┌┐│   spigot into the pipe bore, two piston rings,
//        └┘└┘   and a lightening bore up from the tip on the bed
//
// The bulkhead is what keeps the lake out of the sealed pipe, so nothing that
// reaches the socket side -- the stick, rain, a wave over the top -- matters to
// the seal. Only the rings on the spigot and the solid metal behind them do.

import { gland, grooveCut, ringSection, glandRows } from '../src/oring.js';
import { spigot, pipeProfile, place, W, CORNER, MIN_LAND, MIN_WALL } from '../src/spigot.js';
import { csg, lathe, toMesh, halfTurn } from '../src/csg.js';
import * as ms from '../src/retainer.js';
import { pinHole, pinNotches, acrossY, NOTCH } from '../src/pin.js';

export const PART = {
  id: 'adapter',
  title: 'Stick adapter',
  file: 'stick-adapter',
  blurb: 'Seals the top of the pipe and holds the stick.',
  mate: 'pipe & stick',
};

export const GROUPS = [
  { id: 'stick', label: 'The stick', open: true,
    note: 'What the socket is built round. Measure the stick where it will sit, not just at its very end.' },
  { id: 'adapterBody', label: 'Body', open: false, note: '' },
  { id: 'adapterBore', label: 'Lightening bore', open: false,
    note: 'Printed as fitted, the end of the bore is the one ceiling in the part.' },
];

export const PARAMS = [
  { key: 'stickDia', label: 'Stick diameter', unit: 'mm', min: 15, max: 35, step: 0.01, def: 23.17, group: 'stick',
    help: 'Across the base of the stick. The stick rings are chosen for this number and seal on it, so measure it with calipers at a couple of points round it.' },
  { key: 'stickClear', label: 'Socket clearance', unit: 'mm', min: 0, max: 1, step: 0.05, def: 0.3, group: 'stick',
    help: 'How much wider the socket is than the stick, on the diameter. The rings do the holding; this is only so the stick goes in. Printed holes come out a little small, which this allows for.' },
  { key: 'socketDepth', label: 'Socket depth', unit: 'mm', min: 10, max: 80, step: 1, def: 30, group: 'stick',
    help: 'How far the stick goes in. Deeper holds it straighter against the camera’s leverage and weighs more; the two rings are spread to its ends either way. Keep it within the part of the stick that is truly round and straight.' },
  { key: 'stickRings', label: 'Rings on the stick', unit: '', min: 0, max: 3, step: 1, def: 2, group: 'stick',
    help: 'Two, one near the mouth and one near the bottom, is what stops the stick nodding in the socket. One is a pivot. None leaves a plain socket, for a stick that is glued in or held by the mast screw alone.' },

  { key: 'adWall', label: 'Wall behind the stick grooves', unit: 'mm', min: 1.2, max: 5, step: 0.1, def: 1.6, group: 'adapterBody',
    help: 'The thinnest the socket gets, measured outside a groove floor. It sets the outside diameter. Everything here is above the water, so every gram of it costs stability.' },
  { key: 'adBulkhead', label: 'Bulkhead', unit: 'mm', min: 2, max: 8, step: 0.5, def: 3, group: 'adapterBody',
    help: 'The least solid material between the socket and anything inside the pipe. It is the seal on the top of the pipe.' },
  { key: 'adPrintFitted', label: 'Print as fitted', unit: '', min: 0, max: 1, step: 1, def: 1, group: 'adapterBody', bool: true,
    help: 'Spigot on the bed and the socket opening upwards, the way the part sits in the buoy. The shoulder the pipe sits on then faces down: it keeps a flat seat for the pipe end, which prints as a short overhang (*Pipe seat*), and rises at 45\u00b0 from there to the outside. The grooves turn their 45\u00b0 side round to suit. Off prints it mouth-down instead, where the end of the socket is a bridge the width of the stick.' },

  { key: 'adSeat', label: 'Pipe seat', unit: 'mm', min: 0.4, max: 2, step: 0.05, def: 0.8, group: 'adapterBody',
    help: 'Printed as fitted, the flat ring the pipe end sits on is a ceiling: it reaches this far out from the spigot over air, and the shoulder rises at 45\u00b0 from there. Narrower prints cleaner; the pipe end bears on this much of its wall, from the inside. The pins take the loads, so the seat only has to stop the pipe. Keep the chamfer inside the pipe end well short of it.' },
  { key: 'adBore', label: 'Lightening bore', unit: 'mm', min: 0, max: 16, step: 0.5, def: 10, group: 'adapterBore',
    help: 'Diameter of a blind hole up the spigot from its tip, into the sealed pipe. It saves a few grams where they matter most and costs little strength. 0 leaves the spigot solid. It is held to leave 2 mm of wall under the groove floors.' },
  { key: 'adBoreDepth', label: 'Bore depth', unit: 'mm', min: 0, max: 60, step: 0.5, def: 60, group: 'adapterBore',
    help: 'From the spigot tip to the deepest point of the bore. It never goes closer than 2 mm to the pin hole, or than the bulkhead to the socket, whatever this says, so the hole can never reach the inside of the pipe: the readout gives the depth you actually got.' },
  { key: 'adBoreEnd', label: 'Bore end slope', unit: '°', min: 0, max: 60, step: 5, def: 45, group: 'adapterBore',
    help: 'How the bore ends. 0 ends it flat, which printed as fitted is a bridge the width of the bore. 45\u00b0 or more ends it in a cone that prints with nothing to bridge, for a little less weight saved. In between is a ceiling that is neither.' },
  { key: 'adTest', label: 'Test piece', unit: '', min: 0, max: 1, step: 1, def: 0, group: 'adapterBody', bool: true,
    help: 'A short one: one ring on the stick, one into the pipe, no pin, no bore. A few grams, and it proves both fits before you print the real one.' },
];

const MOUTH_IN = 1.0;          // 45° lead into the socket, and room for the first layer's squash
const EDGE = 0.6;              // outside edges
const MOUTH_LAND = 4, END_LAND = 3;
const VENT = 2;                // drilled, between the last stick ring and the floor
const NOTCH_LEN = 5;           // how far up the outside the pin's notches run from the pipe end

export function build(P0) {
  const P = P0.adTest
    ? { ...P0, socketDepth: 14, stickRings: 1, spigotLen: 12, pipeRings: 1, pinDia: 0, adBore: 0 }
    : P0;
  const warn = [], note = [];

  // Everything is laid out mouth-down, mouth at z = 0, and turned over at the
  // end if it is to print the other way up. `up` is what the grooves need to
  // know: which way along z is up on the bed.
  const flip = !!P.adPrintFitted, up = !flip;

  // -- the socket, mouth at z = 0
  const gs = gland({
    kind: 'rod', mate: P.stickDia, cs: P.csStick,
    squeeze: P.squeeze / 100, widthFactor: P.grooveWidth, overhang: P.grooveOverhang,
  });
  const Rb = (P.stickDia + P.stickClear) / 2;
  const n = P.stickRings;
  if (n) warn.push(...gs.warn);
  const needS = n ? MOUTH_LAND + n * gs.span + (n - 1) * MIN_LAND + END_LAND : 0;
  const D = Math.max(P.socketDepth, needS);
  if (D > P.socketDepth + 1e-9)
    warn.push(`The socket has been deepened from ${P.socketDepth} to ${D.toFixed(1)} mm to fit ${n} grooves.`);
  const sGrooves = n ? place(n, gs.span, MOUTH_LAND, D - END_LAND) : [];
  const sCuts = sGrooves.map(([z0]) => grooveCut(Rb, gs, z0, up));
  // Sized as if there were grooves even with none: the mast screw's window
  // and the mouth's chamfers need the wall.
  const Ro = Math.max(gs.root / 2 + P.adWall, P.pipeOD / 2 + 1);
  // If the stick's end is closed, the air under it has nowhere to go once the
  // first ring seals: the stick would have to squash it into the socket's end. A hole
  // below the last ring lets it out. It is on the socket side of the bulkhead,
  // where the lake is allowed anyway, so it costs the pipe seal nothing. With
  // no rings the air gets out round the stick, so there is nothing to drill.
  const ventZ = n ? (sGrooves[n - 1][1] + D) / 2 : null;

  // -- the mast screw, under the stick: the socket goes on down past where the
  // stick ends, by the height of the carriage the stick's end sits on
  const L = P.msOn ? ms.layout(P, { Rb, Ro }) : null;
  if (L) { warn.push(...L.warn); note.push(...L.note); }
  if (!n)
    note.push(L
      ? 'No rings on the stick: the mast screw holds it down, but nothing stops it nodding in the socket. Take the clearance down, or glue it.'
      : 'No rings on the stick: nothing holds it in but the socket’s clearance. Take the clearance down for a press fit, or glue it.');
  const F = D + (L ? L.Hc : 0);                   // the floor

  // -- the spigot, from the shoulder up
  const sp = spigot(P, up);
  warn.push(...sp.warn); note.push(...sp.note);
  const t = P.adBulkhead;
  // The socket ends flat at D, and the shoulder the pipe sits on overlaps it
  // (the socket is wider than the spigot), so the bulkhead is just the gap.
  const zSh = F + t;
  const zTop = zSh + sp.L;

  let rB = Math.min(P.adBore / 2, sp.g.root / 2 - MIN_WALL);
  if (P.adBore / 2 > rB + 1e-9 && P.adBore > 0)
    warn.push(`The lightening bore is held to ⌀${(2 * rB).toFixed(1)}, which leaves ${MIN_WALL} mm under the pipe groove floors.`);
  const pinTop = sp.pin ? zSh + sp.pin.u + sp.pin.d / 2 : -Infinity;
  // `deepest` is as far in as the bore may reach: `t` clear of the socket, and
  // clear of the pin hole so the hole never reaches the inside of the pipe. It
  // goes no further than asked, and ends flat or in a cone of the given slope.
  const deepest = Math.max(F + t, pinTop + MIN_LAND, zTop - P.adBoreDepth);
  if (rB > 0 && zTop - deepest < 3) {
    note.push('There is less than 3 mm of spigot for a lightening bore behind the pin and bulkhead, or it was asked for less, so the spigot is solid.');
    rB = 0;
  }
  const coneH = Math.min(rB * Math.tan((P.adBoreEnd * Math.PI) / 180), zTop - deepest);
  if (rB > 0 && flip && P.adBoreEnd > 0 && P.adBoreEnd < 45)
    note.push(`A bore end sloped at ${P.adBoreEnd}° is a ceiling that is neither a bridge nor self-supporting: 0 bridges it, 45 or more needs nothing.`);

  // -- the profile, anticlockwise from the middle of the socket's end
  const pr = [[0, F], [Rb, F]];
  for (const cut of [...sCuts].reverse()) pr.push(...[...cut.pts].reverse());   // walking down the socket
  pr.push([Rb, MOUTH_IN], [Rb + MOUTH_IN, 0], [Ro - EDGE, 0], [Ro, EDGE]);
  // Upside down the shoulder is a ceiling. The pipe end still needs a flat
  // ring to sit on, but only a narrow one, from the spigot out over the inside
  // of the pipe wall; past that it rises at 45°, clear of the rest of the pipe end.
  // The 45° runs down past the end of the socket, so where the socket is wider
  // than the pipe the flat has to reach further out to leave the socket a wall.
  const seat0 = sp.Rs + CORNER;
  const seatR = Math.min(Ro - EDGE, Math.max(Math.min(seat0 + P.adSeat, P.pipeOD / 2), Rb - t + P.adWall * Math.SQRT2));
  const bears = Math.min(seatR, P.pipeOD / 2) - seat0;            // of the pipe end, from the inside
  if (flip && seatR - seat0 > 2)
    warn.push(`The socket is so much wider than the pipe that, printed as fitted, the seat the pipe sits on is a ${(seatR - seat0).toFixed(1)} mm flat overhang. Print it mouth-down.`);
  else if (flip && seatR - seat0 > P.adSeat + 0.01)
    note.push(`The seat is held to ${(seatR - seat0).toFixed(2)} mm, to leave the socket its wall behind the 45° shoulder.`);
  if (flip) pr.push([Ro, zSh - (Ro - seatR)], [seatR, zSh]);
  else pr.push([Ro, zSh - EDGE], [Ro - EDGE, zSh]);
  for (const [r, u] of sp.pts) pr.push([r, zSh + u]);
  if (rB > 0) pr.push([rB, zTop], [rB, deepest + coneH], [0, deepest]);
  else pr.push([0, zTop]);

  // -- what it fits
  const rings = [
    ...sCuts.map((c) => ringSection(gs).map(([r, z]) => [r, z + c.mid])),
    ...sp.ringsAt.map((u) => ringSection(sp.g).map(([r, z]) => [r, z + zSh + u])),
  ];
  const stickR = P.stickDia / 2;
  const e = D - 0.05, hole = P.scThreadD / 2 + 0.05;    // just clear, so the preview does not flicker
  const mates = [
    { kind: 'pipe', profile: pipeProfile(P, zSh, +1, sp.L + 45) },
    { kind: 'stick', profile: L
      ? [[hole, e], [stickR - 0.6, e], [stickR, e - 0.6], [stickR, -45], [0, -45], [0, e - L.reach - 1], [hole, e - L.reach - 1]]
      : [[0, e], [stickR - 0.6, e], [stickR, e - 0.6], [stickR, -45], [0, -45]] },
    ...rings.map((profile) => ({ kind: 'ring', profile })),
  ];

  // -- the numbers
  const Wpipe = W.tube(P.pipeOD, P.pipeID);
  const sections = [
    { at: 'pipe groove floor', w: W.tube(sp.g.root, 2 * rB) },
    ...(sp.pin ? [{ at: 'pin hole', w: W.drilled(2 * sp.Rs, 0, sp.pin.d) }] : []),
  ];
  const weakest = sections.reduce((a, b) => (b.w < a.w ? b : a));
  if (!sp.pin)
    note.push('No pin: only the rings’ grip holds the pipe on. Lift the buoy by the pipe, never by the stick or the camera.');
  if (P.adTest)
    note.push('Test piece: one ring each way. Push it onto the stick and into a pipe offcut; if both go in firmly by hand and it will not twist loose, the full part will fit.');

  // turned over for the bed: z -> zTop - z
  const turn = (pts) => (flip ? pts.map(([r, z]) => [r, zTop - z]) : pts);
  const pins = sp.pin ? [zSh + sp.pin.u] : [];

  // The window, the ridge and the carriage are not turned, so with the screw
  // the part is a solid built by booleans. The retainer's frame has the floor at
  // z = 0 and the mouth up; this puts it where the floor is on the bed.
  // The pin hole is printed too, across y, clear of the window on -x, with a
  // notch either end on the outside just past the pipe end, to drill to.
  let solid = null, volume = null;
  const extra = [];
  if (L || sp.pin) csg(() => {
    const at = (m) => (flip ? m.translate([0, 0, zTop - F]) : halfTurn(m, F));
    let m = L ? ms.intoAdapter(lathe(turn(pr)), L, { Rb, Ro }, at) : lathe(turn(pr));
    if (sp.pin) {
      const seat = flip ? zTop - zSh : zSh, away = flip ? -1 : 1;   // the pipe end, and which way the mouth is
      const [z0, z1] = [seat - away * 0.2, seat - away * NOTCH_LEN].sort((a, b) => a - b);
      m = m.subtract(acrossY(pinHole(sp.pin.d, flip ? zTop - pins[0] : pins[0], Ro + 1)))
        .subtract(acrossY(pinNotches(Ro, NOTCH, z0, z1)));
    }
    solid = toMesh(m);
    volume = m.volume();
    if (L) extra.push({ kind: 'carriage', mesh: toMesh(at(ms.carriage(L, { Rb, Ro }))), slide: [flip ? -24 : 24, 0, 0] },
      { kind: 'screw', mesh: toMesh(at(ms.screw(P))) });
  });

  return {
    profile: turn(pr), solid, volume, warn, note,
    mates: [...mates.map((m) => ({ ...m, profile: turn(m.profile) })), ...extra],
    // for the mast screw tab: where the floor is, and which way the mouth faces
    ms: L && { L, Rb, Ro, t, zFloor: flip ? zTop - F : F, mouthUp: flip },
    fitted: { flip: !flip },          // upside down on the bed is the right way up in the buoy
    pins: flip ? pins.map((z) => zTop - z) : pins,
    name: `${PART.file}${P.adTest ? '-test' : ''}${flip ? '' : '-mouth-down'}-stick${P.stickDia}-pipe${P.pipeID}`,
    rows: [
      ['Prints', (flip
        ? `spigot on the bed · pipe seat a ${(seatR - seat0).toFixed(2)} mm flat overhang`
          + (rB <= 0 ? '' : P.adBoreEnd >= 45 ? ' · bore end a cone, nothing to bridge'
            : P.adBoreEnd > 0 ? ` · bore end a ${P.adBoreEnd}° ceiling` : ` · bore end a ⌀${(2 * rB).toFixed(1)} bridge`)
        : `mouth on the bed, spigot up · socket end a ⌀${(2 * Rb).toFixed(1)} bridge`)
        + (L ? (flip ? ` · screw window top a ${(2 * (L.gap - L.c)).toFixed(1)} mm bridge, 45° either side`
          : ` · screw window's floor a ${P.crWidth} mm bridge`) : '')],
      ['Stick socket', `⌀${(2 * Rb).toFixed(2)} bore, ${D.toFixed(1)} deep` + (L ? `, then ${L.Hc.toFixed(2)} more to the floor` : '')],
      ['Stick rings', n ? `${n} × ${gs.id} × ${gs.cs} mm` : 'none: a plain socket'],
      ...(n ? glandRows(gs, 'the stick') : []),
      ['Spigot into the pipe', `⌀${(2 * sp.Rs).toFixed(2)}, ${sp.L.toFixed(1)} long`],
      ['  pipe seat', flip
        ? `the pipe end sits on ${bears.toFixed(2)} of its ${((P.pipeOD - P.pipeID) / 2).toFixed(2)} mm wall, from ${(seat0 - P.pipeID / 2).toFixed(2)} in from the bore · the shoulder clears the rest at 45°`
        : `flat, across the whole pipe wall`],
      ['Pipe rings', `${sp.grooves.length} × ${sp.g.id} × ${sp.g.cs} mm`],
      ...glandRows(sp.g),
      ['Pin', sp.pin
        ? `⌀${sp.pin.d} printed through the spigot, centred ${sp.pin.u} mm from the pipe end, the first groove ${(sp.grooves[0][0] - sp.pin.u - sp.pin.d / 2).toFixed(1)} past it · notched outside, both ends`
        : 'none'],
      ['Mast screw', L
        ? `under a carriage held down by 45° wedges on the socket walls, in through a window · see the Mast screw tab`
        : n ? 'none: the stick is held by its rings alone' : 'none'],
      ['Air vent', n ? `⌀${VENT} drilled through the wall, ${ventZ.toFixed(1)} mm in from the mouth` : 'none: nothing seals the stick, so the air gets out round it'],
      ['Outside', `⌀${(2 * Ro).toFixed(1)} × ${zTop.toFixed(1)} mm tall`],
      ['Bulkhead', `${t} mm, flat both sides`],
      ['Lightening bore', rB > 0
        ? `⌀${(2 * rB).toFixed(1)} × ${(zTop - deepest).toFixed(1)} deep, ${P.adBoreEnd > 0 ? `ends in a ${P.adBoreEnd}° cone` : 'ends flat'}`
        : 'none'],
      ['Weakest section', `${weakest.w.toFixed(0)} mm³ at the ${weakest.at} · the pipe’s own is ${Wpipe.toFixed(0)}`],
    ],
  };
}
