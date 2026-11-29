// Builds a spread of parameter sets for both parts and checks each one:
//
//   mesh    one closed, outward-facing 2-manifold, with the volume Pappus says
//   profile a simple loop -- no edge crossing another
//   wall    the thinnest material anywhere, measured square to the surface
//   print   the widest flat overhang as it stands on the bed: anything facing
//           down at shallower than 45°, the bed itself excepted. A ceiling that
//           runs in to the axis is a disc held all round -- a bridge, not an
//           overhang -- and is reported as one, by its diameter
//   seal    the pipe, the part and the squeezed rings drawn into one (r, z)
//           raster with the pin hole cut through, then flooded from inside the
//           sealed pipe: the water must not find the lake, and on a coupler
//           with a bulkhead it must not find the other pipe either
//
// The seal check is run once more with the rings left out, where it has to
// find a leak -- otherwise it is not testing anything.
//
// Where the stick adapter carries the mast screw it is also built as a solid,
// by booleans, and that is checked as a mesh too, along with the screw and the
// carriage in it:
//
//   fit     nothing overlaps as assembled: carriage, screw, adapter
//   slide   with no dimple, the carriage goes in from outside to home over the
//           screw as it rests on the floor, and touches nothing on the way
//   holds   lifted by more than the gap over its head, the screw hits the arm;
//           turned 10°, it hits the ridge; lifted by more than its clearance,
//           the carriage hits the wedges over the screw, not just the window
//   seal    the window and ridge leave the bulkhead under the floor whole
//   print   the carriage upside down on the bed: anything facing down at more
//           than 45° off the bed, by area
//
//   node tools/check.mjs
import { PARTS, DEFAULTS, sanitise } from '../src/parts.js';
import { revolve, meshStats, pappusVolume, tidy, SEGMENTS } from '../src/lathe.js';
import { csg, fromMesh, cyl, box, halfTurn, toMesh, lathe } from '../src/csg.js';
import * as ms from '../src/retainer.js';
import * as adapterPart from '../stick-adapter/part.js';

