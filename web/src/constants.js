/**
 * Shared physical constants, material data and standard sizes.
 * Mirrors spar/components.py -- same names, same numbers.
 */

export const G = 9.80665;
export const RHO_WATER = 998.0; // fresh water, ~20 C
export const RHO_AIR = 1.225;

/** Bulk densities, kg/m^3. */
export const MATERIALS = {
  steel: 7850.0,
  lead: 11340.0,
  stainless: 7900.0,
  pvc: 1400.0,
  abs: 1050.0,
  foam_xps: 35.0,
  foam_eps: 20.0,
  foam_pu: 45.0,
  carbon: 1600.0,
  aluminium: 2700.0,
  water: RHO_WATER,
};

/** Nominal PVC-U pressure pipe: outer diameter (mm) -> wall thickness (mm). */
export const PVC_NOMINAL = { 32: 2.4, 40: 3.0, 50: 3.7, 63: 4.7 };

/**
 * The foam disk is cut from stock in whole 3 cm steps, so its height is not a
 * continuous variable: every height the engine builds is a multiple of this.
 */
export const FOAM_STEP = 0.03;

/**
 * Rod presets: linear density in kg/m.
 * `generic` reproduces the 140 g of the 1.14 m stick this mast replaces. If the
 * real rod's mass is known, that one number replaces it -- mass this far above
 * the CG is what most directly erodes stability.
 */
export const ROD_PRESETS = {
  generic: { kgPerM: 0.123, label: "generic stick, 123 g/m" },
  carbon: { kgPerM: 0.111, label: "23x1.0 mm carbon tube" },
  aluminium: { kgPerM: 0.274, label: "23x1.5 mm aluminium tube" },
  pvc_solid: { kgPerM: 0.582, label: "23 mm solid PVC rod" },
  pvc_tube: { kgPerM: 0.192, label: "23x3.0 mm PVC tube" },
};

/** Named lake conditions: Hs in m, Tp in s. */
export const PRESETS = {
  glassy: { hs: 0.02, tp: 0.8, label: "dead calm, barely a ripple" },
  ripple: { hs: 0.05, tp: 1.0, label: "light air, small ripples" },
  "light-chop": { hs: 0.1, tp: 1.4, label: "a steady breeze, the usual lake condition" },
  breezy: { hs: 0.2, tp: 1.8, label: "whitecaps beginning" },
  windy: { hs: 0.3, tp: 2.2, label: "a working day on the water" },
};

export const circleArea = (d) => 0.25 * Math.PI * d * d;
export const annulusArea = (dOuter, dInner) => 0.25 * Math.PI * (dOuter * dOuter - dInner * dInner);
export const secondMoment = (dOuter, dInner = 0) =>
  (Math.PI * (Math.pow(dOuter, 4) - Math.pow(dInner, 4))) / 64.0;

/** Nearest buildable foam height: a whole number of `FOAM_STEP` slabs. */
export const snapFoamHeight = (h) => (h <= 0 ? 0 : Math.round(h / FOAM_STEP) * FOAM_STEP);

/** Wall thickness in metres: an explicit override (mm), else the nearest nominal size. */
export function pipeWall(dOuterMm, wallMm = null) {
  if (wallMm !== null && wallMm !== undefined) return wallMm * 1e-3;
  let best = null;
  for (const key of Object.keys(PVC_NOMINAL)) {
    const d = Number(key);
    if (best === null || Math.abs(d - dOuterMm) < Math.abs(best - dOuterMm)) best = d;
  }
  return PVC_NOMINAL[best] * 1e-3;
}

/** Solve a 3x3 system by Gaussian elimination with partial pivoting. */
export function solve3(A, b) {
  const m = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (piv !== col) { const t = m[col]; m[col] = m[piv]; m[piv] = t; }
    const d = m[col][col];
    if (d === 0) return [NaN, NaN, NaN];
    for (let r = col + 1; r < 3; r++) {
      const f = m[r][col] / d;
      for (let c = col; c < 4; c++) m[r][c] -= f * m[col][c];
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = m[r][3];
    for (let c = r + 1; c < 3; c++) s -= m[r][c] * x[c];
    x[r] = s / m[r][r];
  }
  return x;
}
