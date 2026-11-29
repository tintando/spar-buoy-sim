import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { PARTS, GROUPS, PARAMS, DEFAULTS, sanitise, shows, partById } from './parts.js';
import { revolve, displayGeometry, pappusVolume, tidy, toSTL, meshStats } from './lathe.js';
import { csg, fromMesh, toMesh } from './csg.js';

const STORE = 'spar-printed/params';
const PART_KEY = 'spar-printed/part';
const OPEN = 'spar-printed/readout-open';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

let P = (() => { try { return sanitise(JSON.parse(get(STORE) || '{}')); } catch { return { ...DEFAULTS }; } })();
let part = partById(get(PART_KEY));
const save = () => put(STORE, JSON.stringify(P));

// ------------------------------------------------------------------ tabs
const tabs = document.getElementById('tabs');
for (const p of PARTS) {
  const b = document.createElement('button');
  b.textContent = p.PART.title;
  b.dataset.id = p.PART.id;
  b.addEventListener('click', () => {
    part = p; put(PART_KEY, p.PART.id);
    if (p.PART.pose) poseSel.value = p.PART.pose;
    showPart(); rebuild(true);
  });
  tabs.appendChild(b);
}

// -------------------------------------------------------------- controls
const controls = document.getElementById('controls');
const widgets = {};
const groupEls = {};
for (const g of GROUPS) {
  const det = document.createElement('details');
  det.open = g.open;
  det.innerHTML = `<summary>${g.label}</summary>` + (g.note ? `<p class="gnote">${g.note}</p>` : '');
  for (const d of PARAMS.filter((p) => p.group === g.id)) {
    const el = document.createElement('div');
    el.className = 'p' + (d.bool ? ' boolean' : '');
    if (d.bool) {
      el.innerHTML = `<input type="checkbox" id="c_${d.key}"><label for="c_${d.key}">${d.label}</label>`
        + (d.help ? `<div class="hint">${d.help}</div>` : '');
      const cb = el.querySelector('input');
      cb.checked = !!P[d.key];
      cb.addEventListener('change', () => { P[d.key] = cb.checked ? 1 : 0; changed(); });
      widgets[d.key] = { el, set: (v) => { cb.checked = !!v; } };
    } else {
      el.innerHTML = `<div class="top"><label for="n_${d.key}">${d.label}</label>
        <span class="val"><input type="number" id="n_${d.key}" min="${d.min}" max="${d.max}" step="${d.step}"><span class="unit">${d.unit}</span></span></div>
        <input type="range" min="${d.min}" max="${d.max}" step="${d.step}">`
        + (d.help ? `<div class="hint">${d.help}</div>` : '');
      const num = el.querySelector('input[type=number]');
      const rng = el.querySelector('input[type=range]');
      const set = (v) => {
        P[d.key] = Math.min(d.max, Math.max(d.min, v));
        num.value = P[d.key]; rng.value = P[d.key];
        changed();
      };
      num.value = rng.value = P[d.key];
      rng.addEventListener('input', () => set(+rng.value));
      num.addEventListener('change', () => set(+num.value));
      widgets[d.key] = { el, set: (v) => { num.value = v; rng.value = v; } };
    }
    det.appendChild(el);
  }
  groupEls[g.id] = det;
  controls.appendChild(det);
}
const syncWidgets = () => { for (const k in widgets) widgets[k].set(P[k]); };

function showPart() {
  for (const b of tabs.children) b.classList.toggle('on', b.dataset.id === part.PART.id);
  document.getElementById('blurb').textContent = part.PART.blurb;
  document.getElementById('mateName').textContent = part.PART.mate;
  for (const g of GROUPS) groupEls[g.id].style.display = shows(g, part.PART.id) ? '' : 'none';
  for (const d of PARAMS) widgets[d.key].el.style.display = shows(d, part.PART.id) ? '' : 'none';
}

const readoutBox = document.getElementById('readoutBox');
readoutBox.open = get(OPEN) !== 'no';
readoutBox.addEventListener('toggle', () => put(OPEN, readoutBox.open ? 'yes' : 'no'));

