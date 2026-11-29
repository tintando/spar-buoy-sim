/**
 * Run tests/reference_cases.json through this JavaScript engine and report any
 * disagreement with the Python results beyond tolerance.
 *
 * This page is a second implementation of the same physics, and a second
 * implementation always diverges eventually unless something checks. Cases are
 * layered so a failure localises: geometry, then statics, then wave kinematics,
 * then one full force assembly, then a short deterministic integration. If the
 * segment table disagrees there is no point looking at the accelerations.
 */

import { Body } from "./body.js";
import { t } from "./i18n.js";
import { solveEquilibrium } from "./hydrostatics.js";
import { Environment, ForceModel } from "./morison.js";
import { initialState, pointPath, simulate } from "./sim.js";
import { rms } from "./metrics.js";
import { WaveField } from "./waves.js";

const waveOf = (spec) => new WaveField(spec);

function compare(out, label, got, want, tol) {
  if (want === null || want === undefined) {
    const ok = !Number.isFinite(got);
    out.push({ label, got, want, ok, note: t("st.expectedNonFinite") });
    return ok;
  }
  const scale = Math.max(Math.abs(want), 1);
  const err = Math.abs(got - want) / scale;
  const ok = err <= tol;
  out.push({ label, got, want, err, ok });
  return ok;
}

function compareBool(out, label, got, want) {
  const ok = got === want;
  out.push({ label, got, want, ok, err: ok ? 0 : 1 });
  return ok;
}

