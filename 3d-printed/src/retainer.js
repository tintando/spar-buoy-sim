// The mast screw and what holds it: the geometry both the stick adapter and the
// mast screw tab draw from.
//
// The screw stands head down on the floor of the socket, thread up, and the
// mast screws onto the thread. A ridge across the floor sits in the cut under
// the head, so the screw cannot turn while the mast is screwed on or off. A
// carriage slides in from the side through a window in the socket wall, and its
// forked arm lies over the head, round the shaft, so the screw cannot lift out.
// The mast's end then sits on the carriage.
//
// What holds the carriage down is the socket itself. Along both walls a 45°
// wedge comes out over the carriage, whose top edges are cut to the same 45°,
// so a pull on the arm goes into the walls either side of the screw, not just
// into the window at one end. The window is the same shape through the wall.
//
// Frame: as fitted, socket axis along z, the floor at z = 0 and the mouth up.
// The window is on the -x side and the carriage slides in along +x. The ridge
// runs along y, so the fork's slot -- along x -- crosses it.
//
// Across the slide, at the screw (y across, z up):
//
//        wall ─┐       gap       ┌─ wall      mast's end sits on the lot
//              │▒▒▒▒▒◣       ◢▒▒▒▒▒│
//              │▒▒▒▒◤╱ carr- ╲◥▒▒▒▒│        ◣◢ the wedges; ╱╲ the carriage's
//              │▒▒▒▒│╱ iage   ╲│▒▒▒▒│           45° edges, just under them
//              │▒▒▒▒│ ┌── head ──┐│▒▒▒▒│
//      ────────┴────┴─┴────▲─────┴┴────┴──────── floor, the ridge ▲ in the cut

import { Manifold, box, cyl, lathe, prismX } from './csg.js';

/** The screw as a lathe profile, head on z = 0. */
export function screwProfile(P) {
  const hh = P.scHeadH, sh = hh + P.scShaftH, top = sh + P.scThreadH;
  return [[0, 0], [P.scHeadD / 2, 0], [P.scHeadD / 2, hh], [P.scShaftD / 2, hh],
    [P.scShaftD / 2, sh], [P.scThreadD / 2, sh], [P.scThreadD / 2, top], [0, top]];
}

// A section across the slide, symmetric about y = 0: `yb` wide a side from the
// floor up to where its 45° starts, `yt` a side at the top, `h` tall.
function section(yb, yt, h) {
  const b = Math.min(yb, yt + h);                 // a steep enough 45° reaches the floor first
  const z1 = yt + h - b;
  const pts = [[-b, 0], [b, 0], [b, z1], [yt, h], [-yt, h], [-b, z1]];
  return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9);
}

/**
 * The numbers, and what is wrong with them. `Rb` is the socket bore's radius
 * and `Ro` the outside's, both where the window goes.
 */
