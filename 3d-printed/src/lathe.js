// Every part here is a solid of revolution, so it is drawn as a profile: one
// closed loop in the (r, z) half-plane, r out from the axis and z up it. Turning
// that loop round the axis gives the part exactly, sharp corners and all, which
// is what an o-ring groove needs -- a distance field meshed on a grid would round
// every edge of the groove off by the size of the grid.
//
// A profile may run along the axis (r = 0) for as long as it likes. Those edges
// become nothing: a solid part closes on the axis, a ring never touches it.

export const SEGMENTS = 256;          // 0.001 mm off true on a 15 mm radius

/** Drop repeated points and turn the loop anticlockwise in (r, z). */
export function tidy(profile) {
  const pts = [];
  for (const [r, z] of profile) {
    const p = [Math.max(0, r), z];
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7) pts.push(p);
  }
  const a = pts[0], b = pts[pts.length - 1];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-7) pts.pop();
  if (signedArea(pts) < 0) pts.reverse();
  return pts;
}

export function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [r0, z0] = pts[i], [r1, z1] = pts[(i + 1) % pts.length];
    s += r0 * z1 - r1 * z0;
  }
  return s / 2;
}

/** Volume of the full turn by Pappus: 2π times the first moment of the profile about the axis. */
export function pappusVolume(pts) {
  let m = 0;
  for (let i = 0; i < pts.length; i++) {
    const [r0, z0] = pts[i], [r1, z1] = pts[(i + 1) % pts.length];
    m += (r0 + r1) * (r0 * z1 - r1 * z0);
  }
  return (2 * Math.PI * Math.abs(m)) / 6;
}

/**
 * The printable mesh: a full turn, every vertex shared, closed. Points on the
 * axis become a single vertex rather than a ring of coincident ones, so the mesh
 * is a proper 2-manifold that a slicer can trust.
 */
export function revolve(profile, segs = SEGMENTS) {
  const pts = tidy(profile);
  const onAxis = pts.map(([r]) => r < 1e-9);
  const base = [];
  let nv = 0;
  for (let i = 0; i < pts.length; i++) { base.push(nv); nv += onAxis[i] ? 1 : segs; }
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i < pts.length; i++) {
    const [r, z] = pts[i];
    if (onAxis[i]) { positions.set([0, 0, z], base[i] * 3); continue; }
    for (let k = 0; k < segs; k++) {
      const t = (2 * Math.PI * k) / segs;
      positions.set([r * Math.cos(t), r * Math.sin(t), z], (base[i] + k) * 3);
    }
  }
  const tris = [];
  const v = (i, k) => (onAxis[i] ? base[i] : base[i] + (k % segs));
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    if (onAxis[i] && onAxis[j]) continue;
    for (let k = 0; k < segs; k++) {
      // anticlockwise loop, outward normals: see the note in displayGeometry
      if (!onAxis[i] && !onAxis[j]) tris.push(v(i, k), v(i, k + 1), v(j, k + 1), v(i, k), v(j, k + 1), v(j, k));
      else if (onAxis[i]) tris.push(v(i, k), v(j, k + 1), v(j, k));
      else tris.push(v(i, k), v(i, k + 1), v(j, k));
    }
  }
  return { positions, indices: Uint32Array.from(tris), profile: pts };
}

/**
 * What the preview draws: each edge of the profile gets its own band with the
 * edge's own normal, so the corners of a groove stay crisp instead of being
 * smoothed across. `t0`..`t1` is the arc to turn through; the section view turns
 * half a circle and lays the profile itself over the cut.
 *
 * Going anticlockwise round the loop the solid is on the left, so the outward
 * normal of an edge heading (dr, dz) is (dz, -dr).
 */
export function displayGeometry(profile, t0 = 0, t1 = 2 * Math.PI, segs = SEGMENTS) {
  const pts = tidy(profile);
  const n = Math.max(8, Math.round((segs * Math.abs(t1 - t0)) / (2 * Math.PI)));
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i < pts.length; i++) {
    const [r0, z0] = pts[i], [r1, z1] = pts[(i + 1) % pts.length];
    if (r0 < 1e-9 && r1 < 1e-9) continue;
    const L = Math.hypot(r1 - r0, z1 - z0);
    const nr = (z1 - z0) / L, nz = -(r1 - r0) / L;
    const start = pos.length / 3;
    for (let k = 0; k <= n; k++) {
      const t = t0 + ((t1 - t0) * k) / n, c = Math.cos(t), s = Math.sin(t);
      pos.push(r0 * c, r0 * s, z0, r1 * c, r1 * s, z1);
      nrm.push(nr * c, nr * s, nz, nr * c, nr * s, nz);
    }
    for (let k = 0; k < n; k++) {
      const a = start + 2 * k, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, d, a, d, b);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: Uint32Array.from(idx) };
}

export function meshStats(positions, indices) {
  let vol = 0, area = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a];
      if (v < lo[a]) lo[a] = v;
      if (v > hi[a]) hi[a] = v;
    }
  for (let t = 0; t < indices.length; t += 3) {
    const p = indices[t] * 3, q = indices[t + 1] * 3, r = indices[t + 2] * 3;
    const ax = positions[p], ay = positions[p + 1], az = positions[p + 2];
    const bx = positions[q], by = positions[q + 1], bz = positions[q + 2];
    const cx = positions[r], cy = positions[r + 1], cz = positions[r + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return { volume: vol, area, min: lo, max: hi, tris: indices.length / 3, verts: positions.length / 3 };
}

export function toSTL(positions, indices, header = 'spar buoy printed part') {
  const n = indices.length / 3;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  for (let i = 0; i < Math.min(80, header.length); i++) dv.setUint8(i, header.charCodeAt(i) & 0x7f);
  dv.setUint32(80, n, true);
  let o = 84;
  for (let t = 0; t < indices.length; t += 3) {
    const p = indices[t] * 3, q = indices[t + 1] * 3, r = indices[t + 2] * 3;
    const ax = positions[p], ay = positions[p + 1], az = positions[p + 2];
    const bx = positions[q], by = positions[q + 1], bz = positions[q + 2];
    const cx = positions[r], cy = positions[r + 1], cz = positions[r + 2];
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    dv.setFloat32(o + 12, ax, true); dv.setFloat32(o + 16, ay, true); dv.setFloat32(o + 20, az, true);
    dv.setFloat32(o + 24, bx, true); dv.setFloat32(o + 28, by, true); dv.setFloat32(o + 32, bz, true);
    dv.setFloat32(o + 36, cx, true); dv.setFloat32(o + 40, cy, true); dv.setFloat32(o + 44, cz, true);
    dv.setUint16(o + 48, 0, true);
    o += 50;
  }
  return buf;
}
