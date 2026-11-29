[&larr; Spar buoy simulator](../README.md)

# 3D-printed components

Printable parts for the `lake-1m` buoy. There is one folder per part, holding its
model source and its exported print files:

| part | what it does | print file | mass (PETG, 100 %) | rings |
|---|---|---|---|---|
| [`stick-adapter/`](stick-adapter/README.md) | seals the top of the pipe and holds the stick | `stick-adapter.stl` | 24.0 g | 2 × **23 × 2** on the stick, 2 × **18 × 2** into the pipe |
| [`pipe-coupler/`](pipe-coupler/README.md) | joins two lengths of pipe flush, and can be the seal | `pipe-coupler.stl` | 23.2 g | 4 × **18 × 2** |
| [`mast-screw/`](mast-screw/README.md) | the carriage that traps the screw the mast screws onto | `mast-screw-carriage.stl` | 1.4 g | none |
| [`foam-stop/`](foam-stop/README.md) | pinned with the coupler's lower pin, stops the foam sliding up the pipe | `foam-stop.stl` | 17.3 g | none |

The two turned parts each have a `-test.stl` beside it: a short slice with one
ring each way, 13–14 g, that proves the fit before you commit an hour of printing
to the real thing.

Both parts go into the pipe on **the same spigot**, so what the test piece of one
tells you about the pipe fit holds for the other.

## Running the preview

```bash
node server.mjs          # or: npm start
```

Then open <http://localhost:8174/>. Pick a part along the top; drag any slider and
the model rebuilds at once. The section view is on by default, because the
grooves, the rings as squeezed and the bulkhead are the whole point and none of
them can be seen from outside. **Download STL** saves what is on screen.

The *Mast screw* tab opens as fitted, on the bottom of the socket. *carriage
out* slides the carriage out of its window, and *cut* turns the section across
the slide to show the wedges. The *Foam stop* tab opens as fitted too, on the
coupler with its pins and the top foam disc.

No build step, no dependencies. `three.js` and `manifold-3d` (solid booleans,
WebAssembly) are vendored in `vendor/`.

## What they fit

From `spar/presets.py`, and the measurements taken off the real parts:

| interface | dimension |
|---|---|
| PVC pipe | 25.0 mm OD, 22.0 mm bore (1.5 mm wall) |
| stick | **23.17 mm** at the base, 55 cm long, 126 g |
| seal (top of the foam) | 48.0 cm up from the bottom of the pipe |
| foam discs | 149 mm OD, drilled to 25 mm, 5 × 3 cm from 33.0 cm up |
| camera | 46 × 40 × 120 mm, 204 g, optical centre 10 cm above its bottom |
| ballast | 2.5 kg steel ball, 84.7 mm diameter |

## O-rings

### Shopping list

Metric o-rings, **70 Shore A**, either NBR (nitrile, cheapest, fine in fresh
water) or EPDM (better against sun and ozone). Grease them with **silicone
grease**, never petroleum grease or Vaseline on EPDM, which swells it.

| ring | where | for the parts | with spares |
|---|---|---|---|
| **18 × 2 mm** | into the pipe (both parts) | 6 | 10 |
| **23 × 2 mm** | on the stick (adapter) | 2 | 5 |

The test pieces take one 18 × 2 and one 23 × 2 (adapter) and two 18 × 2
(coupler); the rings come back out and go in the real parts.

### Why these two

A seal like this is a *static radial gland*: a rectangular groove that holds the
ring squashed between its floor and the surface it seals on. Three numbers
decide whether it works, and the model sets all three for you and prints them
in the readout:

- **Squeeze**: how much of the ring's section the gland takes away. 15–25 % is
  the static range. It is set to **20 %**, so a print that is a tenth of a
  millimetre out either way still lands at 15–25 %. That margin is what makes an
  FDM part seal at all.
- **Stretch**: a ring on a spigot is pulled slightly over its groove floor so it
  cannot roll out as the spigot goes in (1–5 %). A ring in a socket must sit on
  what it seals on without being stretched much (0–3 %), and must not be so big it
  has to be squashed round to fit the groove (it puckers past 3 %).
- **Fill**: the ring needs room in the groove to spread as it is squashed, and to
  swell a little in water. The groove floors are 1.4 × the section wide, and
  with the printable upper side (below) the grooves are **61–62 % full**.

The model works out the groove floor from the squeeze, allowing for the ring
thinning where it is stretched, then tries every whole-millimetre ring and keeps
the one that sits best:

| | into the pipe | on the stick |
|---|---|---|
| kind | *piston*: groove in the spigot | *rod*: groove in the socket |
| seals on | the 22.00 bore | the 23.17 stick |
| ring | **18 × 2** | **23 × 2** |
| groove floor | ⌀18.88 | ⌀26.36 |
| floor width × depth | 2.80 × 1.56 | 2.80 × 1.59 |
| upper side (as printed) | 0.5 flat, then 45° | 0.5 flat, then 45° |
| stretch | 4.9 % onto the floor | 0.7 % onto the stick, 2.4 % squashed into the groove |
| squeeze | 20 %, 15–25 % if 0.1 mm out | 20 %, 15–25 % if 0.1 mm out |
| fill | 61 % | 62 % |
| between the grooves | spigot ⌀21.70 (0.15 a side clear) | socket ⌀23.47 (0.15 a side clear) |

