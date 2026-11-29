[&larr; Printed parts](../README.md)

# Mast screw

Holds the mast down in the stick adapter. The mast screws onto a screw standing
in the bottom of the adapter's socket, and two features hold the screw:

- a **ridge** across the socket floor sits in the cut under the screw's head, so
  the screw cannot turn while the mast is screwed on or off.
- a **carriage** slides in from the side, through a window in the socket wall.
  Its forked arm lies over the head, round the shaft, so the screw cannot lift out.
- **45° wedges** run along both socket walls and hang over the carriage's
  top edges, which are cut to the same 45°. They hold the carriage down on
  either side of the screw, so the pull goes into the walls right there rather
  than into the window at one end of a cantilever.

The mast's end then sits on top of the carriage and the wedges. The rings on the
stick still seal and hold it straight; the screw only stops it lifting out.

| | |
|---|---|
| print file | `mast-screw-carriage.stl`, upside down as the STL stands |
| size | 26.1 × 16.4 × 6.3 mm |
| mass | 1.4 g in PETG at 100 % infill |
| screw | head ⌀14.4 × 3, shaft ⌀4 × 6.28, thread ⌀6.28 × 4.73, a 2 × 1.09 cut under the head |
| ridge | 1.8 wide × 0.89 tall, right across the floor |
| wedges | 45°, along both walls, tips 10.6 apart; each reaches 2.5 mm over the carriage |
| window | the same shape through the wall: 16 wide at the floor, 10.2 across the top, 6.5 tall |
| carriage | 15.6 wide, 10.0 on top, 6.3 tall, 45° from 3.5 mm up; arm 3 thick, 0.3 over the head; slot 4.4 wide |
| kept in by | a ⌀2.4 × 0.4 dimple each side, or glue |

The wedges, the window and the ridge are part of `stick-adapter.stl`. They are built from
this tab's numbers, and *Build it into the stick adapter* turns them off.

## How it fits together

Seen in section along the slide, window on the left:

```
   wall│ carriage             thread
       ├─────────────────┐    │ │
       │      arm ═══════╪═ ──┘ └── the slot goes round the shaft
       │ foot │ ┌─────────┴─┴─────────┐ head
  ─────┴──────┴─┴──────────▲──────────┴──── floor, the ridge ▲ in the head's cut
```

and across it, at the screw:

```
       wall ─┐       gap       ┌─ wall      the mast's end sits on the lot
             │▒▒▒▒▒◣       ◢▒▒▒▒▒│
             │▒▒▒▒◤╱ carr- ╲◥▒▒▒▒│        ◣◢ the wedges; ╱╲ the carriage's
             │▒▒▒▒│╱ iage   ╲│▒▒▒▒│           45° edges, just under them
             │▒▒▒▒│ ┌── head ──┐│▒▒▒▒│
     ────────┴────┴─┴────▲─────┴┴────┴──────── floor
```

The preview's *cut* menu switches the section between the two.

- The **foot** fills the window and stands on the floor beside the head, 0.5 mm
  clear of its rim.
- The **arm** reaches across over the head. A 4.4 mm slot runs along it and ends
  in a half-circle on the socket's axis, so the prongs cover the head on both
  sides of the shaft out to 7.8 mm.
- The screw can lift only by the 0.3 mm gap over its head. The ridge is 0.89 mm
  tall, so even lifted the head stays keyed on it.
- The **wedges** come out of the walls and stop 10.6 mm apart. That is
  narrower than the head, which is fine: the screw goes down between them
  tilted, and under them the socket opens back out to the window's 16 mm, so
  the head lies flat under the wedges' tips. The carriage is 15.6 mm wide, so
  each wedge covers 2.5 mm of it, 0.2 mm clear, square to the 45°.
- The **carriage top is the mast's seat**, 6.3 mm above the floor, level with
  the wedges' tops. The socket is that much deeper than *Socket depth*, so the
  mast still goes in 30 mm.

For the mast's end to reach the carriage, the screw goes **7.7 mm** into the
mast: the 4.73 mm thread and 3 mm of the plain shaft. The mast's threaded hole
has to be at least that deep. If it is shallower, the mast bottoms on the screw
instead and stands a little proud of the carriage. The screw still holds it
down, because the arm stops the head.

The carriage has to pass under the thread to get in, so the gap over the head
plus the arm can be at most the shaft's 6.28 mm. The preview warns when it is not.

## Printing

The carriage prints **upside down**: the face the mast sits on goes on the bed.
Everything rises straight up from it except its two 45° edges, which lean out
at exactly 45° and print clean.

In the adapter, which prints as fitted:

- the **wedges** are 45° on their undersides and flat on top: nothing to support.
- the **window's top** is a 10.2 mm bridge across a wall 3–4 mm thick, with
  45° sides.
- the **ridge** stands on the floor.
- the **dimple pockets** in the window's sides are about 0.3 mm deep.

## Assembly

1. Drop the screw into the socket, head down, and turn it until the cut drops
   over the ridge.
2. Slide the carriage in through the window, slot first, under the wedges, until
   its outside is flush with the wall. The dimples click into their pockets.
3. If it is glued instead, use a drop of epoxy on the foot. Keep the glue off the
   top of the window's opening: that way air under the mast can get out through
   the window.
4. Screw the mast on. The ridge holds the screw still while you turn it.

**The dimple** sticks out 0.4 mm and the carriage has 0.2 mm of side clearance,
so going in, each bump rides 0.2 mm over the window wall before it drops into
its pocket. If that is too stiff, lower *Dimple height*; at 0.2 mm or less it
only centres the carriage and you should glue it. 0 leaves it plain.

## What the checks prove

`node tools/check.mjs` builds the adapter, the screw and the carriage over a
spread of settings and checks, with solid booleans:

- nothing overlaps as assembled.
- the carriage (without its dimples) slides in from clear outside to home, in
  0.25 mm steps, over the screw as it rests, and touches nothing.
- the screw, lifted 0.05 mm more than the gap over its head, hits the arm.
  Turned 10°, it hits the ridge.
- the carriage, lifted 0.05 mm more than its clearance, hits the wedges right
  over the head, not only the window. With the wedges set too far apart to reach
  it, this check fails, so it is testing something.
- the bulkhead under the floor is whole: the window and the ridge are all on the
  socket side, and the pipe seal is untouched.
- the carriage, upside down, has nothing facing down steeper than 45°.

## Weight

The adapter gets 2.6 g heavier, 24.0 g with the retainer against 21.4 without:
the wedges fill most of the socket under the mast. Add the 1.4 g carriage and
the screw, about 5 g if it is steel. That is roughly 9 g above the water, about
another 1.8 cm of draft; see
[Weight](../README.md#weight).
