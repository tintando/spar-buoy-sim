// Mast screw: what holds the mast down. The screw stands head down on the
// floor of the stick adapter's socket and the mast screws onto its thread. A
// ridge on the floor keys the cut under the head, and a carriage slid in from
// the side through a window in the socket wall traps the head.
//
// The part this tab prints is the carriage. The window and the ridge are cut
// into the stick adapter itself, from the same numbers. See src/retainer.js.

import * as adapter from '../stick-adapter/part.js';
import * as ms from '../src/retainer.js';
import { csg, box, toMesh, fromMesh, halfTurn } from '../src/csg.js';

export const PART = {
  id: 'retainer',
  title: 'Mast screw',
  file: 'mast-screw',
  stl: 'mast-screw-carriage',
  blurb: 'Holds the screw the mast screws onto. A ridge on the socket floor stops it turning; a carriage slid in from the side stops it lifting.',
  mate: 'adapter, screw & mast',
  pose: 'fitted',
  color: 'carriage',
};

export const GROUPS = [
  { id: 'msScrew', label: 'The screw', open: true,
    note: 'Measured off the screw. It stands head down, the cut under the head across the ridge.' },
  { id: 'msFit', label: 'Ridge and carriage', open: true, note: '' },
  { id: 'msHold', label: 'Keeping the carriage in', open: false,
    note: 'The wedges and the window take the screw’s pull, so whatever keeps the carriage in only has to stop it sliding back out.' },
];

export const PARAMS = [
  { key: 'scHeadD', label: 'Head diameter', unit: 'mm', min: 6, max: 20, step: 0.05, def: 14.4, group: 'msScrew' },
  { key: 'scHeadH', label: 'Head thickness', unit: 'mm', min: 1, max: 8, step: 0.05, def: 3, group: 'msScrew' },
  { key: 'scShaftD', label: 'Shaft diameter', unit: 'mm', min: 2, max: 10, step: 0.05, def: 4, group: 'msScrew',
    help: 'The plain part between the head and the thread, where the carriage’s slot goes round it.' },
  { key: 'scShaftH', label: 'Shaft length', unit: 'mm', min: 2, max: 20, step: 0.01, def: 6.28, group: 'msScrew',
    help: 'Head to thread. The carriage has to fit under the thread to slide in, so this is the most the arm and the gap over the head can add up to.' },
  { key: 'scThreadD', label: 'Thread diameter', unit: 'mm', min: 3, max: 12, step: 0.01, def: 6.28, group: 'msScrew' },
  { key: 'scThreadH', label: 'Thread length', unit: 'mm', min: 2, max: 20, step: 0.01, def: 4.73, group: 'msScrew' },
  { key: 'scCutW', label: 'Cut width', unit: 'mm', min: 0.5, max: 5, step: 0.05, def: 2, group: 'msScrew',
    help: 'The slot across the underside of the head. The ridge on the floor sits in it.' },
  { key: 'scCutDepth', label: 'Cut depth', unit: 'mm', min: 0.3, max: 3, step: 0.01, def: 1.09, group: 'msScrew' },

  { key: 'msOn', label: 'Build it into the stick adapter', unit: '', min: 0, max: 1, step: 1, def: 1, group: 'msFit', bool: true,
    help: 'The adapter gets the ridge, the window and a deeper socket: the stick still goes in as far as its own socket depth says, and sits on the carriage. Off leaves the adapter as it was, held by the rings alone.' },
  { key: 'rgClear', label: 'Ridge clearance', unit: 'mm', min: 0, max: 0.6, step: 0.05, def: 0.2, group: 'msFit',
    help: 'Taken off the ridge’s width and height, so the head drops onto it.' },
  { key: 'crHeadGap', label: 'Gap over the head', unit: 'mm', min: 0.1, max: 1, step: 0.05, def: 0.3, group: 'msFit',
    help: 'Between the head and the underside of the arm. It is how far the screw can lift, so it has to be less than the ridge is tall.' },
  { key: 'crArm', label: 'Arm thickness', unit: 'mm', min: 1, max: 6, step: 0.1, def: 3, group: 'msFit',
    help: 'The fork over the head. The mast’s end sits on top of it.' },
  { key: 'crWidth', label: 'Window width', unit: 'mm', min: 6, max: 22, step: 0.5, def: 16, group: 'msFit',
    help: 'Across the window in the socket wall at the floor, and so the carriage’s width, less the clearance. Its prongs cover the head out to half of it, and the wedges reach over it by how much wider it is than the gap between them.' },
  { key: 'crGap', label: 'Gap between the wedges', unit: 'mm', min: 4, max: 20, step: 0.1, def: 10.6, group: 'msFit',
    help: 'A 45° wedge runs along each socket wall and hangs over the carriage’s 45° top edges, so the walls hold the carriage down either side of the screw. This is how far apart their tips are: the narrowest the socket gets above the head. The screw has to go down through it, tilted; it can be narrower than the head, because under the wedges the socket opens out to the window’s width again.' },
  { key: 'crClear', label: 'Carriage clearance', unit: 'mm', min: 0, max: 0.5, step: 0.05, def: 0.2, group: 'msFit',
    help: 'A side, between the carriage and the window, the wedges and the socket bore. On the 45° it is measured square to the face.' },
  { key: 'crSlotClear', label: 'Slot clearance', unit: 'mm', min: 0, max: 1, step: 0.05, def: 0.4, group: 'msFit',
    help: 'How much wider the fork’s slot is than the shaft.' },
  { key: 'crHeadRoom', label: 'Room round the head', unit: 'mm', min: 0.2, max: 2, step: 0.1, def: 0.5, group: 'msFit',
    help: 'Between the head’s rim and the carriage’s foot.' },

  { key: 'crDimple', label: 'Dimple height', unit: 'mm', min: 0, max: 0.8, step: 0.05, def: 0.4, group: 'msHold',
    help: 'A bump on each side of the carriage that snaps into a pocket in the side of the window. It stands this far proud of the carriage side, so it has to ride over the clearance and then this much more of the window wall going in. 0 leaves it plain: glue it.' },
  { key: 'crDimpleD', label: 'Dimple diameter', unit: 'mm', min: 1, max: 5, step: 0.1, def: 2.4, group: 'msHold',
    help: 'Across the bump where it meets the carriage. It sits halfway through the wall beside the window, which is only about 4 mm long there.' },
];