The 2 mm section is the sweet spot here. It is thick enough to forgive a print,
and it still leaves 1.6 mm of wall behind the stick grooves and 4.4 mm of spigot
wall under the pipe grooves, even round the adapter's lightening bore. The stick
being 23.17 is lucky: a 23 mm ring
sits on it almost unstretched.

If 2 mm rings are hard to get, change the section on the **O-rings** tab and the
grooves are re-cut to suit:

| section | into the pipe | on the stick |
|---|---|---|
| 1.5 | 19 × 1.5 (3.4 % stretch) | 23 × 1.5 |
| 2.5 | 18 × 2.5 (unstretched: grease holds it while it goes in) | 23 × 2.5, warns: squashed 3.1 % |
| 3 | 17 × 3 | 23 × 3, warns: squashed 3.7 % |

## Printing

- **Material: PETG or PCTG** (ASA also works). **Not PLA**: under a ring's
  constant squeeze it creeps, the squeeze relaxes and the seal goes soft, and it
  softens in a hot car.
- **100 % infill.** The coupler's plastic is the seal between the lake and the
  sealed pipe under 40 cm of water, and a sparse infill is a sponge. Solid is also
  the strongest the part can be.
- **Upright, as the STL stands, no supports.** The adapter prints as it is
  fitted, spigot on the bed. The lightening bore ends in a 45° cone, so it
  has nothing to bridge. The seat the pipe sits on is a 0.8 mm flat overhang. It stands 67 mm
  tall on a ⌀20 ring, so give it a brim. The window for the mast screw's
  carriage has a 10.2 mm bridge for its top, with 45° sides. The coupler has a right way up too:
  print it as the STL stands. The lower of its lightening bores ends in a 45°
  cone, so it has no ceiling to bridge. The carriage prints upside down, the face the
  mast sits on, on the bed. The foam stop prints as fitted, ring on the bed.
- **The grooves are cut for printing.** Upright, the upper side of a groove is a
  shelf over air as deep as the groove, about 1.6 mm, and its first layer droops
  onto the ring's seat. So only 0.5 mm of it is left flat, about one line width,
  and the rest rises at 45°. The lower side, the one the ring sits against, stays
  square, and so does the floor. *Groove overhang* on the O-rings tab sets the
  flat: 0 is all 45°, and 1.6 or more is a plain square groove if your printer
  bridges it cleanly. The seal is only holding back 40 cm of water, so a sloped
  side costs it nothing; what it costs is room, which is why the grooves are 61 %
  full rather than 68 %.
- **Check with calipers** against the readout before fitting rings: the spigot
  (⌀21.70) and its groove floors (⌀18.88). If the spigot comes out fat and is
  tight in the pipe *without* rings, raise *Spigot clearance*. If a ringed joint
  is loose, raise *Squeeze* a point or two. Tune on the test pieces.
- **Weigh every part** and give the model the real number (see below).

## Assembly

1. **Chamfer the inside of every pipe end** that takes a spigot, about 1 mm at
   15–30°, with a deburring tool or a knife, and smooth it. The rings ride over
   that edge on the way in, and a sharp cut PVC edge slices them. Keep it to
   that: the adapter's seat takes the pipe end on 0.8 mm of its wall, from
   0.35 mm in from the bore out, and a wider chamfer eats into that.
2. Make sure the stick's end is smooth and slightly rounded, for the same reason.
3. Grease the rings. Roll the 18s into the spigot grooves. For each 23, pinch it
   into a kidney shape, push it into its socket groove and let it spring out.
4. Push together with a slight twist until the pipe end meets the shoulder or
   collar. It should take a firm push by hand, not a mallet.
5. **Drill the pins.** The ⌀5.5 holes are printed through the spigots, as
   teardrops so they print without support, and the pipe hides them. A small V
   notch on the outside marks each hole's line at both ends: on the coupler's
   collar, and on the adapter just past the pipe end. Mark the pipe in line with
   a notch, 8.5 mm from its end (the readout gives the number for your settings),
   drill through the pipe there, and the drill drops into the printed hole and
   cleans it out on its way through. The land there is solid, stops short of the
   first ring and clears every bore, so the hole cannot reach the inside of the
   sealed pipe. `tools/check.mjs` floods the drawing to prove it, and checks
   every printed hole is open.
