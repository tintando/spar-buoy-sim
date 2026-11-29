[&larr; Spar buoy simulator](../README.md)

# The physical model

## Geometry (`components.py`, `body.py`)

The body is a bottom-up stack of axisymmetric segments in body coordinates, with `s = 0` at the bottom of the ballast. A segment is a cylinder or, for the ballast, a sphere. Each segment carries three areas per unit length. Keeping them distinct is what prevents the classic sealed/flooded double-count:

- **`a_disp`**: what the *structure* displaces. For a sealed member this is the full outer circle. For a flooded member it is the wall annulus only, because the water inside a flooded member is part of the lake.
- **`a_ext`**: the outer envelope. It drives added mass and Froude–Krylov, which see the outer surface whether or not the member is flooded.
- **`a_int`**: the interior of a flooded member. That water is carried as *entrained* mass. It adds inertia and is driven by the pressure gradient, but it is exactly neutrally buoyant, so it contributes no net static force.

`a_disp + a_int == a_ext` always holds. `tests/test_hydrostatics.py` checks the identity directly. It also checks the two ways of booking a flooded member against each other: displacing the whole envelope and carrying the interior water as ordinary weight gives exactly the same net force as displacing the wall alone and calling the interior neutral. If those ever disagree, something is being counted twice.

The foam does not sit *on* the pipe. It sits *around* it: each disc is drilled and slid down the pipe to where it belongs. Its section is therefore three materials at three radii (foam from the disc's diameter in to `pipe_d`, then the pipe wall, then the bore), and the bore needs care. It is empty, so no foam mass belongs there. Sealed, however, that column of air displaces as much as the foam it replaced. On the default design it is 299 cm³, a fifth of the whole section's buoyancy. Booking the section as "foam annulus plus pipe wall" and stopping there throws 300 g of buoyancy away. What the drilling really costs is the swap of foam for PVC over the wall annulus: **158 g of pipe where 4 g of foam used to be**, at the top of the pipe, where added weight hurts KG most. A segment therefore carries two inner diameters: `d_inner` bounds the *material* and `d_flood` bounds the *void open to the lake*. They are the same number only on a bare pipe. Collapsing them would either flood the foam or seal the pipe.

Because the discs are threaded on rather than stacked, the foam eats into `pipe_len` instead of adding to the stack. The overall length does not change when the foam does, and foam that would run off the end of its pipe is cut short at it. Foam is cut from slab stock, so every height the engine builds is a whole number of **3 cm** layers, one that can actually be cut and fitted. The web slider steps in the same unit, so the number on screen is the number that gets built.

There are two ways to say where the foam goes, and they are equivalent:

- `foam_h` / `foam_d`: the shorthand, **one disc butted against the top of the pipe**.
- `foam_stacks`: a tuple of `FoamStack(at, d, n)`, meaning `n` whole 3 cm discs of diameter `d` with their bottom `at` metres up the pipe. It allows any number of runs, anywhere. When it is non-empty it **overrides** the shorthand.

`foam_layout(design)` returns the full partition of the pipe, an ordered list of `("pipe" | "foam", s0, s1, d)` sections covering `[0, pipe_len]`. Both forms go through it, the shorthand by becoming a single stack against the top. The geometry the engine used to build is therefore reproduced *by construction* rather than by a second code path, and `tests/test_hydrostatics.py` asserts that the two forms produce identical segment lists. This one function owns every normalisation: slab snapping, capping at the pipe, ordering, the overlap check, and the requirement that a disc clear the pipe it is drilled over. It is also the contract the JavaScript port has to match segment for segment.

Two details in there are load-bearing. First, **`at` is measured from the bottom of the pipe, not from the keel**. The ballast is a ball sized from its own mass, so a keel-referenced position would slide the foam up and down the pipe every time `trim_ballast` changed the weight, which is exactly what `--trim` and the whole solver do. Second, a **run of N identical discs is one segment** of height N × 3 cm rather than N segments. It is physically identical, and it keeps the segment count proportional to the geometry rather than to the slab thickness. The end caps of a sealed pipe ride on the first section built, whichever kind that is. Usually it is a bare run, but a stack sitting on the bottom of the pipe has to carry them itself, or 158 g quietly leaves the model.

A stack part-way up the pipe splits it into two runs, so two segments are called `"pipe"`. The per-component report rows are therefore aggregated rather than last-wins: freeboard takes the highest top that any run of that name reaches, and submergence takes the length-weighted mean over them. For every design with one segment per name this returns exactly the numbers it always did.

The ballast is **a ball of its material** (steel by default) hung on the bottom of the pipe, which is what a weight on the end of a pipe actually is. Its diameter is not a design variable. It follows from the mass and the density, `D = (6m/πρ)^⅓`, so displacement tracks weight automatically: 1.5 kg of steel is a 71 mm ball, and 6 kg is 113 mm. The ball's volume is not ignored. Two ballasts of equal mass displace the same volume, but the less dense one is bulkier and carries the camera 10-plus cm higher.

A sphere's mean cross-section over its own diameter is exactly ⅔ of its equator, so `a_disp · length == volume` still holds for it and every bulk formula above is unchanged. What does change is that the diameter varies along the axis, which matters in three places:

- the strips, each of which takes its **exact** volume in closed form, so mass and displacement are right at any strip count;
- the waterplane, if the surface ever crosses the ball;
- the bottom of the stack, where a ball's heave added mass is ½ρV rather than a disk's ⁸⁄₃ρa³, and where it presents about 40 % of a flat disk's axial form drag.

The rod is uniform over its length with a linear density, default **123 g/m**, which reproduces the 140 g of the 1.14 m stick this mast replaces. *If you know the real rod's mass or material, set it.* Mass this high above the CG is what most directly erodes stability, and it is the one input here that is a guess.

**The rod displaces nothing.** Not "very little", but exactly nothing, by construction. This is the one deliberate pessimism in the geometry. The alternative was quietly generous: modelled as solid stock, a submerged 23 mm rod displaces 415 g/m against 123 g/m of weight, so every centimetre of it under water pushes up with 292 g/m of *net lift*. Designs leaned on it, with 20 cm of rod carrying 84 cm³ and the last 59 g of a trim. But `rod_material` alone spans a solid PVC bar at 582 g/m and a 23 × 1.0 mm carbon tube at 111 g/m, which are utterly different objects. The one thing they have in common is that nobody should count on a mast for buoyancy.

The rod is therefore built as the **material-free member**: a `Segment` with `d_inner == d_outer`, no wall of its own, its mass carried entirely in `extra_mass`, and `flooded=True`. That makes `a_disp = 0` and `a_int = a_ext`, so the identity `a_disp + a_int == a_ext` that the displacement bookkeeping rests on still holds exactly. The water inside rides along as entrained mass, about 415 g per submerged metre, adding inertia and no buoyancy. Drag, added mass and Froude–Krylov still see the full 23 mm envelope. The rod is an open-ended tube, not an invisible one.

The consequence runs through the whole model: **the pipe is the last member that can carry a waterline.** Above it there is only mast and camera. A design that runs out of freeboard on the pipe does not settle onto the rod. It sinks past it until the camera itself crosses the surface, which is not a design, and [`Criteria`](../spar/design.py) rules it out twice over, by component and by a 1 m floor on camera height.

The key routine is `wetted_geometry(heave, pitch, η(x,t))`. It slices the strip set against an arbitrary instantaneous free surface, so the waterline may cross any component and a strip may be partly submerged.

## Statics (`hydrostatics.py`)

The equilibrium draft is found by bisection on buoyancy − weight, using exact partial-segment volumes. From it come KB, KG, A_wp, `BM = I_wp/V` and `GM = KB + BM − KG`.

For a slender spar **BM is negligible** (a flooded 25 mm pipe at the surface gives a BM of about a hundredth of a millimetre), so stability is essentially the question *is B above G?* The report answers it in words rather than leaving you to infer it from a number.

Natural periods are printed against the wave band so that resonance is obvious:

- heave `T₃ = 2π√((M + A₃₃)/(ρ g A_wp))`, with A₃₃ from the bottom end disk (ρD³/3)
- pitch `T₅ = 2π√((I_yy + A₅₅)/(ρ g V GM))`

`trim_ballast()` solves the inverse problem: *what ballast puts the waterline here?* It targets the **pipe**, meaning the whole component rather than its first run. A mid-pipe disc stack splits the tube into several segments that all answer to `"pipe"`, and aiming at the stub below the discs asks for a draft that no ballast can reach. It cannot usefully be asked for the rod. With zero displacement there is no root to find there, only the cliff between "floating on the foam" and "drowned", and a bisection asked to cross it converges on the cliff and hands back a buoy balanced on it.

On a flooded 25 × 1.5 mm pipe the waterplane is 1.11 cm² of wall annulus, so one centimetre of freeboard is **1.1 grams**. That is four times finer than the rod this used to be measured against, and it is the price of the 11 s heave period that the same slimness buys. You do not pick the ballast, you trim it, and the design search does the same. That is what turns a knife-edge feasible set into one a sampler can find.

## Waves (`waves.py`)

The waves are linear Airy with the finite-depth dispersion relation `ω² = gk tanh(kh)`. Regular waves serve the RAO sweeps. Irregular seas use JONSWAP (γ = 3.3) or Pierson–Moskowitz from Hs/Tp, with a fixed seed so that a design comparison is not confounded by a different sea realisation. A fetch-limited option derives Hs and Tp from wind speed and fetch, which is the natural way to state "lake conditions".

Presets: `glassy` (Hs 2 cm), `ripple` (5 cm / 1.0 s), `light-chop` (10 cm / 1.4 s), `breezy` (20 cm / 1.8 s), `windy` (30 cm / 2.2 s).

Depth factors are written with `exp(-2kh)` rather than `sinh(kh)` directly. At Tp = 1.2 s in 5 m of water `kh` is already 14, and `sinh` is heading for an overflow.

## Dynamics (`morison.py`, `sim.py`)

The body is a planar 3-DOF rigid body (surge, heave, pitch), free-floating, with no mooring.

The pressure force on the body is, exactly,

```
F = -∮ p n dS = -∫_Vwet ∇p dV = ∫_Vwet ρ (g ẑ + a_fluid) dV
```

because `∇p = -ρ(a_fluid + g ẑ)` from Euler's equation and the pressure vanishes on the free surface. Integrating the pressure over the *instantaneous* wetted geometry is therefore the same as taking buoyancy plus Froude–Krylov over that volume. It is one consistent piece: nonlinear restoring force and wave excitation together, and it captures the foam popping out or the rod dunking. A separate "dynamic pressure" term on top would double-count, since it is already inside `ρ dV a_fluid`.

On top of that sit the diffraction-scale terms. Added mass is `ρV Ca (a_f − a_b)`, split into normal (Ca ≈ 1.0) and axial (Ca ≈ 0) components about the tilted body axis. Drag is `½ρ Cd D |u_rel| u_rel` per strip, plus axial form drag on the bottom end disk. **Drag is the only damping in the model and the only reason the response stays finite near resonance.** Driven exactly on its heave period by a small wave, a design responds an order of magnitude harder with drag switched off. With drag on, the same design's heave amplification at resonance is barely above one. Quadratic drag on a small waterplane is very heavy damping, which is a large part of why a slim spar works at all.

The equations are written about a *fixed* body reference point, so the mass matrix does not chase a moving centre as flooded members fill and drain. The body-acceleration half of the added-mass term is assembled into a 3×3 matrix on the left-hand side. Added mass here is comparable with the structural mass, so leaving it on the right would make the integration fragile.

The integrator is fixed-step RK4 at dt = 5 ms by default. `scipy.solve_ivp` (RK45) is available as a cross-check and agrees to well under a percent.

## Metrics (`metrics.py`)

Camera motion is reconstructed in world coordinates from the rigid-body state:

- **Tilt**, RMS and peak, in degrees, and **tilt rate**, RMS and peak, in deg/s, reported just as prominently. A slow lean is invisible in 360 footage because the stabiliser re-levels the horizon. The *rate* is what outruns the stabiliser and shows up as horizon wobble. A design that halves the tilt while doubling its frequency is not an improvement.
- **Sway** at the camera, RMS and peak. An unmoored buoy drifts downwave under the mean second-order force, so the linear trend is removed and reported separately as a drift speed. Leaving it in would let a slow translation across the lake masquerade as sway.
- **Heave** at the camera, and its clearance above the crest.
- **Frequency content**: Welch PSD of tilt, tilt rate and sway, with the dominant peak called out and the wave peak and both natural frequencies marked.
- **RAOs**: regular waves swept from 0.5 to 4 s, giving tilt and sway per metre of wave amplitude. This is the cleanest answer to "which wave periods is this design allergic to?"

---

## Assumptions worth checking

- **Rod mass, 123 g/m.** Inferred from "a 1.14 m stick weighs 140 g". This is the input most worth replacing with a real measurement.
- **Camera box** 46 × 40 × 124 mm at 200 g, with its CG at mid-height. Only the wind area and the CG height matter much.
- **Drag coefficients** Cd = 1.2 transverse and 1.5 axial on the end disk, and added mass Ca = 1.0 transverse. These are standard slender-cylinder values. Drag sets the damping, so the absolute motion amplitudes carry that uncertainty. The *comparisons* between designs are far less sensitive to it.
- **Interior water in a flooded pipe moves with the body.** This holds for a long narrow pipe. Its level is taken to follow the outside surface.
- **Linear waves.** At Hs 30 cm and Tp 2.2 s the steepness is mild, so this is comfortable. The *response* is fully nonlinear regardless, with instantaneous wetted geometry and quadratic drag.
- **No mooring**, so the buoy drifts downwave at a couple of cm/s. This is reported separately.