document.getElementById('hints').addEventListener('change', (e) =>
  document.body.classList.toggle('nohints', !e.target.checked));
document.getElementById('reset').addEventListener('click', () => {
  P = { ...DEFAULTS }; syncWidgets(); changed();
});
document.getElementById('copy').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText(JSON.stringify(P, null, 2));
  e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1200);
});
document.getElementById('paste').addEventListener('click', () => {
  const t = prompt('Paste settings JSON');
  if (!t) return;
  try { P = sanitise(JSON.parse(t)); syncWidgets(); changed(); }
  catch { alert('That is not settings JSON.'); }
});

// ----------------------------------------------------------------- scene
const holder = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
holder.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14171c);
const camera = new THREE.PerspectiveCamera(34, 1, 1, 4000);
camera.up.set(0, 0, 1);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;

scene.add(new THREE.HemisphereLight(0xa8c4e6, 0x2a2620, 1.1));
const key = new THREE.DirectionalLight(0xfff2e0, 2.1); key.position.set(70, -90, 90); scene.add(key);
const rim = new THREE.DirectionalLight(0x8fb6ff, 0.8); rim.position.set(-80, 60, 20); scene.add(rim);
const under = new THREE.DirectionalLight(0xffd9a0, 0.35); under.position.set(20, -40, -60); scene.add(under);

const COLORS = { part: 0xe0b070, cut: 0xb98a4c, pipe: 0x8d949c, stick: 0x59626e, ring: 0x2a2d33,
  carriage: 0x5fbf6a, carriageCut: 0x3f8f4a, screw: 0xb4bcc6, screwCut: 0x7d858f, foam: 0xd9e4ec, coupler: 0x8e9db3 };
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.02, side: THREE.DoubleSide, ...extra });
const MAT = {
  part: std(COLORS.part, { roughness: 0.52 }),
  partCut: std(COLORS.cut, { roughness: 0.8 }),
  pipe: std(COLORS.pipe, { roughness: 0.35, metalness: 0.3 }),
  stick: std(COLORS.stick, { roughness: 0.4, metalness: 0.4 }),
  ring: std(COLORS.ring, { roughness: 0.6 }),
  carriage: std(COLORS.carriage, { roughness: 0.5 }),
  carriageCut: std(COLORS.carriageCut, { roughness: 0.8 }),
  screw: std(COLORS.screw, { roughness: 0.3, metalness: 0.7 }),
  screwCut: std(COLORS.screwCut, { roughness: 0.6, metalness: 0.3 }),
  adapter: std(COLORS.part, { roughness: 0.52 }),
  foam: std(COLORS.foam, { roughness: 0.9 }),
  coupler: std(COLORS.coupler, { roughness: 0.55 }),
};
// each kind of thing: its material, and the one its cut faces get
const KIND = {
  part: [MAT.part, MAT.partCut], adapter: [MAT.adapter, MAT.partCut],
  carriage: [MAT.carriage, MAT.carriageCut], screw: [MAT.screw, MAT.screwCut],
  coupler: [MAT.coupler], pin: [MAT.screw, MAT.screwCut], foam: [MAT.foam],
  pipe: [MAT.pipe], stick: [MAT.stick], ring: [MAT.ring],
};
function fade(mat, a) {
  mat.opacity = a;
  mat.transparent = a < 1;
  mat.depthWrite = a >= 1;
  mat.needsUpdate = true;
}

// Everything hangs off one group, so "as fitted" is a single turn of it.
const assembly = new THREE.Group();
scene.add(assembly);
const bed = new THREE.GridHelper(120, 12, 0x3f4a58, 0x252c35);
bed.rotation.x = Math.PI / 2;
scene.add(bed);