const CASES = {
  adapter: {
    'defaults': {},
    'test piece': { adTest: 1 },
    'no pin': { pinDia: 0 },
    'solid spigot': { adBore: 0 },
    'wide bore, held': { adBore: 16, expectWarn: 1 },
    'fat rings': { csStick: 3, csPipe: 3, expectWarn: 1 },
    'fat pipe rings': { csPipe: 3, spigotLen: 32 },
    'thin rings': { csStick: 1.5, csPipe: 1.5 },
    'one ring each': { stickRings: 1, pipeRings: 1 },
    'no stick rings': { stickRings: 0 },
    'no stick rings, no mast screw': { stickRings: 0, msOn: 0 },
    'no stick rings, mouth down': { stickRings: 0, adPrintFitted: 0 },
    'three rings each': { stickRings: 3, pipeRings: 3, spigotLen: 34 },
    'short, lengthened': { socketDepth: 10, spigotLen: 12, expectWarn: 1 },
    'big pin far in': { pinDia: 8, pinFromEnd: 14, spigotLen: 38 },
    'rings far from the pin': { pinToRing: 6, spigotLen: 32 },
    'rings close to the pin': { pinToRing: 1 },
    'rings very far, lengthened': { pinToRing: 15, expectWarn: 1 },
    'grooves all 45°': { grooveOverhang: 0 },
    'grooves square': { grooveOverhang: 3 },
    'thick bulkhead': { adBulkhead: 8 },
    'narrowest seat': { adSeat: 0.4 },
    'seat right across the wall': { adSeat: 2 },
    'thin stick, no ring fits': { stickDia: 16, expectWarn: 1 },
    'fat stick': { stickDia: 32, adPrintFitted: 0 },
    'fat stick, as fitted': { stickDia: 32, expectWarn: 1, overhangOk: 1 },
    'bigger pipe': { pipeOD: 32, pipeID: 28.4 },
    'mouth down': { adPrintFitted: 0 },
    'mouth down, test piece': { adPrintFitted: 0, adTest: 1 },
    'mouth down, square': { adPrintFitted: 0, grooveOverhang: 3 },
    'bore ends in a cone': { adBoreEnd: 45 },
    'bore, steep cone': { adBoreEnd: 60 },
    'bore, shallow slope': { adBoreEnd: 20 },
    'bore 8 deep': { adBoreDepth: 8 },
    'bore too shallow, solid': { adBoreDepth: 2 },
    'fat bore, cone': { adBore: 14.5, adBoreEnd: 45 },
    'no pin, deepest bore': { pinDia: 0 },
    'no mast screw': { msOn: 0 },
    'mouth down, no mast screw': { msOn: 0, adPrintFitted: 0 },
  },
  coupler: {
    'defaults': {},
    'test piece': { cpTest: 1 },
    'no pins': { pinDia: 0 },
    'solid': { cpBore: 0 },
    'wide bores, held': { cpBore: 16, expectWarn: 1 },
    'lower bore ends flat': { cpBoreEnd: 0 },
    'lower bore, steep cone': { cpBoreEnd: 60 },
    'lower bore, shallow slope': { cpBoreEnd: 20 },
    'bores 8 deep': { cpBoreDepth: 8 },
    'bores too shallow, solid': { cpBoreDepth: 2 },
    'blind, no pins': { pinDia: 0, cpBulkhead: 3 },
    'blind, no pins, flat end': { pinDia: 0, cpBulkhead: 3, cpBoreEnd: 0 },
    'through, no pins': { cpBore: 10, cpThrough: 1, pinDia: 0, flooded: 1 },
    'through with pins': { cpBore: 10, cpThrough: 1, flooded: 1, expectWarn: 1, pinLeaks: 1 },
    'fat rings': { csPipe: 3, spigotLen: 32 },
    'three rings a side': { pipeRings: 3, spigotLen: 34 },
    'grooves all 45°': { grooveOverhang: 0 },
    'grooves square': { grooveOverhang: 3 },
    'wide collar': { collarWidth: 10 },
    'rings far from the pins': { pinToRing: 6, spigotLen: 32 },
    'rings very far, lengthened': { pinToRing: 15, expectWarn: 1 },
    'bigger pipe': { pipeOD: 32, pipeID: 28.4 },
  },
  retainer: {
    'defaults': {},
    'no dimple, glued': { crDimple: 0 },
    'dimple too shallow to catch': { crDimple: 0.2 },
    'window narrower than the head': { crWidth: 10, expectWarn: 1, broken: 1 },
    'dimple wider than the wall': { crDimpleD: 3.5, expectWarn: 1 },
    'widest window, glued': { crWidth: 22, crDimple: 0 },
    'window wider than the socket': { stickDia: 20, crWidth: 21, expectWarn: 1 },
    'arm into the thread': { crArm: 6, expectWarn: 1, jams: 1 },
    'big gap over the head': { crHeadGap: 0.8, expectWarn: 1 },
    'tight everything': { crClear: 0.05, crSlotClear: 0.05, rgClear: 0.05, crHeadGap: 0.1, crHeadRoom: 0.2 },
    'loose everything': { crClear: 0.5, crSlotClear: 1, rgClear: 0.4, crHeadRoom: 2 },
    'big dimple': { crDimpleD: 5, expectWarn: 1 },
    'wedges wide apart': { crGap: 15.4, expectWarn: 1, noWedge: 1 },
    'wedges close together': { crGap: 9, crDimpleD: 2 },
    'wedges too close for the head': { crGap: 8, expectWarn: 1, broken: 1 },
    'no wedges at all': { crGap: 20, expectWarn: 1, noWedge: 1 },
    'bigger head, wider window': { scHeadD: 16, crWidth: 18, crDimpleD: 2 },
    'mouth down': { adPrintFitted: 0 },
    'test piece': { adTest: 1 },
    'fat stick': { stickDia: 32, adPrintFitted: 0 },
    'turned off, preview only': { msOn: 0, expectWarn: 1 },
  },
  foam: {
    'defaults': {},
    'narrow ring': { fsContact: 34, expectWarn: 1 },
    'widest ring': { fsContact: 140 },
    'thin wide ring': { fsContact: 100, fsRim: 1.5 },
    'short flare': { fsFlare: 2 },
    'tall flare': { fsFlare: 40 },
    'thin sleeve': { fsWall: 1.5 },
    'tight': { fsClear: 0.1 },
    'loose': { fsClear: 1.5 },
    'little past the pin': { fsAbove: 2, expectWarn: 1 },
    'big pin far in': { pinDia: 8, pinFromEnd: 14, spigotLen: 38, fsAbove: 8 },
    'no pin': { pinDia: 0, expectWarn: 1, loose: 1 },
    'wide collar': { collarWidth: 10 },
    'bigger pipe': { pipeOD: 32, pipeID: 28.4 },
  },
};

