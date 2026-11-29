[&larr; Printed parts](../README.md)

# Stick adapter

Caps the top of the pipe and holds the 23.17 mm stick. The stick screws onto
the [mast screw](../mast-screw/README.md) in the bottom of the socket.

The stick is wider than the pipe's 22 mm bore, so it cannot go inside. The
adapter takes the stick in a **socket** on top and goes into the pipe on a
**spigot** underneath. Between the two is a solid **bulkhead**, and that is what
seals the top of the pipe. Whatever reaches the socket (the stick, rain, a wave
over the top) never gets near the sealed pipe. Only the spigot's rings and the
solid plastic behind them keep the pipe dry.

| | |
|---|---|
| print file | `stick-adapter.stl`, test piece `stick-adapter-test.stl`, both spigot-down as fitted |
| size | ⌀29.6 × 67.3 mm |
| mass | 24.0 g in PETG at 100 % infill |
| rings | 2 × 23 × 2 mm on the stick, 2 × 18 × 2 mm into the pipe |
| socket | ⌀23.47, 30 mm deep to the stick's end, then 6.3 mm more to the floor |
| mast screw | a ridge across the floor, 45° wedges along the walls, and a window for the carriage |
| spigot | ⌀21.70, 28 mm into the pipe |
| pin | ⌀5.5 mm (M5 clearance) through pipe and spigot, centred 8.5 mm below the pipe end; printed across the spigot, with a notch outside at both ends of its line |
| air vent | ⌀2 mm through the socket wall, 28.5 mm in from the mouth, drilled |

## The socket

The two stick rings sit near the mouth and near the bottom, 19 mm apart. That
spread is what stops the stick nodding under the camera's leverage: one ring
alone would be a pivot. The rings grip, and 0.15 mm a side of clearance between
them is only there so the stick goes in.

Below the stick is the [mast screw](../mast-screw/README.md): the screw stands
on the floor, keyed by a ridge, and a carriage slid in through a window in the
wall traps its head, held down by 45° wedges along the socket walls. The stick's end sits on the carriage, 6.3 mm up. The
socket goes that much deeper than *Socket depth*, so the stick still goes 30 mm
in. With *Build it into the stick adapter* off, the socket ends flat at 30 mm and
the stick bottoms on it.

**The vent** is needed if the stick's end is closed, with a cap or a plug. Once
the first ring seals, the air under the stick has nowhere to go, and pushing the
stick home would mean squashing about 10 cm³ of it into nothing. The vent sits
below the lower ring, so it lets that air out without costing the grip. It is on
the socket side of the bulkhead, so it costs the pipe seal nothing. If the stick
is an open tube, skip it.

Keep *Socket depth* within the part of the stick that is truly round and
straight. Measure the stick 30 mm up from its base as well as at the end.

## The spigot

It is the same spigot as the coupler's, from the shoulder down:

- a **pin land**: plain spigot, where the ⌀5.5 pin hole is printed through. It
  runs across the window's line, so its notches stay clear of the window. It is
  between the pipe end and the first ring, which is already on the lake side of
  the seal, so a hole there lets nothing new in.
  *Pin to first ring* sets how much solid spigot is left between the hole and
  the first groove, 2 mm by default.
- **two grooves** with 18 × 2 rings.
- a **lead-in** at the tip, about 20°, so the pipe's chamfered edge rides up it.

A ⌀10 **lightening bore** runs up from the tip. It is inside the sealed pipe,
so it is air either way, and it saves 2 g where grams cost the most. Three knobs
on the *Lightening bore* tab set it:

- **diameter**, held to leave 2 mm of wall under the groove floors.
- **depth**, from the tip. It never gets closer than 2 mm to the pin hole, or
  than the bulkhead to the socket, whatever you ask for, so it cannot reach the
  inside of the pipe. By default it goes as deep as that allows: 14.8 mm.
- **end slope**. 45°, the default, ends it in a cone that prints with nothing
  to bridge. 0 ends it flat, a ⌀10 bridge as it prints, for 0.3 g less. In
  between, the preview says it is neither.

The shoulder sits 3 mm past the end of the socket: that is the bulkhead.

## Which way up

It prints as it is fitted: spigot on the bed, socket opening upwards. So that
nothing needs support:

- the shoulder is a ceiling. It keeps a flat seat reaching 0.8 mm out from
  the spigot's corner, a 0.8 mm overhang, and rises at 45° from there to the
  outside. The seat has to stay flat for the pipe end to sit on, but it need
  not cover the whole 1.5 mm wall. The pipe end sits on 0.8 mm of it, from
  0.35 mm in from the bore, and the 45° clears the rest. The pins take the
  loads, so the seat only has to stop the pipe. *Pipe seat* sets the width:
  1.15 covers the wall right out to the pipe's outside, a 1.15 mm overhang.
  Where the socket is much wider than the pipe, the flat has to reach further
  out to leave the socket its wall, and the preview warns when that passes
  2 mm.
- every groove has its 45° side on top.
- the lightening bore ends in a 45° cone, so it has no ceiling either.

- the mast screw's wedges are 45° underneath, and its window's top is a 10.2 mm
  bridge with 45° sides.

It stands 67 mm tall on the ⌀20 spigot tip, so give it a brim.

Untick *Print as fitted* and it prints mouth-down instead, standing on the
whole ⌀29.6 socket rim with the shoulder facing up. The end of the socket is
then a ⌀23.5 bridge, with the ridge hanging from it, the window's bottom edge
is a 16 mm bridge, and the wedges face the wrong way.

## Weight

Everything here is above the water. With the 21.6 g it weighed before the mast
screw on top of the pipe, the lens
comes down from 100.0 to 95.6 cm and GM from 17.5 to 16.9 cm; see
[Weight](../README.md#weight). The mass in the readout moves as you change
things: the socket's wall, its depth and the spigot's length are what it is made
of.

**Lift the buoy by the pipe, not by the stick or the camera.** The pin keeps
the adapter on the pipe and the mast screw keeps the stick in the socket, but
the screw is there to stop the stick lifting out, not to carry the ballast.

## Test piece

`stick-adapter-test.stl`: a 14 mm socket and a 12 mm spigot, one ring each, no
pin and no bore, with the mast screw's ridge, wedges and window, 14 g. It tries the
carriage as well. Push it onto the stick and into a pipe offcut. Both
should go home with a firm push by hand and not twist loose.