const poseSel = document.getElementById('pose');
const mateMode = document.getElementById('mateMode');
const showRings = document.getElementById('showRings');
const section = document.getElementById('section');
const spin = document.getElementById('spin');
const slideOut = document.getElementById('slideOut');
const cutDir = document.getElementById('cutDir');
for (const el of [poseSel, mateMode, showRings, section, slideOut, cutDir]) el.addEventListener('change', () => rebuild(el === poseSel));

// Where the section cuts, for this rebuild: null, or the axis square to the cut
// plane and which side of it is kept. Along the slide (the default, and all a
// turned part needs) it keeps y >= 0. Across, it keeps the half of x that puts
// the cut face towards the camera, whichever way up the assembly is.
let cut = null;

// A solid of revolution, and when cut, the profile itself laid over each cut face.
function lathe(profile, mat, capMat) {
  const g = new THREE.Group();
  const t0 = !cut || cut.axis === 1 ? 0 : cut.keep > 0 ? -Math.PI / 2 : Math.PI / 2;
  const d = displayGeometry(profile, t0, t0 + (cut ? Math.PI : 2 * Math.PI));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
  geo.setIndex(new THREE.BufferAttribute(d.indices, 1));
  g.add(new THREE.Mesh(geo, mat));
  if (cut) {
    const pts = tidy(profile);
    for (const side of [1, -1]) {
      const shape = new THREE.Shape(pts.map(([r, z]) => new THREE.Vector2(side * r, z)));
      const cap = new THREE.ShapeGeometry(shape);
      cap.rotateX(Math.PI / 2);          // (x, y) of the shape -> (x, z) of the scene, on y = 0
      if (cut.axis === 0) cap.rotateZ(Math.PI / 2);   // ... or onto x = 0
      g.add(new THREE.Mesh(cap, capMat || mat));
    }
  }
  return g;
}

// A solid built by booleans: flat shading across its sharp edges, smooth round
// its curves. Cut, it is trimmed to the same half the lathe draws (y >= 0), and
// the faces the cut made get the cut material.
function creased(positions, indices, cosMax = Math.cos((30 * Math.PI) / 180)) {
  const nt = indices.length / 3, nv = positions.length / 3;
  const fn = new Float32Array(nt * 3);          // area-weighted face normals
  for (let t = 0; t < nt; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    fn[3 * t] = uy * vz - uz * vy; fn[3 * t + 1] = uz * vx - ux * vz; fn[3 * t + 2] = ux * vy - uy * vx;
  }
  const start = new Uint32Array(nv + 1);
  for (const v of indices) start[v + 1]++;
  for (let v = 0; v < nv; v++) start[v + 1] += start[v];
  const fill = start.slice(0, nv), faces = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) faces[fill[indices[i]]++] = (i / 3) | 0;
  const unit = (t) => { const l = Math.hypot(fn[3 * t], fn[3 * t + 1], fn[3 * t + 2]) || 1; return [fn[3 * t] / l, fn[3 * t + 1] / l, fn[3 * t + 2] / l]; };
  const pos = new Float32Array(indices.length * 3), nrm = new Float32Array(indices.length * 3);
  for (let i = 0; i < indices.length; i++) {
    const t = (i / 3) | 0, v = indices[i], [ax, ay, az] = unit(t);
    let sx = 0, sy = 0, sz = 0;
    for (let k = start[v]; k < start[v + 1]; k++) {
      const f = faces[k], [bx, by, bz] = unit(f);
      if (ax * bx + ay * by + az * bz >= cosMax) { sx += fn[3 * f]; sy += fn[3 * f + 1]; sz += fn[3 * f + 2]; }
    }
    const l = Math.hypot(sx, sy, sz) || 1;
    pos.set(positions.subarray(3 * v, 3 * v + 3), 3 * i);
    nrm.set([sx / l, sy / l, sz / l], 3 * i);
  }
  return { pos, nrm };
}