// ------------------------------------------------------------------ mesh
function closed(g) {
  const s = meshStats(g.positions, g.indices);
  const edges = new Map();
  for (let t = 0; t < g.indices.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = g.indices[t + e], b = g.indices[t + ((e + 1) % 3)];
      const k = `${a},${b}`;
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  let open = 0, doubled = 0;
  for (const [k, n] of edges) {
    const [a, b] = k.split(',');
    if (n > 1) doubled++;
    if (!edges.has(`${b},${a}`)) open++;
  }
  return { s, open, doubled, volume: s.volume };
}
function meshCheck(profile) {
  const g = revolve(profile);
  const { s, open, doubled } = closed(g);
  const k = (SEGMENTS * Math.sin((2 * Math.PI) / SEGMENTS)) / (2 * Math.PI);
  const want = pappusVolume(g.profile) * k;
  return { s, open, doubled, volErr: Math.abs(s.volume - want) / want, volume: s.volume };
}

// --------------------------------------------------------------- profile
function crosses(pts) {
  const n = pts.length;
  const seg = (i) => [pts[i], pts[(i + 1) % n]];
  const orient = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b] = seg(i), [c, d] = seg(j);
      if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return [i, j];
    }
  return null;
}

// Thinnest material: from points along every real edge (not the axis), fire a
// ray inward, square to the edge, and see how far it gets before leaving the
// solid. Rays that reach the axis carry on into the other half, so they are
// counted as twice the distance to it.
function minWall(pts) {
  const n = pts.length;
  let best = { t: Infinity };
  for (let i = 0; i < n; i++) {
    const [r0, z0] = pts[i], [r1, z1] = pts[(i + 1) % n];
    if (r0 < 1e-9 && r1 < 1e-9) continue;
    const L = Math.hypot(r1 - r0, z1 - z0);
    const nr = -(z1 - z0) / L, nz = (r1 - r0) / L;       // inward, for an anticlockwise loop
    for (let s = 0.3; s < L - 0.3; s += 0.2) {
      const pr = r0 + ((r1 - r0) * s) / L, pz = z0 + ((z1 - z0) * s) / L;
      let t = Infinity;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const [a0, b0] = pts[j], [a1, b1] = pts[(j + 1) % n];
        if (a0 < 1e-9 && a1 < 1e-9) continue;
        const ex = a1 - a0, ez = b1 - b0;
        const den = nr * ez - nz * ex;
        if (Math.abs(den) < 1e-12) continue;
        const tt = ((a0 - pr) * ez - (b0 - pz) * ex) / den;
        const u = ((a0 - pr) * nz - (b0 - pz) * nr) / den;
        if (tt > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9) t = Math.min(t, tt);
      }
      if (nr < 0) t = Math.min(t, (2 * pr) / -nr);          // through the axis and out the far side
      if (t < best.t) best = { t, at: [pr, pz] };
    }
  }
  return best;
}

