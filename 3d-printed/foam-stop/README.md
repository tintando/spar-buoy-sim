[&larr; Printed parts](../README.md)

# Foam stop

Keeps the foam discs from sliding up the pipe.

The discs are drilled to the pipe and they float, so under water all their lift
pushes them up the pipe: 24 N for the five 149 × 30 mm XPS discs. The stop is a
sleeve that slides over the pipe and is held by the
[coupler's](../pipe-coupler/README.md) lower pin, drilled through the sleeve,
the pipe and the coupler's spigot together. Below the pin the sleeve opens out
in a low curve into a flat ⌀70 ring, and the top disc pushes up on the whole of
it. It stands 20 mm tall and stops just short of the joint.

| | |
|---|---|
| print file | `foam-stop.stl`, as it stands |
| size | ⌀70 × 20 mm |
| mass | 17.3 g in PETG at 100 % infill, 3.7 g of it under water |
| bore | ⌀25.40, 0.2 a side over the pipe and the coupler's collar |
| ring on the foam | ⌀70, flat from the bore out, 33.4 cm²; 2 thick at its edge |
| flare | a quarter ellipse, 6 mm up to the ⌀30.4 sleeve |
| pin | the coupler's lower ⌀5.5, 11.8 mm above the foam, 30.4 long, flush both sides |

## The ring

The ring is flat right in to the bore, so the disc bears on the full annulus
from the pipe out to ⌀70, not on an edge. Under the 24 N that is 7 kPa. XPS
takes 200 kPa or more, so the foam is in no danger of being crushed. The width
is there to keep the top disc square on the pipe and to spread the rocking a wave
puts into it. The bottom edge has a 0.5 mm chamfer so it does not dig in when the
disc tilts.

The flare runs from level with the ring at its edge to upright where it meets
the sleeve, so it is stiffest where the bending is. It is kept low: the 24 N
spread over the ring bends a 2 mm plate by next to nothing, and every millimetre
of height lifts the joint and floods another 0.4 g of bore (below). *Ring
diameter*, *Ring thickness* and *Flare height* are the knobs. Every 5 mm more
diameter is about 2 g, but only half a gram of that is left under water.

## Where it puts the joint

The pin is the coupler's lower one, 8.5 mm below the lower pipe's end, and the
foam's top is 11.8 mm below that. So the lower pipe ends 20.3 mm above the foam,
and the collar sits 22.3 mm higher than the coupler README puts it, no longer
centred on the top of the foam:

- cut the **lower pipe 50.0 cm** and the **upper 75.0 cm**. With the 4 mm collar
  that is still the 125.4 cm pipe, and the foam's top stays at 48.0 cm.
- the readout gives both lengths for whatever you set.

That moves the seal 22.3 mm up the bore, and the bore under it floods. That
costs 8.5 g of lift. The stop's own 3.7 g under water adds to it, so together
they are about 2.5 cm more draft; see [Weight](../README.md#weight).

**The upper pin** is now above everything that slides on the pipe: the stop and
the discs both go on from the bottom and stop below the joint. So it no longer
has to be flush, and an M5 bolt with a nyloc nut will do. The stop's top is
0.3 mm below the joint; the preview warns if a longer sleeve would reach the
upper pin.

## Printing

It prints as it is fitted, the ring on the bed. That puts the face the foam
bears on flat on the bed, and from there everything leans in: the flare, the
sleeve, the 45° chamfers. The pin hole runs across, so it is a teardrop with its
point up. Nothing needs support.

## Assembly

1. Join the two pipes with the coupler, and leave the lower pin out for now.
2. Slide the stop on from the bottom end of the pipe, ring down, until its top
   edge is 0.3 mm below the joint (the readout's *to drill*). Turn it so its hole
   lines up with the notch on the coupler's collar, just above it. Its hole is
   then on the coupler's printed hole, 8.5 mm below the lower pipe's end.
3. **Drill through the stop's hole**: ⌀5.5, through the stop and the pipe, into
   the coupler's printed hole and out the far side. The three holes are all the
   same ⌀5.5 teardrop, printed from the one *Pin diameter*, and the drill cleans
   them out to size. Pin it with 5 mm stainless rod cut flush with the sleeve,
   set in epoxy.
4. Slide the foam discs on from the bottom, up against the ring.

The stop only works one way: it stops the foam going **up**. Out of the water the
discs weigh 18 g each and slide back down unless something stops them. A drop
of glue, a cable tie under the bottom disc, or simply the friction of a tight
drilling is plenty for that.

## What the checks prove

`node tools/check.mjs` builds the stop over a spread of settings, with the
coupler, pipes, pins and top disc as the preview draws them, and checks:

- the mesh is closed, and the turned profile matches Pappus.
- it overlaps nothing as fitted.
- without its hole, it slides down the whole coupler and both pipes, 0.5 mm at
  a time, and touches nothing.
- lifted 0.05 mm, it hits the pin. With no pin it does not, so the check is
  testing something.
- the pin hole stays clear of the flare.
- as printed, nothing faces down steeper than 45°.