function solid(mesh, mat, capMat, offset) {
  const g = new THREE.Group();
  // slid out first, then cut, so the cut stays where it is
  const m = cut || offset ? csg(() => {
    let s = fromMesh(mesh);
    if (offset) s = s.translate(offset);
    if (cut) s = s.trimByPlane(cut.axis ? [0, cut.keep, 0] : [cut.keep, 0, 0], 0);
    return toMesh(s);
  }) : mesh;
  const { positions: p, indices } = m;
  const onCut = (t) => [0, 1, 2].every((k) => Math.abs(p[indices[3 * t + k] * 3 + cut.axis]) < 1e-4);
  const sets = [[], []];
  for (let t = 0; t < indices.length / 3; t++)
    sets[cut && capMat && onCut(t) ? 1 : 0].push(indices[3 * t], indices[3 * t + 1], indices[3 * t + 2]);
  sets.forEach((ix, k) => {
    if (!ix.length) return;
    const { pos, nrm } = creased(p, Uint32Array.from(ix));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.add(new THREE.Mesh(geo, k ? capMat : mat));
  });
  return g;
}

const bounds = (profile, mesh) => {
  if (mesh) { const s = meshStats(mesh.positions, mesh.indices); return { r: Math.max(...s.max.slice(0, 2).map(Math.abs), ...s.min.slice(0, 2).map(Math.abs)), z: s.max[2] }; }
  const pts = tidy(profile);
  return { r: Math.max(...pts.map(([r]) => r)), z: Math.max(...pts.map(([, z]) => z)) };
};

let model = null, framed = null, drawn = new Set();
function rebuild(reframe = false) {
  const t0 = performance.now();
  model = part.build(P);
  for (const c of [...assembly.children]) {
    assembly.remove(c);
    c.traverse((o) => o.geometry?.dispose());
  }
  const out = slideOut.checked;
  const slides = !!(model.slide || model.mates.some((m) => m.slide));
  const turned = poseSel.value === 'fitted' && model.fitted.flip;
  cut = !section.checked ? null
    : slides && cutDir.value === 'across' ? { axis: 0, keep: turned ? 1 : -1 } : { axis: 1, keep: 1 };
  const [pm, pc] = KIND[part.PART.color || 'part'];
  assembly.add(model.solid ? solid(model.solid, pm, pc, out && model.slide) : lathe(model.profile, pm, pc));
  // a focused tab shows its mates only as fitted: as printed it is the part alone
  const matesShown = mateMode.value !== 'off' && !(model.focus && poseSel.value !== 'fitted');
  fade(MAT.pipe, mateMode.value === 'solid' ? 1 : 0.28);
  fade(MAT.stick, mateMode.value === 'solid' ? 1 : 0.35);
  fade(MAT.adapter, mateMode.value === 'solid' ? 1 : 0.5);
  fade(MAT.foam, mateMode.value === 'solid' ? 1 : 0.3);
  fade(MAT.coupler, mateMode.value === 'solid' ? 1 : 0.55);
  drawn = new Set();
  for (const m of model.mates) {
    // a mate's own rings go with it
    if (m.kind === 'ring' ? !showRings.checked || (m.mate && !matesShown) : !matesShown) continue;
    drawn.add(m.kind);
    const [mm, mc] = KIND[m.kind];
    assembly.add(m.mesh ? solid(m.mesh, mm, mc, out && m.slide) : lathe(m.profile, mm));
  }
  for (const id of ['slideBox', 'cutBox']) document.getElementById(id).style.display = slides ? '' : 'none';

  // as printed, the part stands on the bed at z = 0; as fitted, it is turned
  // the way it sits in the buoy, pipe below
  const { r: rMax, z: zMax } = bounds(model.profile, model.solid);
  const flip = turned;
  assembly.rotation.set(0, flip ? Math.PI : 0, 0);
  assembly.position.set(0, 0, flip ? zMax : 0);
  assembly.updateMatrixWorld(true);
  bed.visible = poseSel.value === 'print';

  if (reframe || framed !== part.PART.id) {
    framed = part.PART.id;
    let c = new THREE.Vector3(0, 0, zMax / 2), rad = 0.5 * Math.hypot(2 * rMax, zMax) + 6;
    if (model.focus) {            // frame everything on show
      const box = new THREE.Box3().setFromObject(assembly);
      const sph = box.getBoundingSphere(new THREE.Sphere());
      c = sph.center; rad = sph.radius + 2;
    }
    const dist = (rad / Math.sin((camera.fov * Math.PI) / 360)) * 0.95;
    orbit.target.copy(c);
    camera.position.copy(c).add(new THREE.Vector3(0.42, -0.86, 0.3).normalize().multiplyScalar(dist));
  }
  readout(performance.now() - t0);
  legend();
}