// ----------------------------------------------------------------- print
// Walking anticlockwise the outward normal of an edge heading (dr, dz) is
// (dz, -dr), so an edge faces down steeper than 45° when dr > L·sin 45°. Runs of
// such edges are one overhang, measured across.
function overhang(pts) {
  const zBed = Math.min(...pts.map(([, z]) => z));
  let worst = { w: 0 }, bridge = 0, run = 0, at = null;
  for (let i = 0; i <= pts.length; i++) {
    const [r0, z0] = pts[i % pts.length], [r1, z1] = pts[(i + 1) % pts.length];
    const L = Math.hypot(r1 - r0, z1 - z0);
    const down = r1 - r0 > L * Math.SQRT1_2 + 1e-6 && !(Math.abs(z0 - zBed) < 1e-6 && Math.abs(z1 - zBed) < 1e-6);
    if (down) { run += r1 - r0; at = at || [r0, z0]; }
    else {
      if (at && at[0] < 1e-9) bridge = Math.max(bridge, 2 * run);
      else if (run > worst.w) worst = { w: run, at };
      run = 0; at = null;
    }
  }
  return { ...worst, bridge };
}

// ------------------------------------------------------------------ seal
const H = 0.025;   // raster cell: a sixth of the 0.15 mm radial clearance
function sealCheck(model, P, withRings = true) {
  const bodies = [
    [1, [model.profile]],
    [2, model.mates.filter((m) => m.kind === 'pipe').map((m) => m.profile)],
    [3, withRings ? model.mates.filter((m) => m.kind === 'ring').map((m) => m.profile) : []],
  ];
  const all = bodies.flatMap(([, ps]) => ps.flat());
  const zPart = tidy(model.profile).map(([, z]) => z);
  const z0 = Math.min(...zPart) - 15, z1 = Math.max(...zPart) + 15;
  const rMax = Math.max(...all.map(([r]) => r)) + 3;
  const nr = Math.ceil(rMax / H), nz = Math.ceil((z1 - z0) / H);
  const grid = new Uint8Array(nr * nz);            // 0 open, 1 part, 2 pipe, 3 ring
  for (const [label, polys] of bodies)
    for (const poly of polys) {
      const pts = tidy(poly);
      for (let j = 0; j < nz; j++) {
        const z = z0 + (j + 0.5) * H;
        const xs = [];
        for (let i = 0; i < pts.length; i++) {
          const [ra, za] = pts[i], [rb, zb] = pts[(i + 1) % pts.length];
          if ((za <= z) !== (zb <= z)) xs.push(ra + ((z - za) / (zb - za)) * (rb - ra));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const i0 = Math.max(0, Math.ceil(xs[k] / H - 0.5)), i1 = Math.min(nr - 1, Math.floor(xs[k + 1] / H - 0.5));
          for (let i = i0; i <= i1; i++) grid[j * nr + i] = label;
        }
      }
    }
  // Plastic sitting on PVC is not a seal, however square the pipe end is cut:
  // only the rings are. So wherever the pipe touches the part, open a hairline.
  const touch = [];
  for (let j = 2; j < nz - 2; j++)
    for (let i = 2; i < nr - 2; i++) {
      if (grid[j * nr + i] !== 2) continue;
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) if (grid[(j + dj) * nr + i + di] === 1) { touch.push(j * nr + i); dj = di = 3; }
    }
  for (const k of touch) grid[k] = 0;
  // the pin hole, drilled through pipe and part together at each pin
  for (const zp of model.pins || []) {
    const r = P.pinDia / 2;
    for (let j = Math.floor((zp - r - z0) / H); j <= Math.ceil((zp + r - z0) / H); j++)
      if (j >= 0 && j < nz) for (let i = 0; i < nr; i++) grid[j * nr + i] = 0;
  }
  const flood = (r, z) => {
    const seen = new Uint8Array(nr * nz);
    const start = Math.floor((z - z0) / H) * nr + Math.floor(r / H);
    if (grid[start]) throw new Error(`seed (${r}, ${z}) is in solid`);
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop(), i = c % nr, j = (c - i) / nr;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || a >= nr || b < 0 || b >= nz) continue;
        const k = b * nr + a;
        if (!seen[k] && !grid[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    return seen;
  };
  const lake = (seen) => {       // anything outside the pipe wall is the lake
    const i = nr - 2;
    for (let j = 0; j < nz; j++) if (seen[j * nr + i]) return true;
    return false;
  };
  // flood each pipe from its far end, whichever way it runs
  const floods = model.mates.filter((m) => m.kind === 'pipe').map(({ profile: p }) => {
    const up = p[2][1] > p[1][1];
    return { up, seen: flood(0.5, up ? z1 - 1 : z0 + 1) };
  });
  const upper = floods.find((f) => f.up), lower = floods.find((f) => !f.up);
  const out = { upperToLake: !!upper && lake(upper.seen), lowerToLake: !!lower && lake(lower.seen) };
  if (upper && lower) out.through = upper.seen[Math.floor(1 / H) * nr + 1] === 1;   // did the top flood reach the bottom?
  return out;
}

