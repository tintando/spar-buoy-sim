// Writes the print files at the default numbers into each part's own folder:
// each part and its test piece, and the mast screw's carriage. The same thing the page's Download STL button
// does, so what is checked in is what the page would give you.
//
//   node tools/export.mjs            # or pass overrides: pipeID=21.9 stickDia=23.2
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARTS, DEFAULTS, sanitise } from '../src/parts.js';
import { revolve, meshStats, toSTL } from '../src/lathe.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const over = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')).map(([k, v]) => [k, Number(v)]));
const VARIANTS = { adapter: [['', {}], ['-test', { adTest: 1 }]],
                   coupler: [['', {}], ['-test', { cpTest: 1 }]],
                   retainer: [['', {}]],
                   foam: [['', {}]] };

for (const part of PARTS) {
  for (const [suffix, v] of VARIANTS[part.PART.id]) {
    const P = sanitise({ ...DEFAULTS, ...over, ...v });
    const m = part.build(P);
    const g = m.solid || revolve(m.profile);
    const s = meshStats(g.positions, g.indices);
    const file = path.join(root, part.PART.file, `${part.PART.stl || part.PART.file}${suffix}.stl`);
    fs.writeFileSync(file, Buffer.from(toSTL(g.positions, g.indices, `${part.PART.title} for the lake-1m spar buoy`)));
    const size = s.max.map((v, i) => v - s.min[i]);
    console.log(`${path.relative(root, file).padEnd(34)} ${size.map((v) => v.toFixed(1)).join(' × ')} mm  `
      + `${(s.volume / 1000).toFixed(2)} cm³  ${((s.volume / 1000) * P.density).toFixed(1)} g`
      + (m.warn.length ? `\n  warnings: ${m.warn.join(' / ')}` : ''));
  }
}
