[&larr; Printed parts](../README.md)

# Pipe coupler

Joins two lengths of the 25 × 1.5 mm pipe end to end.

It lives **inside** the pipe. A spigot goes into each end with two 18 × 2 rings,
and between the spigots a 4 mm collar takes the two pipe ends square. The
collar is 0.2 mm under the pipe's outside diameter, so the joint is flush: the
foam discs, drilled to the pipe, still slide straight over it, and there is
nothing proud to catch the water.

| | |
|---|---|
| print file | `pipe-coupler.stl`, test piece `pipe-coupler-test.stl` |
| size | ⌀24.8 × 60 mm |
| mass | 23.2 g in PETG at 100 % infill, 25.8 g solid |
| rings | 4 × 18 × 2 mm |
| pins | ⌀5.5 mm (M5 clearance), one each side, centred 8.5 mm from each pipe end; printed, with a notch on the collar at both ends of their line |
| pipe length | the collar adds **4 mm**: cut the two pieces to total 4 mm less than the pipe |

## Put it at the seal

`lake-1m` is flooded up to the top of the foam, 48.0 cm up, and sealed above
it, so the pipe needs a bulkhead there anyway. The coupler is solid through the
middle, between its two blind bores, which makes it one. **Put the joint there
and the coupler is the seal**: cut a 47.8 cm lower piece and a 77.2 cm upper
one, and with the collar between them that is the 125.4 cm pipe, the collar
centred on the top of the foam. Nothing else has to be glued or plugged into the
bore.

Then the lower half of the coupler sits in the flooded pipe, where water
surrounds it anyway. Only the upper pair of rings keeps the lake out of the
sealed pipe. The lower pair has lake on both sides of it and seals nothing; it
holds the joint straight and grips.

Two things follow:

- **Vent the flooded pipe just below the spigot.** Water comes in at the bottom,
  and the air it pushes up collects under the coupler. Drill a ⌀3 hole through
  the lower pipe about 30 mm below the collar, just past the spigot's tip, or a
  bubble stays trapped there and floats the buoy by however much it holds.
- The lower pin goes under the top foam disc, so use a flush pin there
  (stainless rod cut to the pipe diameter and epoxied), not a bolt.
- Nothing here stops the foam floating up the pipe. The
  [foam stop](../foam-stop/README.md) does, on the lower pin, and it moves the
  joint 22.3 mm up: a 50.0 cm lower piece and a 75.0 cm upper one. The lower
  pin then goes through the stop, flush with it, and the upper pin can be a bolt.

## Elsewhere in the pipe

- **Anywhere in the sealed part:** as it comes. With its bores blind, the
  coupler also splits the sealed pipe into two separate chambers, so a leak in
  one does not flood the other.
- **In the flooded part:** tick *Bore right through* so the water can pass, and
  leave the pins out. Through the land, a pin hole would meet the bore. The
  preview says so.

## Lightening bores

A ⌀10 blind bore runs into each spigot from its tip, the same diameter and depth
both sides, and saves 2.6 g. Four knobs on the *Lightening bores* tab set them:

- **diameter**, held to leave 2 mm of wall under the groove floors. 0 makes the
  coupler solid.
- **depth**, from each tip. It never gets closer than 2 mm to the pin hole, or
  than half the *Bulkhead* to the middle of the collar, whatever you ask for, so
  a bore cannot reach the other pipe or a pin hole. By default it goes as deep
  as that allows: 14.8 mm, which leaves 30.5 mm of solid between the two. With
  no pins the bores go right in to the 4 mm bulkhead.
- **lower bore end slope**. As the part prints, the upper bore ends in a floor
  and the lower one in a ceiling, so the upper one always ends flat and only the
  lower one has a slope. 45°, the default, ends it in a cone with nothing to
  bridge. 0 ends it flat, a ⌀10 bridge, for 0.4 g more saved. In between, the
  preview says it is neither.

At the seal the lower bore opens down into the flooded pipe, and it traps
0.9 cm³ of air under the bulkhead. Tiny, but it is lift the model does not have;
the preview says how much, and a solid coupler traps none.

## Strength

In bending, the weakest section is the pin hole: the ⌀21.7 spigot with a ⌀5.5
hole through it has a section modulus of 572 mm³, a little less than the pipe's
own 614 (the ⌀18.9 groove floor round the ⌀10 bore has 609, solid it has 660).
The pipe is drilled there too, down to 432, but it is PVC. Printed PETG pulled
across its layers is roughly half as strong as PVC, so the joint is the weak
point of the pipe. Carry the buoy upright, or supported either side of the
joint. Held flat by the top with the ball on the other end, a joint at the seal
carries about 12 N·m, around 21 MPa at the pin hole. That is closer to what
PETG's layers will take than is comfortable.

## Test piece

`pipe-coupler-test.stl`: 12 mm spigots, one ring a side, no pins, 13 g. Push two
pipe offcuts on. They should go on with a firm push by hand and seat against the
collar, and a fingernail run across the joint should not catch the collar.