// -------------------------------------------------------------- retainer
function retainerCheck(P) {
  const a = adapterPart.build({ ...P, msOn: 1 });
  const { L, Rb, Ro, t, zFloor, mouthUp } = a.ms;
  return csg(() => {
    const ad = mouthUp ? fromMesh(a.solid).translate([0, 0, -zFloor]) : halfTurn(fromMesh(a.solid), zFloor);
    const car = ms.carriage(L, { Rb, Ro }), sc = ms.screw(P);
    const clash = (x, y) => x.intersect(y).volume();
    const out = { fit: clash(car, ad) + clash(sc, ad) + clash(sc, car) };
    const plain = ms.carriage({ ...L, dimple: null }, { Rb, Ro });
    out.slide = { v: 0, at: 0 };
    for (let dx = 0.25; dx <= 2 * Ro + 2; dx += 0.25) {
      const m = plain.translate([-dx, 0, 0]);
      const v = clash(m, ad) + clash(m, sc);
      if (v > out.slide.v) out.slide = { v, at: dx };
    }
    out.trapped = clash(sc.translate([0, 0, P.crHeadGap + 0.05]), car) > 1e-3;
    out.keyed = clash(sc.rotate([0, 0, 10]), ad) > 1e-3;
    out.wedged = clash(car.translate([0, 0, L.c * Math.SQRT2 + 0.05]), ad.intersect(box(-L.headR, L.headR, -Rb, Rb, 0, L.Hw + 1))) > 1e-3;
    const disk = cyl(Rb - 0.5, -t, 0);
    out.bulkhead = 1 - ad.intersect(disk).volume() / disk.volume();
    const printed = toMesh(halfTurn(car, L.Hc));
    const { positions: p, indices: ix } = printed;
    let down = 0;
    for (let i = 0; i < ix.length; i += 3) {
      const [A, B, C] = [ix[i], ix[i + 1], ix[i + 2]].map((v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]]);
      const u = B.map((b, k) => b - A[k]), w = C.map((c, k) => c - A[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const area = Math.hypot(...n) / 2;
      if (area > 0 && n[2] / (2 * area) < -Math.SQRT1_2 - 1e-3 && Math.max(A[2], B[2], C[2]) > 0.01) down += area;
    }
    out.down = down;
    out.mesh = closed(printed);
    out.adapterMesh = closed(a.solid);
    out.adapterVol = { mesh: out.adapterMesh.volume, csg: a.volume };
    return out;
  });
}

function retainerCase(part, name, c) {
  // `broken` is a setting that cannot work: it only has to say so
  const { expectWarn, jams, noWedge, broken, ...over } = c;
  const P = sanitise({ ...DEFAULTS, ...over });
  const m = part.build(P);
  const r = retainerCheck(P);
  const bad = [];
  for (const [what, g] of [['carriage', r.mesh], ['adapter', r.adapterMesh]])
    if (g.open || g.doubled || g.volume <= 0) bad.push(`${what} mesh open ${g.open} doubled ${g.doubled} volume ${g.volume.toFixed(1)}`);
  if (Math.abs(r.adapterVol.mesh - r.adapterVol.csg) > 1e-3 * r.adapterVol.csg) bad.push(`adapter volume ${r.adapterVol.mesh} vs ${r.adapterVol.csg}`);
  if (broken) bad.length = 0;
  if (r.fit > 1e-3 && !jams && !broken) bad.push(`parts overlap by ${r.fit.toFixed(3)} mm³ as assembled`);
  if (!jams && !broken && r.slide.v > 1e-3) bad.push(`the carriage hits something ${r.slide.at} mm out (${r.slide.v.toFixed(3)} mm³)`);
  if (jams && r.slide.v <= 1e-3) bad.push('expected the carriage to jam on the thread, and it went in');
  if (!r.trapped) bad.push('the screw lifts out past the arm');
  if (!r.keyed) bad.push('the screw turns on the ridge');
  if (!r.wedged && !noWedge && !broken) bad.push('lifted, the carriage misses the wedges over the screw');
  if (r.bulkhead > 1e-6) bad.push(`${(r.bulkhead * 100).toFixed(3)}% of the bulkhead is gone`);
  if (r.down > 1.5) bad.push(`${r.down.toFixed(2)} mm² of the carriage faces down steeper than 45° as printed`);
  if (!!expectWarn !== m.warn.length > 0) bad.push(`warnings ${m.warn.length}, expected ${expectWarn ? 'some' : 'none'}: ${m.warn.join(' / ')}`);
  console.log(`  ${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(30)} ${(r.mesh.s.tris / 1000).toFixed(1).padStart(4)}k tris  ${(r.mesh.volume / 1000).toFixed(2)} cm³  `
    + `slide ${r.slide.v > 1e-3 ? `hits ${r.slide.at} out` : 'clear'}  held ${r.trapped && r.keyed ? 'yes' : 'NO'}  wedged ${r.wedged ? 'yes' : 'no'}  overhang ${r.down.toFixed(2)} mm²`
    + (bad.length ? `\n       ${bad.join('\n       ')}` : ''));
  return bad.length ? 1 : 0;
}

// -------------------------------------------------------------- foam stop
// The stop as a solid, against the coupler, pipes, pins and disc it is drawn with:
//
//   fit     it overlaps nothing as fitted
//   slide   turned without its hole, it passes down the whole coupler and its
//           pipes, 0.5 mm at a time, touching nothing
//   held    lifted 0.05 mm, it hits the pin; the hole is clear of it until then
//   print   anything facing down at more than 45°, the bed excepted, by area
import * as foamPart from '../foam-stop/part.js';
function foamCase(part, name, c) {
  const { expectWarn, loose, ...over } = c;
  const P = sanitise({ ...DEFAULTS, ...over });
  const m = part.build(P);
  const G = foamPart.layout(P);
  const pts = tidy(m.profile);
  const mesh = meshCheck(m.profile), g = closed(m.solid), wall = minWall(pts), hang = overhang(pts);
  const r = csg(() => {
    const st = fromMesh(m.solid), body = lathe(m.profile);
    const solids = m.mates.filter((x) => x.kind !== 'ring' && x.kind !== 'pin');
    const lathed = solids.map((x) => (x.profile ? lathe(x.profile, 128) : fromMesh(x.mesh)));
    const pins = m.mates.filter((x) => x.kind === 'pin').map((x) => fromMesh(x.mesh));
    const out = { fit: [...lathed, ...pins].reduce((v, x) => v + st.intersect(x).volume(), 0) };
    // the pins go through the coupler's own printed holes, in line with the stop's
    const cp = lathed[solids.findIndex((x) => x.kind === 'coupler')];
    out.pinsThrough = pins.reduce((v, x) => v + x.intersect(cp).volume(), 0);
    const run = lathed.filter((_, i) => solids[i].kind !== 'foam');
    out.slide = { v: 0, at: 0 };
    for (let dz = 0; dz <= 80; dz += 0.5) {
      const v = run.reduce((a, x) => a + body.translate([0, 0, dz]).intersect(x).volume(), 0);
      if (v > out.slide.v) out.slide = { v, at: dz };
    }
    const pin = pins[0];
    out.held = !!pin && st.translate([0, 0, 0.05]).intersect(pin).volume() > 1e-3;
    out.holeVol = body.volume() - st.volume();
    const { positions: p, indices: ix } = m.solid;
    let down = 0;
    for (let i = 0; i < ix.length; i += 3) {
      const [A, B, C] = [ix[i], ix[i + 1], ix[i + 2]].map((v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]]);
      const u = B.map((b, k) => b - A[k]), w = C.map((c, k) => c - A[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const area = Math.hypot(...n) / 2;
      if (area > 0 && n[2] / (2 * area) < -Math.SQRT1_2 - 1e-3 && Math.max(A[2], B[2], C[2]) > 0.01) down += area;
    }
    out.down = down;
    return out;
  });
  const bad = [];
  if (mesh.open || mesh.doubled || mesh.volErr > 1e-6) bad.push(`profile mesh open ${mesh.open} doubled ${mesh.doubled} Pappus ${mesh.volErr}`);
  if (g.open || g.doubled || g.volume <= 0) bad.push(`solid open ${g.open} doubled ${g.doubled} volume ${g.volume}`);
  if (crosses(pts)) bad.push('profile edges cross');
  if (wall.t < 1.2) bad.push(`wall ${wall.t.toFixed(2)} at (${wall.at.map((v) => v.toFixed(2))})`);
  if (hang.w > 1e-6 || hang.bridge) bad.push(`a ${hang.w.toFixed(2)} mm overhang in the profile`);
  if (r.down > 0.5) bad.push(`${r.down.toFixed(2)} mm² faces down steeper than 45° as printed`);
  if (r.fit > 1e-3) bad.push(`overlaps its mates by ${r.fit.toFixed(3)} mm³`);
  if (r.pinsThrough > 1e-3) bad.push(`the pins hit the coupler by ${r.pinsThrough.toFixed(3)} mm³: its printed holes are not where the stop's are`);
  if (r.slide.v > 1e-3) bad.push(`catches on the way down, ${r.slide.at} mm up (${r.slide.v.toFixed(3)} mm³)`);
  if (!r.held && !loose) bad.push('lifted, it misses the pin');
  if (P.pinDia && !(r.holeVol > 0)) bad.push('no pin hole');
  if (G.zPin - G.rh < G.zFlare + foamPart.LAND - 0.01) bad.push('the pin hole cuts the flare');
  if (!!expectWarn !== m.warn.length > 0) bad.push(`warnings ${m.warn.length}, expected ${expectWarn ? 'some' : 'none'}: ${m.warn.join(' / ')}`);
  console.log(`  ${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(26)} ${(g.s.tris / 1000).toFixed(0).padStart(3)}k tris  ${(g.volume / 1000).toFixed(2).padStart(5)} cm³  wall ${wall.t.toFixed(2)}  `
    + `slide ${r.slide.v > 1e-3 ? `catches ${r.slide.at} up` : 'clear'}  held ${r.held ? 'yes' : 'no'}  overhang ${r.down.toFixed(2)} mm²`
    + (bad.length ? `\n       ${bad.join('\n       ')}` : ''));
  return bad.length ? 1 : 0;
}

// ------------------------------------------------------------------- run
let failed = 0;
for (const part of PARTS) {
  const id = part.PART.id;
  console.log(`\n${part.PART.title}`);
  for (const [name, c] of Object.entries(CASES[id])) {
    if (id === 'retainer') { failed += retainerCase(part, name, c); continue; }
    if (id === 'foam') { failed += foamCase(part, name, c); continue; }
    const { expectWarn, flooded, pinLeaks, overhangOk, ...over } = c;
    const P = sanitise({ ...DEFAULTS, ...over });
    const m = part.build(P);
    const pts = tidy(m.profile);
    const mesh = meshCheck(m.profile);
    const x = crosses(pts);
    const wall = minWall(pts);
    const hang = overhang(pts);
    const seal = sealCheck(m, P);
    const bare = sealCheck(m, P, false);
    const bad = [];
    if (mesh.open || mesh.doubled) bad.push(`mesh open ${mesh.open} doubled ${mesh.doubled}`);
    if (mesh.volume <= 0) bad.push('inside out');
    if (mesh.volErr > 1e-6) bad.push(`volume off Pappus by ${(mesh.volErr * 100).toExponential(1)}%`);
    if (x) bad.push(`profile edges ${x} cross`);
    if (hang.w > 2.0 + 1e-6 && !overhangOk) bad.push(`a ${hang.w.toFixed(2)} mm overhang at (${hang.at.map((v) => v.toFixed(2))})`);
    if (wall.t < 1.2) bad.push(`wall ${wall.t.toFixed(2)} at (${wall.at.map((v) => v.toFixed(2))})`);
    if (!!expectWarn !== m.warn.length > 0) bad.push(`warnings ${m.warn.length}, expected ${expectWarn ? 'some' : 'none'}: ${m.warn.join(' / ')}`);
    const two = seal.through !== undefined;
    const leaks = [seal.upperToLake && 'pipe→lake', seal.lowerToLake && !(two && flooded) && (two ? 'lower pipe→lake' : 'pipe→lake'),
      seal.through && !flooded && 'through the bulkhead'].filter(Boolean);
    if (!!pinLeaks !== leaks.length > 0) bad.push(`seal: ${leaks.join(', ') || 'tight'}, expected ${pinLeaks ? 'a leak' : 'tight'}`);
    if (!bare.upperToLake && !bare.lowerToLake) bad.push('seal check found no leak with the rings left out: it is not testing anything');
    if (m.solid) {
      const g = closed(m.solid);
      if (g.open || g.doubled) bad.push(`solid open ${g.open} doubled ${g.doubled}`);
    }
    // every pin has its hole printed: a pin a hair under size passes through,
    // across x or across y, and the same pin a little over size does not
    for (const z of m.pins || []) {
      const hole = csg(() => {
        const s = fromMesh(m.solid), R = 40;
        const along = (r, a) => cyl(r, -R, R, 48).rotate(a).translate([0, 0, z]);
        const v = (r, a) => s.intersect(along(r, a)).volume();
        return [[0, 90, 0], [90, 0, 0]].some((a) => v(P.pinDia / 2 - 0.02, a) < 1e-3 && v(P.pinDia / 2 + 0.3, a) > 1e-3);
      });
      if (!m.solid || !hole) bad.push(`no printed pin hole at z ${z.toFixed(2)}`);
    }
    failed += bad.length ? 1 : 0;
    const vol = mesh.volume / 1000;
    console.log(`  ${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(26)} ${(mesh.s.tris / 1000).toFixed(0).padStart(3)}k tris  ${vol.toFixed(2).padStart(5)} cm³  wall ${wall.t.toFixed(2)}  overhang ${hang.w.toFixed(2)}${hang.bridge ? `  bridge ⌀${hang.bridge.toFixed(1)}` : ''}  seal ${leaks.length ? leaks.join(',') : 'tight'}`
      + (bad.length ? `\n       ${bad.join('\n       ')}` : ''));
  }
}
console.log(failed ? `\n${failed} case(s) failed` : '\nall good');
process.exit(failed ? 1 : 0);