export function layout(P, { Rb, Ro }) {
  const warn = [], note = [];
  const c = P.crClear;
  const headR = P.scHeadD / 2;
  const zArm = P.scHeadH + P.crHeadGap;            // underside of the arm
  const Hc = zArm + P.crArm;                       // top of the carriage: the mast's end sits here
  const Hw = Hc + c;                               // the window
  const halfW = P.crWidth / 2, yC = halfW - c;     // window, and carriage, half widths at the floor
  const gap = P.crGap / 2;                         // half the gap between the wedges' tips
  // The carriage's 45° is `c` under the wedges', measured square to it, so it
  // meets the top that much further in.
  const yT = gap - c * Math.SQRT2;
  const slot = P.scShaftD + P.crSlotClear;
  const pocket = headR + P.crHeadRoom;
  const shoulder = P.scHeadH + P.scShaftH;         // where the thread starts
  const top = shoulder + P.scThreadH;
  const ridgeW = P.scCutW - P.rgClear, ridgeH = P.scCutDepth - P.rgClear;
  // the channel the carriage slides in: the window, and between the wedges
  const channel = section(halfW, gap - c, Hw);
  const shape = section(yC, yT, Hc);
  const z1 = shape[2][1];                          // where the carriage's 45° starts
  const hold = yC - gap;                           // how far each wedge reaches over it
  const underWedge = Math.min(halfW, gap + Hc - P.scHeadH);   // room across, level with the head's top
  // across the bore at the window's edge, and out to the outside there
  const xIn = -Math.sqrt(Math.max(0, Rb * Rb - halfW * halfW));
  const xOut = -Math.sqrt(Math.max(0, Ro * Ro - halfW * halfW));
  const xTip = Math.sqrt(Math.max(0, (Rb - c) ** 2 - yC * yC));   // how far the prongs reach

  if (Hc > shoulder + 1e-9)
    warn.push(`The carriage is ${Hc.toFixed(2)} mm tall and the thread starts ${shoulder.toFixed(2)} mm up: the slot (${slot.toFixed(1)} mm) cannot pass the thread, so the carriage will not go in. Thin the arm or the gap over the head.`);
  if (halfW > Rb - 0.5)
    warn.push(`A ${P.crWidth} mm window is as wide as the ⌀${(2 * Rb).toFixed(1)} socket: there is no wall left beside it. Narrow it.`);
  if (hold < 0.5)
    warn.push(`The wedges, ${P.crGap} mm apart, reach only ${hold.toFixed(2)} mm over a ${(2 * yC).toFixed(1)} mm carriage: nothing holds it down but the window. Close the gap or widen the window.`);
  if (yT < slot / 2 + 1)
    warn.push(`Between the wedges the carriage is only ${(2 * yT).toFixed(1)} mm across on top, round a ${slot.toFixed(1)} mm slot: the prongs have nothing left. Open the gap.`);
  if (underWedge < headR + 0.2)
    warn.push(`Under the wedges there is ${(2 * underWedge).toFixed(1)} mm across level with the top of the head, and the head is ⌀${P.scHeadD}: it does not fit. Widen the window or open the gap.`);
  if (P.crWidth < P.scHeadD * 0.75)
    note.push(`The window is ${P.crWidth} mm wide and the head ⌀${P.scHeadD}: the prongs only cover the head out to ${yC.toFixed(1)} mm from the middle.`);
  if (xTip < slot / 2 + 1)
    warn.push(`The prongs reach only ${xTip.toFixed(1)} mm past the shaft: the socket is too small for a ${P.crWidth} mm wide carriage to hold the shaft.`);
  if (ridgeH - P.crHeadGap < 0.3)
    warn.push(`Lifted ${P.crHeadGap} mm to the arm, the head keeps only ${(ridgeH - P.crHeadGap).toFixed(2)} mm on the ridge: it can turn off it. Close the gap over the head or raise the ridge.`);
  if (ridgeW <= 0.4 || ridgeH <= 0.2)
    warn.push(`The ridge comes out ${ridgeW.toFixed(2)} × ${ridgeH.toFixed(2)} mm, too small to print or to stop the screw.`);
  if (-pocket < xIn + 0.5)
    note.push(`The head, ⌀${P.scHeadD} with ${P.crHeadRoom} mm round it, reaches the window: the carriage has no foot inside the socket, only its arm.`);
  if (pocket > Rb - 0.2)
    warn.push(`The head, ⌀${P.scHeadD} with ${P.crHeadRoom} mm round it, does not fit the ⌀${(2 * Rb).toFixed(1)} socket.`);

  // the dimple: a spherical cap on each side of the carriage, in a pocket in
  // the window's side, halfway through the wall and halfway up its square side
  const dh = P.crDimple, dd = P.crDimpleD;
  const dimple = dh > 0 ? {
    h: dh, d: dd, R: (dd * dd / 4 + dh * dh) / (2 * dh),
    x: (xIn + xOut) / 2, z: z1 / 2,
  } : null;
  if (dimple && dd > xIn - xOut - 0.6)
    warn.push(`A ⌀${dd} dimple does not fit the ${(xIn - xOut).toFixed(1)} mm of wall beside the window.`);
  if (dimple && dd > z1 - 0.4)
    warn.push(`A ⌀${dd} dimple does not fit the ${z1.toFixed(1)} mm of square side under the carriage's 45°.`);
  if (dimple && dh <= c)
    note.push(`A ${dh} mm dimple with ${c} mm of side clearance does not catch: it only centres the carriage. Glue it.`);

  return { c, headR, zArm, Hc, Hw, halfW, yC, yT, gap, hold, channel, shape, z1, slot, pocket, shoulder, top,
    ridgeW, ridgeH, xIn, xOut, xTip, dimple, warn, note, reach: top - Hc };
}