export function build(P0) {
  const P = { ...P0, msOn: 1 };
  const a = adapter.build(P);
  const { L, Rb, Ro, t, zFloor, mouthUp } = a.ms;
  const warn = [...L.warn], note = [...L.note];
  if (!P0.msOn)
    warn.unshift('Turned off: the stick adapter prints without the window and the ridge. This is only a preview.');

  // Built in the retainer's frame (floor at z = 0, mouth up) and printed upside
  // down, the face the mast sits on, on the bed. Half a turn about y puts it
  // there; as fitted, the preview turns it back.
  const bed = (m) => halfTurn(m, L.Hc);
  const res = csg(() => {
    const here = (m) => (mouthUp ? m.translate([0, 0, -zFloor]) : halfTurn(m, zFloor));
    const near = box(-Ro - 3, Ro + 3, -Ro - 3, Ro + 3, -t - 3, L.Hc + 12);
    const car = bed(ms.carriage(L, { Rb, Ro }));
    return {
      part: toMesh(car), volume: car.volume(),
      adapter: toMesh(bed(here(fromMesh(a.solid)).intersect(near))),
      screw: toMesh(bed(ms.screw(P))),
    };
  });

  // the mast, just clear of the carriage and the thread so the preview does not flicker
  const stickR = P.stickDia / 2, thR = P.scThreadD / 2 + 0.05, end = L.Hc + 0.05;
  const stick = [[thR, end], [stickR - 0.6, end], [stickR, end + 0.6], [stickR, end + 12], [0, end + 12],
    [0, L.top + 1], [thR, L.top + 1]].map(([r, z]) => [r, L.Hc - z]);

  return {
    solid: res.part, volume: res.volume, warn, note,
    mates: [
      { kind: 'adapter', mesh: res.adapter },
      { kind: 'screw', mesh: res.screw },
      { kind: 'stick', profile: stick },
    ],
    focus: true,                     // mates only as fitted, and frame the lot
    fitted: { flip: true },
    slide: [24, 0, 0],               // "carriage out", on the bed's x
    name: `mast-screw-carriage-w${P.crWidth}-arm${P.crArm}`,
    rows: [
      ['Prints', 'upside down, the face the mast sits on, on the bed: its 45° edges are the only faces that lean out'],
      ...ms.rows(P, L),
      ['In the adapter', P0.msOn ? `socket ${L.Hc.toFixed(2)} mm deeper, wedges along its walls, window, ridge, pockets for the dimples` : 'turned off'],
    ],
  };
}
