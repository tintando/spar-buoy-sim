/**
 * The design the page opens on: `lake-1m`, the buoy actually being built.
 *
 * A 2.5 kg steel ball under 125.4 cm of 25 x 1.5 mm PVC pipe, five 149 mm XPS
 * discs threaded on from 33.0 cm up, a 55 cm stick and the camera -- the numbers
 * tools/optimise_lake.py chose to put the lens 1.00 m above still water while
 * surviving 150 g of unplanned weight and heeling under 10 deg at 6 m/s. The same
 * design is seeded into the saved list under its name, so it can be ticked on as a
 * ghost once the sliders have moved the live one away from it.
 *
 * The pipe is **open up to the top of the foam and sealed above it**. Below the
 * seal the bore fills from the ballast joint, so the flooded length is neutral and
 * only the discs lift; above it the tube is an air column, and that is where the
 * waterline sits -- 42 cm above the foam, so chop never reaches the discs and the
 * heave period stays at 5.3 s rather than collapsing onto the foam's waterplane.
 * The 35 cm of it above the water is the reserve buoyancy: 171 g.
 *
 * The stick is priced whole: 126 g at any length (`rod_mass`), and never counted on
 * for buoyancy. The camera's optical centre is 10 cm above its bottom (`lens_at`),
 * which is the point the height readout follows.
 */

export const DEFAULT_DESIGN = {
  m_ballast: 2.5,
  rho_ballast: 7850,
  pipe_len: 1.254,
  pipe_d: 0.025,
  pipe_wall_mm: 1.5,
  pipe_flooded: false,
  pipe_seal_above_foam: true,   // flooded to the foam top, sealed above: see the note
  rho_pipe: 1400,       // PVC-U
  foam_h: 0.15,         // matches the stack, so a design stripped of it keeps its foam
  foam_d: 0.149,
  foam_stacks: [{ at: 0.33, d: 0.149, n: 5 }],
  rho_foam: 35,
  foam_absorption: 0,
  rod_len: 0.55,
  rod_d: 0.023,
  rod_material: "generic",
  rod_lin_density: null,
  rod_mass: 0.126,      // the whole stick, at any length
  camera: { mass: 0.204, width: 0.046, depth: 0.04, height: 0.12, cg_offset: 0.5, lens_at: 0.10 },
  cd_n: 1.2,
  cd_a: 1.5,
  ca_n: 1.0,
  ca_a: 0.0,
  rho_water: 998,
  n_strips: 160,
};

/** A fresh deep copy, so the page can never mutate the shipped constant. */
export const defaultPresetDesign = () => JSON.parse(JSON.stringify(DEFAULT_DESIGN));