export function runSelfTest(doc) {
  const groups = [];
  const tol = doc.tolerances;

  // -- geometry --------------------------------------------------------------
  {
    const checks = [];
    for (const c of doc.cases.geometry) {
      const body = new Body(c.design);
      const exp = c.expect;
      compare(checks, `${c.name}: segment count`, body.segments.length, exp.segments.length, 0);
      body.segments.forEach((seg, i) => {
        const e = exp.segments[i];
        if (!e) return;
        compareBool(checks, `${c.name}.${seg.name}: name`, seg.name, e.name);
        // d_inner and d_flood are compared separately from d_outer because they are
        // the pair the drilled foam section splits apart: the material's hole and
        // the bore open to the lake are the same number only on a bare pipe.
        for (const k of ["s0", "s1", "d_outer", "d_inner", "d_flood", "mass", "a_disp", "a_ext", "a_int", "i_wp"]) {
          const jsKey = {
            s0: "s0", s1: "s1", d_outer: "dOuter", d_inner: "dInner", d_flood: "dFlood",
            mass: "mass", a_disp: "aDisp", a_ext: "aExt", a_int: "aInt", i_wp: "iWp",
          }[k];
          compare(checks, `${c.name}.${seg.name}.${k}`, seg[jsKey], e[k], tol.geometry);
        }
        compareBool(checks, `${c.name}.${seg.name}.flooded`, seg.flooded, e.flooded);
        compareBool(checks, `${c.name}.${seg.name}.shape`, seg.shape, e.shape);
        // The shape-dependent geometry, pinned where a sphere differs from a
        // cylinder: the waterplane off the equator, the own inertia, and what
        // the bottom of the stack presents to axial flow.
        compare(checks, `${c.name}.${seg.name}.a_wp_mid`, seg.aWpAt(seg.sCg), e.a_wp_mid, tol.geometry);
        compare(checks, `${c.name}.${seg.name}.a_wp_quarter`, seg.aWpAt(seg.s0 + 0.25 * seg.length), e.a_wp_quarter, tol.geometry);
        compare(checks, `${c.name}.${seg.name}.i_wp_quarter`, seg.iWpAt(seg.s0 + 0.25 * seg.length), e.i_wp_quarter, tol.geometry);
        compare(checks, `${c.name}.${seg.name}.i_transverse`, seg.iTransverse, e.i_transverse, tol.geometry);
        compare(checks, `${c.name}.${seg.name}.heave_added_mass`, seg.heaveAddedMass(doc.constants.RHO_WATER), e.heave_added_mass, tol.geometry);
        compare(checks, `${c.name}.${seg.name}.end_drag_area`, seg.endDragArea, e.end_drag_area, tol.geometry);
        // The identity that stops the sealed/flooded double-count.
        compare(checks, `${c.name}.${seg.name}: aDisp+aInt=aExt`, seg.aDisp + seg.aInt, seg.aExt, 1e-12);
      });
      compare(checks, `${c.name}.m_struct`, body.mStruct, exp.m_struct, tol.geometry);
      compare(checks, `${c.name}.s_cg_struct`, body.sCgStruct, exp.s_cg_struct, tol.geometry);
      compare(checks, `${c.name}.i_struct`, body.iStruct, exp.i_struct, tol.geometry);
      compare(checks, `${c.name}.s_top`, body.sTop, exp.s_top, tol.geometry);
      compare(checks, `${c.name}.s_camera`, body.sCamera, exp.s_camera, tol.geometry);
    }
    groups.push({ name: t("st.group.geometry"), checks });
  }

  // -- hydrostatics ----------------------------------------------------------
  {
    const checks = [];
    const map = {
      draft: "draft", z0: "z0", volume: "volume", mass: "mass", mass_struct: "massStruct",
      mass_entrained: "massEntrained", a_wp: "aWp", i_wp: "iWp", kb: "kb", kg: "kg",
      kg_inertial: "kgInertial", bm: "bm", gm: "gm", i_pitch: "iPitch", a33: "a33",
      a55: "a55", t_heave: "tHeave", t_pitch: "tPitch", camera_height: "cameraHeight",
    };
    for (const c of doc.cases.hydrostatics) {
      const hyd = solveEquilibrium(new Body(c.design));
      const exp = c.expect;
      compareBool(checks, `${c.name}.floats`, hyd.floats, exp.floats);
      compareBool(checks, `${c.name}.waterline`, hyd.waterlineComponent, exp.waterline_component);
      for (const [pk, jk] of Object.entries(map)) {
        compare(checks, `${c.name}.${pk}`, hyd[jk], exp[pk], tol.hydrostatics);
      }
    }
    groups.push({ name: t("st.group.hydrostatics"), checks });
  }

  // -- waves -----------------------------------------------------------------
  {
    const checks = [];
    for (const c of doc.cases.waves) {
      const w = waveOf(c.wave);
      c.expect.k.forEach((k, j) => compare(checks, `${c.name}.k[${j}]`, w.k[j], k, tol.waves));
      compare(checks, `${c.name}.wavelength`, w.wavelength, c.expect.wavelength, tol.waves);
      compare(checks, `${c.name}.eta_bound`, w.etaBound, c.expect.eta_bound, tol.waves);
      compare(checks, `${c.name}.Hs`, w.significantHeight(), c.expect.significant_height, tol.waves);
      for (const q of c.queries) {
        const at = `${c.name}@(${q.x},${q.z},${q.t})`;
        const kin = w.kinematicsAt(q.x, q.z, q.t);
        compare(checks, `${at}.eta`, w.etaAt(q.x, q.t), q.expect.eta, tol.waves);
        compare(checks, `${at}.slope`, w.slopeAt(q.x, q.t), q.expect.slope, tol.waves);
        compare(checks, `${at}.u`, kin.u, q.expect.u, tol.waves);
        compare(checks, `${at}.w`, kin.w, q.expect.w, tol.waves);
        compare(checks, `${at}.du`, kin.du, q.expect.du, tol.waves);
        compare(checks, `${at}.dw`, kin.dw, q.expect.dw, tol.waves);
        compare(checks, `${at}.p_dyn`, w.dynamicPressure(q.x, q.z, q.t), q.expect.p_dyn, tol.waves);
      }
    }
    groups.push({ name: t("st.group.waves"), checks });
  }

  // -- forces ----------------------------------------------------------------
  {
    const checks = [];
    for (const c of doc.cases.forces) {
      const body = new Body(c.design);
      const env = new Environment({ wave: waveOf(c.wave), windSpeed: c.wind_speed });
      const fm = new ForceModel(body, env, null, 0);
      const { qdd, diag } = fm.system(c.t, c.state, true);
      compare(checks, `${c.name}.s_ref`, fm.sRef, c.expect.s_ref, tol.forces);
      ["ax", "az", "alpha"].forEach((n, i) =>
        compare(checks, `${c.name}.qdd.${n}`, qdd[i], c.expect.qdd[i], tol.forces));
      compare(checks, `${c.name}.volume`, diag.volume, c.expect.volume, tol.forces);
      compare(checks, `${c.name}.m_total`, diag.mTotal, c.expect.m_total, tol.forces);
      compare(checks, `${c.name}.s_cb`, diag.sCb, c.expect.s_cb, tol.forces);
      compare(checks, `${c.name}.i_ref`, diag.iRef, c.expect.i_ref, tol.forces);
    }
    groups.push({ name: t("st.group.forces"), checks });
  }

  // -- integration -----------------------------------------------------------
  {
    const checks = [];
    for (const c of doc.cases.sim) {
      const body = new Body(c.design);
      const env = new Environment({ wave: waveOf(c.wave), windSpeed: c.wind_speed });
      const res = simulate(body, env, {
        tEnd: c.t_end, dt: c.dt, tStart: 0, tRamp: c.t_ramp, sample: c.dt,
      });
      const last = res.y[res.y.length - 1];
      ["x", "z", "theta", "vx", "vz", "omega"].forEach((n, i) =>
        compare(checks, `${c.name}.y_final.${n}`, last[i], c.expect.y_final[i], tol.sim));
      const p = pointPath(res, body.sCamera);
      compare(checks, `${c.name}.camera_x`, p.x[p.x.length - 1], c.expect.camera_x_final, tol.sim);
      compare(checks, `${c.name}.camera_z`, p.z[p.z.length - 1], c.expect.camera_z_final, tol.sim);
      const tilt = Float64Array.from(res.y.map((y) => (y[2] * 180) / Math.PI));
      compare(checks, `${c.name}.tilt_rms_deg`, rms(tilt), c.expect.tilt_rms_deg, tol.sim);
    }
    groups.push({ name: t("st.group.integration"), checks });
  }

  const all = groups.flatMap((g) => g.checks);
  const failed = all.filter((c) => !c.ok);
  let worst = 0;
  for (const c of all) if (Number.isFinite(c.err)) worst = Math.max(worst, c.err);
  return {
    groups, total: all.length, failed: failed.length, worstError: worst,
    generated: doc.generated, engineVersion: doc.engine_version,
  };
}
