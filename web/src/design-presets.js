/**
 * Named designs, the JavaScript side of spar/presets.py.
 *
 * A preset here is the same thing the page's saved list holds -- a plain design
 * object -- so it seeds straight into that list and needs no special case anywhere
 * else. The names are deliberately untranslated free text, like the names a visitor
 * types on their own rows.
 *
 * There is one: `lake-1m`, the buoy actually being built, as tools/optimise_lake.py
 * sized it. The hardware is fixed -- a 2.5 kg steel ball, 25 x 1.5 mm PVC pipe
 * flooded up to the top of the foam and sealed above it, a 126 g stick, a 204 g
 * camera -- and the optimiser chose the discs, where they sit, the rod length and
 * the pipe length that puts the lens 1.00 m above still water, under two hard
 * margins: it survives 150 g of unplanned weight at the camera, and heels under 10
 * degrees in a steady 6 m/s wind. Number for number the same as spar/presets.py.
 */

import { MATERIALS, RHO_WATER } from "./constants.js";
import { defaultDesign } from "./body.js";

/** name -> { design, note }. Positions are stored rounded to the millimetre. */
export const DESIGN_PRESETS = {
  "lake-1m": {
    design: {
      ...defaultDesign(),
      m_ballast: 2.5,
      rho_ballast: MATERIALS.steel,
      pipe_len: 1.254,
      pipe_d: 0.025,
      pipe_wall_mm: 1.5,
      pipe_flooded: false,
      pipe_seal_above_foam: true,
      rho_pipe: MATERIALS.pvc,
      foam_stacks: [{ at: 0.33, d: 0.149, n: 5 }],
      foam_h: 0.15,
      foam_d: 0.149,
      rho_foam: MATERIALS.foam_xps,
      foam_absorption: 0,
      rod_len: 0.55,
      rod_d: 0.023,
      rod_mass: 0.126,
      camera: { mass: 0.204, width: 0.046, depth: 0.04, height: 0.12, cg_offset: 0.5, lens_at: 0.10 },
      rho_water: RHO_WATER,
      n_strips: 160,
    },
    note: "the lake buoy: 2.5 kg ball, 125.4 cm of 25 mm pipe sealed above 5 x 149 mm discs " +
      "from 33 cm up, 55 cm stick -- lens 1.00 m up, GM 17.5 cm, 171 g reserve, 9.6 deg heel at 6 m/s",
  },
};

/** The names, in the order they should be offered. */
export const DESIGN_PRESET_NAMES = Object.keys(DESIGN_PRESETS);

/** A fresh deep copy, so nothing on the page can mutate the shipped constants. */
export function designPresetCopy(name) {
  const entry = DESIGN_PRESETS[name];
  if (!entry) throw new Error(`unknown design preset ${name}`);
  return JSON.parse(JSON.stringify(entry.design));
}
