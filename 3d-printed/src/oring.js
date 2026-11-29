// O-ring glands for static radial seals, and the ring that goes in each.
//
// Two kinds, named the way the seal trade names them:
//
//   piston  the groove is cut in the male part (a spigot) and the ring seals on
//           the bore it is pushed into. The ring sits stretched on the groove floor.
//   rod     the groove is cut in the female part (a socket) and the ring seals on
//           the rod pushed through it. The ring sits stretched on the rod.
//
// Everything is in millimetres and diameters unless it says radius.

// Metric rings (ISO 3601 / DIN 3771 and the kits sold off them) come in whole
// millimetre inside diameters in each of these sections.
export const SECTIONS = [1.5, 2, 2.5, 3];
const ID_MIN = 3, ID_MAX = 80;

// A ring stretched onto something keeps its volume, so its section thins as the
// square root of how much longer it got.
export const stretchedSection = (cs, stretch) => cs / Math.sqrt(1 + Math.max(0, stretch));

const outside = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0);

// How a given ring sits in a gland sized for it. The depth follows the ring's
// stretched section, which follows the stretch, which -- for a piston gland --
// follows where the floor ends up; a few rounds settle it to well under a micron.
function seat(kind, id, mate, cs, squeeze) {
  let depth = cs * (1 - squeeze), root, stretch, csS;
  for (let i = 0; i < 6; i++) {
    root = kind === 'piston' ? mate - 2 * depth : mate + 2 * depth;
    stretch = kind === 'piston' ? root / id - 1 : mate / id - 1;
    csS = stretchedSection(cs, stretch);
    depth = csS * (1 - squeeze);
  }
  root = kind === 'piston' ? mate - 2 * depth : mate + 2 * depth;
  const squash = kind === 'rod' ? (id + 2 * cs) / root - 1 : 0;
  return { id, depth, root, stretch, csS, squash };
}

// The ring for a groove. A piston ring wants 1–5 % of stretch onto the groove
// floor: enough that it stays put while the spigot goes in, not so much that the
// section thins. A rod ring wants 0–3 % onto the rod, and it must not be so big
// that it has to be squashed round into its groove (more than 3 % and it puckers).
// Each candidate is seated in its own gland before it is judged.
function pickRing(kind, mate, cs, squeeze) {
  let best = null;
  for (let id = ID_MIN; id <= ID_MAX; id++) {
    const s = seat(kind, id, mate, cs, squeeze);
    const cost = kind === 'piston'
      ? outside(s.stretch, 0.01, 0.05)
      : outside(s.stretch, 0, 0.03) + Math.max(0, s.squash - 0.03);
    const tie = Math.abs(s.stretch - 0.02);
    if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) < 1e-9 && tie < best.tie))
      best = { ...s, cost, tie };
  }
  return best;
}

/**
 * Size a gland and choose its ring.
 *
 * `mate` is what the ring seals on: the bore for a piston gland, the rod for a
 * rod gland. `squeeze` is the fraction of the ring's (stretched) section that the
 * gland takes away. `tol` is how far, on a diameter, the print and the thing it
 * fits can be out between them; the squeeze range is quoted over ± that.
 */