function readout(ms) {
  const vol = (model.volume ?? pappusVolume(tidy(model.profile))) / 1000;
  const rows = [...model.rows, ['Volume · mass', `${vol.toFixed(2)} cm³ · ${(vol * P.density).toFixed(1)} g at 100 % infill`]];
  document.getElementById('readout').innerHTML = rows
    .map(([a, b]) => {
      const sub = a.startsWith('  ') ? ' class="ind"' : '';
      return `<span${sub}>${a.trim()}</span><b${sub}>${b}</b>`;
    }).join('');
  document.getElementById('messages').innerHTML =
    model.warn.map((w) => `<div class="msg warn">${w}</div>`).join('') +
    model.note.map((n) => `<div class="msg note">${n}</div>`).join('');
  const nw = model.warn.length, nn = model.note.length;
  const badge = document.getElementById('msgCount');
  badge.className = nw ? 'warn' : '';
  badge.textContent = nw ? ` · ${nw} warning${nw > 1 ? 's' : ''}` : nn ? ` · ${nn} note${nn > 1 ? 's' : ''}` : '';
  statusEl.textContent = `${(vol * P.density).toFixed(1)} g · ${ms.toFixed(0)} ms`;
}

const NAMES = { adapter: 'stick adapter', carriage: 'carriage', screw: 'screw', pipe: 'PVC pipe', stick: 'stick', ring: 'o-rings, as squeezed',
  coupler: 'pipe coupler', pin: 'pins', foam: 'top foam disc' };
function legend() {
  const items = [[COLORS[part.PART.color || 'part'], NAMES[part.PART.color] || part.PART.title.toLowerCase()],
    ...[...drawn].map((k) => [COLORS[{ adapter: 'part', pin: 'screw' }[k] || k], NAMES[k]])];
  const hex = (c) => '#' + c.toString(16).padStart(6, '0');
  document.getElementById('legend').innerHTML = items
    .map(([c, label]) => `<span><i style="background:${hex(c)}"></i>${label}</span>`).join('');
}

// a handle for tools/browsercheck.mjs
globalThis.__preview = { get model() { return model; }, get part() { return part.PART.id; }, camera, orbit };

function resize() {
  const w = holder.clientWidth, h = holder.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

let last = performance.now();
(function loop(t) {
  requestAnimationFrame(loop);
  const dt = (t - last) / 1000; last = t;
  if (spin.checked) {
    const a = dt * 0.35, c = Math.cos(a), s = Math.sin(a);
    const p = camera.position.clone().sub(orbit.target);
    camera.position.set(p.x * c - p.y * s, p.x * s + p.y * c, p.z).add(orbit.target);
  }
  orbit.update();
  renderer.render(scene, camera);
})(performance.now());

// ------------------------------------------------------------------ STL
const statusEl = document.getElementById('status');
function changed() { save(); rebuild(); }

document.getElementById('stl').addEventListener('click', () => {
  const m = part.build(P);
  const g = m.solid || revolve(m.profile);
  const stats = meshStats(g.positions, g.indices);
  const stl = toSTL(g.positions, g.indices, `${part.PART.title} for the lake-1m spar buoy`);
  const name = `${m.name}.stl`;
  const url = URL.createObjectURL(new Blob([stl], { type: 'model/stl' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  statusEl.textContent = `saved ${name} · ${(stats.tris / 1000).toFixed(0)}k triangles`;
});

resize();
if (part.PART.pose) poseSel.value = part.PART.pose;
showPart();
rebuild(true);