6. **Adapter only:** put the mast screw in, head down on the ridge, and slide
   the carriage in over it; see [Mast screw](mast-screw/README.md#assembly).
7. **Foam stop:** slide it up to the coupler and drill the lower pin through its
   hole; see [Foam stop](foam-stop/README.md#assembly). It moves the joint 22.3 mm
   up from the top of the foam.
8. **Adapter only:** drill the ⌀2 air vent through the socket wall, 28.5 mm in
   from the mouth, unless the stick is an open tube. Otherwise the air trapped
   under a closed stick end has nowhere to go and the stick will not go home.

### Why pins

The rings seal, but a greased ring joint slides. The ballast hangs off every
joint whenever the buoy is lifted, and a sealed pipe warmed in the sun pushes its
own ends out with a few newtons. A pin takes all of that and the rings go back to
only sealing.

The holes are ⌀5.5, the clearance hole for M5. Use **5 mm stainless rod cut
flush with the pipe**, set in epoxy, wherever something has to slide past. A
coupler at the seal sits at the top of the foam, so its lower pin ends up under
the top disc. An M5 stainless bolt with a nyloc nut is fine at the adapter.

### Leak test

Before it goes in the lake: put the adapter on one end of a pipe offcut and a
solid coupler on the other, which makes a sealed capsule, and hold it 40 cm under
water for an hour. Bubbles show a leak at once. A dry inside when you open it
proves the seal.

## Weight

The model has no allowance for printed parts. Everything printed above the water
lowers the camera and reduces the GM, and parts at the camera end do the most
harm: 171 g added there sinks the buoy until the waterline leaves the pipe.

The waterline sits on the sealed pipe, whose waterplane is only 4.9 cm², so
**every 4.9 g of extra weight sinks the buoy 1 cm.** From the engine, with the
adapter's 21 g lumped into the stick (`--rod-mass 0.147`; a little pessimistic
on the GM, since the stick's weight sits higher than the adapter):

| | lens above still water | draft | GM | T_pitch |
|---|---|---|---|---|
| `lake-1m` as designed | 100.0 cm | 98.9 cm | 17.5 cm | 2.97 s |
| with the stick adapter | **95.6 cm** | 103.2 cm | 16.9 cm | 3.06 s |

The mast screw adds about 9 g more: 2.6 g of adapter, the 1.4 g carriage and
a steel screw of about 5 g.

The foam stop is under water, so only 3.7 g of its 17.3 g counts, and moving
the joint up for its pin floods 8.5 g of bore: about 2.5 cm of draft together.

The coupler costs less than its 23 g. If it sits at the seal, its upper half is
dead weight in the sealed pipe, but its lower half displaces water that was
already inside the flooded pipe, so only its excess over water counts, less
the air its lower bore traps. That is about 13 g, another 2.7 cm of draft.

So **weigh both parts and re-run the sizing with them before cutting the pipe**
(`--rod-mass` for the adapter; the coupler is best treated as extra ballast
mass). Or trim them: *Socket depth*, *Spigot length*, the adapter's
*Lightening bore* and the coupler's *Lightening bores* are the knobs, and the
readout gives the mass as you go.

## Tools

```bash
node tools/check.mjs          # every part over a spread of settings: closed mesh,
                              # volume against Pappus, thinnest wall, and the seal;
                              # the mast screw's fit, slide-in and hold;
                              # the foam stop's fit, slide-on and pin
node tools/export.mjs         # write the six STLs; key=value overrides, e.g.
                              # node tools/export.mjs pipeID=21.9 stickDia=23.2
node tools/browsercheck.mjs   # drive the real page in headless Chrome -> out/
```

The **seal check** draws the part, the pipe and the squeezed rings into one
(r, z) raster at 0.025 mm. It cuts the pin holes through everything and opens a
hairline wherever plastic merely sits on PVC, since only a ring seals. Then it
floods from inside the sealed pipe. The water must not reach the lake, and on a
coupler it must not reach the other pipe either. It is also run with the rings
left out, where it has to find a leak, so it is known to be testing something.

## Layout

| | |
|---|---|
| `stick-adapter/part.js` | the adapter: its knobs and its profile |
| `pipe-coupler/part.js` | the coupler: its knobs and its profile |
| `mast-screw/part.js` | the mast screw tab: its knobs, the carriage and the focused view |
| `foam-stop/part.js` | the foam stop: its knobs, profile and pin hole, placed on the coupler |
| `src/retainer.js` | the screw, ridge, wedges, window and carriage, shared with the adapter |
| `src/csg.js` | solid booleans (manifold-3d) and the plain meshes they hand back |
| `src/spigot.js` | the spigot both parts push into the pipe |
| `src/oring.js` | gland sizing and ring choice |
| `src/lathe.js` | profile → closed mesh, preview geometry, binary STL |
| `src/parts.js` | the part list and the shared knobs; the UI is generated from it |
| `src/app.js` | viewer, controls, export |
| `tools/` | checks and export |

The turned parts are drawn as a profile in (r, z) and turned. That keeps the
corners of a groove exactly where the numbers put them. The distance field the
button pusher is built from would round them off by the size of its grid. The
mast screw's window, ridge and carriage are not round, so they are boxes and
cylinders combined by manifold-3d, and the adapter is its turned body with those
added and cut. Booleans like these return closed meshes by construction, so
they are exact too.