// the dimple's cap on the +y or -y side, grown by `grow` all round
function cap(L, side, grow = 0) {
  const { R, h, x, z } = L.dimple;
  const y0 = L.yC + h - R;                       // sphere centre, inside the carriage
  const s = Manifold.sphere(R + grow, 48).translate([x, y0, z]);
  const keep = box(x - R - 1, x + R + 1, L.yC - 0.01, L.yC + h + grow + 0.01, z - R - 1, z + R + 1);
  const one = s.intersect(keep);
  return side > 0 ? one : one.mirror([0, 1, 0]);
}

/**
 * The retainer built into the adapter's body. `at` takes a solid from this
 * frame to the body's. The part of the socket under the mast's end is filled,
 * then the channel is cut back out of it -- through the wall for the window,
 * across the socket between the wedges -- the ridge laid on the floor, and the
 * dimples' pockets cut.
 */
export function intoAdapter(body, L, { Rb, Ro }, at) {
  const fill = cyl(Rb + 0.2, -0.5, L.Hc);
  const run = prismX(L.channel, -Ro - 1, Rb + 1);
  const cut = run.intersect(cyl(Rb, -1, L.Hw + 1).add(box(-Ro - 1, -2, -Rb, Rb, -1, L.Hw + 1)));
  const ridge = box(-L.ridgeW / 2, L.ridgeW / 2, -Rb - 0.3, Rb + 0.3, -0.5, L.ridgeH);
  let m = body.add(at(fill)).subtract(at(cut)).add(at(ridge));
  if (L.dimple) for (const s of [1, -1]) m = m.subtract(at(cap(L, s, 0.12)));
  return m;
}

/** The carriage, slid home. */
export function carriage(L, { Rb, Ro }) {
  const { c, Hc, zArm } = L;
  let m = prismX(L.shape, -Ro - 2, Rb);
  // at its far end it stays `c` clear of the bore; out in the window it is flush
  const room = cyl(Rb - c, -1, Hc + 1).add(box(-Ro - 2, -Rb / 2, -Rb, Rb, -1, Hc + 1));
  m = m.intersect(room).intersect(cyl(Ro, -1, Hc + 1));
  // under the arm, only the foot, square across and clear of the head (and so
  // of the ridge, which runs under the head)
  m = m.subtract(box(-L.pocket, Rb + 2, -Rb - 2, Rb + 2, -1, zArm));
  m = m.subtract(cyl(L.slot / 2, -1, Hc + 1).add(box(0, Rb + 2, -L.slot / 2, L.slot / 2, -1, Hc + 1)));
  if (L.dimple) for (const s of [1, -1]) m = m.add(cap(L, s));
  return m;
}

/** The screw, resting on the floor with its cut on the ridge. */
export function screw(P) {
  return lathe(screwProfile(P))
    .subtract(box(-P.scCutW / 2, P.scCutW / 2, -P.scHeadD, P.scHeadD, -1, P.scCutDepth));
}

export function rows(P, L) {
  return [
    ['Screw', `head ⌀${P.scHeadD} × ${P.scHeadH} · shaft ⌀${P.scShaftD} × ${P.scShaftH} · thread ⌀${P.scThreadD} × ${P.scThreadH}`],
    ['Ridge', `${L.ridgeW.toFixed(2)} wide × ${L.ridgeH.toFixed(2)} tall, across the floor, in a ${P.scCutW} × ${P.scCutDepth} cut`],
    ['Wedges', `45° along both walls, ${P.crGap} apart at the tips · over the carriage ${L.hold.toFixed(2)} mm a side`],
    ['Window', `${P.crWidth} wide at the floor, ${(2 * (L.gap - L.c)).toFixed(1)} across the top, ${L.Hw.toFixed(2)} tall`],
    ['Carriage', `${(2 * L.yC).toFixed(1)} wide, ${(2 * L.yT).toFixed(1)} on top × ${L.Hc.toFixed(2)} tall, 45° from ${L.z1.toFixed(2)} up · arm ${P.crArm} thick, ${P.crHeadGap} mm over the head`],
    ['  slot', `${L.slot.toFixed(1)} wide round the ⌀${P.scShaftD} shaft · prongs reach ${L.xTip.toFixed(1)} mm past its centre`],
    ['  kept in by', L.dimple ? `a ⌀${L.dimple.d} × ${L.dimple.h} dimple each side, in a pocket in the window` : 'glue only'],
    ['Mast end', `${L.Hc.toFixed(2)} mm above the floor, on the carriage and the wedges · the screw reaches ${L.reach.toFixed(2)} mm into the mast`],
  ];
}
