// The parts, and every number that shapes them. The UI is generated from these
// lists, so adding a knob to a part's PARAMS is all it takes to expose it.
//
// The pipe and the o-ring rules are shared: both parts push the same spigot into
// the same pipe, so a measurement entered once holds for both.

import * as adapter from '../stick-adapter/part.js';
import * as coupler from '../pipe-coupler/part.js';
import * as retainer from '../mast-screw/part.js';
import * as foam from '../foam-stop/part.js';

export const PARTS = [adapter, coupler, retainer, foam];

const SHARED_GROUPS = [
  { id: 'pipe', label: 'Into the pipe', open: true,
    note: 'The PVC pipe, and the spigot both parts push into it. Shared by both parts.' },
  { id: 'oring', label: 'O-rings', open: false,
    note: 'Metric rings, whole-mm inside diameters. The ring for each groove is picked from the numbers above.' },
  { id: 'print', label: 'Material', open: false, note: '' },
];

const SHARED_PARAMS = [
  { key: 'pipeOD', label: 'Pipe outside', unit: 'mm', min: 16, max: 50, step: 0.05, def: 25, group: 'pipe',
    help: 'Sets the coupler’s collar, which stays just under it, and the least the adapter’s shoulder must cover.' },
  { key: 'pipeID', label: 'Pipe bore', unit: 'mm', min: 12, max: 46, step: 0.05, def: 22, group: 'pipe',
    help: 'The number the pipe rings seal on. Measure it with the inside jaws at a few places round a cut end and use the average.' },
  { key: 'pipeClear', label: 'Spigot clearance', unit: 'mm', min: 0, max: 1, step: 0.05, def: 0.3, group: 'pipe',
    help: 'How much smaller the spigot is than the bore, on the diameter. The rings seal and hold; this is only so it slides in and so a slightly fat print still fits.' },
  { key: 'spigotLen', label: 'Spigot length', unit: 'mm', min: 12, max: 80, step: 1, def: 28, group: 'pipe',
    help: 'How far each spigot goes into the pipe. Longer is stiffer against bending and spreads the rings further apart.' },
  { key: 'pipeRings', label: 'Rings into the pipe', unit: '', min: 1, max: 3, step: 1, def: 2, group: 'pipe',
    help: 'Per spigot. Two is a seal with a spare, and holds the joint straight.' },
  { key: 'pinDia', label: 'Pin diameter', unit: 'mm', min: 0, max: 8, step: 0.5, def: 5.5, group: 'pipe',
    help: 'A cross pin through pipe and spigot. The hole is printed through the spigot, a teardrop so it needs no support, in a solid land clear of the rings and the bores, and notched outside so you can find it through the pipe. The foam stop’s hole is the same size. 0 leaves no land and relies on the rings’ grip alone.' },
  { key: 'pinFromEnd', label: 'Pin from the pipe end', unit: 'mm', min: 3, max: 20, step: 0.5, def: 8.5, group: 'pipe',
    help: 'Centre of the pin hole, measured from the pipe end. The PVC in front of the hole is what takes the pull, so keep at least a pin diameter of it.' },
  { key: 'pinToRing', label: 'Pin to first ring', unit: 'mm', min: 1, max: 20, step: 0.5, def: 2, group: 'pipe',
    help: 'Solid spigot between the edge of the pin hole and the first groove. The other rings spread over the rest of the spigot, closer together as this grows; once they are down to 2 mm apart the spigot gets longer, and the readout says so. Has no effect without a pin.' },

  { key: 'csPipe', label: 'Section, pipe rings', unit: 'mm', min: 1.5, max: 3, step: 0.5, def: 2, group: 'oring',
    help: 'Cross-section of the rings on the spigot. Thicker forgives a less accurate print; thinner leaves more of the spigot under the groove.' },
  { key: 'csStick', label: 'Section, stick rings', unit: 'mm', min: 1.5, max: 3, step: 0.5, def: 2, group: 'oring', parts: ['adapter'],
    help: 'Cross-section of the rings in the stick socket. Every 0.5 mm here adds a millimetre to the adapter’s outside diameter.' },
  { key: 'squeeze', label: 'Squeeze', unit: '%', min: 10, max: 30, step: 1, def: 20, group: 'oring',
    help: 'How much of the ring’s section the groove takes away. 15–25 % is the static-seal range; 20 leaves room either side for a print that is a tenth out.' },
  { key: 'grooveWidth', label: 'Groove width', unit: '× cs', min: 1.1, max: 1.8, step: 0.05, def: 1.4, group: 'oring',
    help: 'As a multiple of the ring section. The ring needs room to spread as it is squashed and to swell a little in water: aim for the groove 65–80 % full.' },

  { key: 'grooveOverhang', label: 'Groove overhang', unit: 'mm', min: 0, max: 3, step: 0.1, def: 0.5, group: 'oring',
    help: 'The parts print upright, so the upper side of every groove is a shelf over air, as deep as the groove (about 1.6 mm). This is how much of it stays flat; the rest rises at 45\u00b0 and prints clean. 0 is all 45\u00b0; the groove depth or more leaves it square. The ring sits on the floor either way. The 45\u00b0 makes the groove roomier, so it is less full.' },

  { key: 'density', label: 'Density', unit: 'g/cm³', min: 0.9, max: 1.6, step: 0.01, def: 1.27, group: 'print',
    help: 'For the mass in the readout, at 100 % infill. PETG 1.27, PCTG 1.23, ASA 1.07, PLA 1.24.' },
];

// The pipe and the o-rings are the two turned parts' business; the mast screw
// tab has no pipe in it. The foam stop goes on the pipe and takes the coupler's
// pin, so it shows the pipe too, but has no rings of its own.
const ON = { pipe: ['adapter', 'coupler', 'foam'], oring: ['adapter', 'coupler'] };
const turned = (x) => (!x.parts && ON[x.group ?? x.id] ? { ...x, parts: ON[x.group ?? x.id] } : x);

export const GROUPS = [
  ...PARTS.flatMap((p) => p.GROUPS.map((g) => ({ ...g, parts: [p.PART.id] }))),
  ...SHARED_GROUPS.map(turned),
];
export const PARAMS = [
  ...PARTS.flatMap((p) => p.PARAMS.map((d) => ({ ...d, parts: [p.PART.id] }))),
  ...SHARED_PARAMS.map(turned),
];
export const DEFAULTS = Object.fromEntries(PARAMS.map((d) => [d.key, d.def]));

export const shows = (item, partId) => !item.parts || item.parts.includes(partId);

export function sanitise(p) {
  const out = { ...DEFAULTS };
  for (const d of PARAMS) {
    const v = Number(p?.[d.key]);
    if (Number.isFinite(v)) out[d.key] = d.bool ? (v ? 1 : 0) : Math.min(d.max, Math.max(d.min, v));
  }
  return out;
}

export function partById(id) {
  return PARTS.find((p) => p.PART.id === id) || PARTS[0];
}