export function gland({ kind, mate, cs, squeeze, widthFactor, overhang = Infinity, tol = 0.2 }) {
  const ring = pickRing(kind, mate, cs, squeeze);
  const { depth, root, stretch, squash, csS } = ring;
  const width = cs * widthFactor;
  // The groove prints upright, so its upper side is a shelf over air as deep as
  // the groove. Only `flat` of it is left flat; the rest rises at 45°, which
  // prints clean and opens the groove mouth by `chamfer` along the axis.
  const flat = Math.min(overhang, depth), chamfer = depth - flat;
  const span = width + chamfer;
  const fill = (Math.PI * csS * csS) / 4 / (width * depth + (chamfer * chamfer) / 2);
  const sq = (d) => (csS - d) / csS;
  const g = {
    kind, mate, cs, id: ring.id, od: ring.id + 2 * cs,
    stretch, squash, csS, depth, root, width, flat, chamfer, span, fill,
    squeeze: sq(depth), squeezeLo: sq(depth + tol / 2), squeezeHi: sq(depth - tol / 2), tol,
    warn: [],
  };

  const where = kind === 'piston' ? 'into the pipe' : 'on the stick';
  const pct = (v) => `${(v * 100).toFixed(1)} %`;
  if (kind === 'piston' && stretch < 0)
    g.warn.push(`The ${ring.id} × ${cs} ring ${where} is loose on its groove floor, so it will roll out as the spigot goes in. No whole-mm size fits this bore in a ${cs} mm section; try another section.`);
  if (kind === 'piston' && stretch > 0.06)
    g.warn.push(`The ${ring.id} × ${cs} ring ${where} is stretched ${pct(stretch)} onto its groove floor. Over about 6 % the section thins and the ring ages fast; try another section.`);
  if (kind === 'rod' && stretch > 0.05)
    g.warn.push(`The ${ring.id} × ${cs} ring ${where} is stretched ${pct(stretch)} onto the stick. Over about 5 % it grips hard and ages fast; try another section.`);
  if (kind === 'rod' && squash > 0.03)
    g.warn.push(`The ${ring.id} × ${cs} ring ${where} has to be squashed ${pct(squash)} round to fit its groove and will pucker. Try another section.`);
  if (g.squeezeLo < 0.1)
    g.warn.push(`Squeeze ${where} can fall to ${pct(g.squeezeLo)} if the print and the fit are ${tol / 2} mm apart on each side: too little to seal reliably. Raise the squeeze.`);
  if (g.squeezeHi > 0.32)
    g.warn.push(`Squeeze ${where} can reach ${pct(g.squeezeHi)}: hard to push together, and the ring takes a set. Lower the squeeze.`);
  if (fill > 0.85)
    g.warn.push(`The groove ${where} is ${pct(fill)} full. Rings swell a little in water and need room to go; widen the groove.`);
  if (fill < 0.5)
    g.warn.push(`The groove ${where} is only ${pct(fill)} full, which lets the ring roll as the joint goes together. Narrow the groove, or leave more of its upper side flat.`);
  return g;
}

/**
 * The profile of one groove cut into a surface at radius `rLand`, starting at
 * `a` along a coordinate that runs up the part if `up` is true and down it if
 * not. Points come in order of that coordinate. The floor is always `width`
 * long, and the ring sits on it; the 45° is on whichever side is on top as
 * printed. Returns the points and where the middle of the floor is.
 */
export function grooveCut(rLand, g, a, up) {
  const rf = g.root / 2, x = Math.sign(rLand - rf) * g.flat;
  const { width: b, chamfer: c, span } = g;
  return up
    ? { pts: [[rLand, a], [rf, a], [rf, a + b], [rf + x, a + b], [rLand, a + span]], mid: a + b / 2 }
    : { pts: [[rLand, a], [rf + x, a + c], [rf, a + c], [rf, a + span], [rLand, a + span]], mid: a + c + b / 2 };
}

/**
 * The ring's section as fitted, squashed to the gland depth. The area stays that
 * of the stretched section, so the ellipse widens along the axis as much as it
 * flattens across it. Returned as a closed (r, z) loop centred on z = 0.
 */
export function ringSection(g, n = 40) {
  const a = g.depth / 2;                                  // across the gap
  const b = (g.csS * g.csS) / 4 / a;                       // along the axis
  const rc = g.kind === 'piston' ? g.root / 2 + a : g.root / 2 - a;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    pts.push([rc + a * Math.cos(t), b * Math.sin(t)]);
  }
  return pts;
}

/** The readout lines for a gland: what to check on the print with calipers, and how hard the ring works. */
export function glandRows(g, rod = 'the rod') {
  const pc = (v) => `${(v * 100).toFixed(0)}%`;
  return [
    ['  groove', `⌀${g.root.toFixed(2)} floor, ${g.width.toFixed(2)} wide, ${g.depth.toFixed(2)} deep`],
    ['  upper side', g.chamfer > 1e-9 ? `${g.flat.toFixed(2)} flat, then 45° · mouth ${g.span.toFixed(2)} wide` : `square, a ${g.depth.toFixed(2)} mm overhang`],
    ['  squeeze', `${pc(g.squeeze)} · ${pc(g.squeezeLo)}–${pc(g.squeezeHi)} if ${g.tol / 2} mm out`],
    ['  stretch · fill', `${(g.stretch * 100).toFixed(1)}% on ${g.kind === 'piston' ? 'its floor' : rod} · ${pc(g.fill)} full`],
  ];
}
