<div align="center">

# spar-buoy-sim

A physics simulator for sizing a free-floating spar buoy that holds a 360 camera above a lake, with a Python engine and the same model running live in the browser.

Strip-theory Morison loads. Lake wave spectra. Design search with hard constraints. A browser page that self-checks against the Python engine.

<img src="docs/media/hero.png" alt="The browser bench: verdicts for heave period, pitch period, stability and waterline along the top, and a cross-section of the buoy floating in a lake, with the camera, rod, pipe, foam and ballast labelled, B and G marked, the flooded part of the pipe drawn in water and the dry part white, beside the design sliders" width="75%">

</div>

<br/>

## The problem

A camera on a mast, floating on a lake, should hold still while the water moves under it. The buoy that carries it is a stack, bottom up: a steel ballast ball, a PVC pipe, foam discs drilled and threaded onto the pipe, a 23 mm rod, and the camera. The unknowns are the ballast mass, the pipe length and diameter, the foam size, and where up the pipe the foam sits. Three things make that hard to size by hand:

- **The waterline decides the heave period.** The heave natural period is `T₃ = 2π√((M + A₃₃)/(ρ g A_wp))`, set by the waterplane area of whatever part the surface crosses. On the same 2.6 kg stack, a waterline on 90 mm foam gives 63.6 cm² and 1.30 s, inside the chop; on the wall of a flooded 25 × 1.5 mm pipe it is 1.1 cm² and 9.87 s. A buoy that floats on its foam resonates with the waves it has to ignore, so the foam has to sit under water with something slim piercing the surface, and the rod cannot be that thing because it is modelled as displacing nothing.
- **Lake waves are short.** At T = 1.2 s the wavelength is 2.25 m and the orbital motion is down to 6 % of its surface value at 1 m depth. A 2 m buoy spans a large fraction of a wavelength, so its top and bottom see different water. A single-point "the buoy sees wave elevation η" model is qualitatively wrong here, and the loads have to be integrated strip by strip along the body.
- **The feasible set is a knife edge.** On a flooded 25 mm pipe one centimetre of freeboard is 1.1 g of ballast, so ballast is trimmed to a waterline rather than chosen, and a design search that samples ballast directly finds almost nothing. Where the foam sits on the pipe turns out to be the largest single lever in the model ([findings §1](docs/findings.md#1-where-the-foam-sits-on-the-pipe-is-the-whole-design)).

## Features

- **Strip-theory Morison model**: added mass, Froude–Krylov and quadratic drag integrated over strips against the instantaneous free surface, so a strip may be partly wet and the waterline may cross any part
- **Sealed and flooded members booked separately**: displaced, external and interior areas per strip, with the identity `a_disp + a_int == a_ext` tested directly so nothing is counted twice
- **Lake seas**: linear Airy waves with finite-depth dispersion, JONSWAP or Pierson–Moskowitz spectra, named lake conditions, and a fetch-limited option from wind speed
- **Camera metrics**: tilt and tilt rate, horizontal sway with drift removed, heave, clearance over crests, and the frequencies they happen at
- **Design search**: `spar sweep` reports which constraint rules each design out, and `spar solve` searches for the smallest design that passes, then prints the command line that reproduces it
- **Ballast trimming**: `--trim 0.4` solves for the ballast that puts the waterline 40 % up the pipe
- **Interactive web page**: every dimension and sea setting on a slider, an animated cross-section to scale, live readouts with green, amber and red verdicts, tilt and sway time series, a tilt spectrum and an RAO sweep
- **Side-by-side designs**: saved presets run as ghosts in the same sea as the live design, each in its own colour on the drawing, the charts and a compare table
- **Self-test**: the page replays 1682 checks exported from the Python engine through its JavaScript port
- **Offline bundle**: one HTML file with the fonts and reference cases inlined, which opens straight off disk

## Quick start

Requires [uv](https://docs.astral.sh/uv/). It installs Python 3.11 or newer and the dependencies.

```bash
uv sync
uv run spar hydro  --design lake-1m                 # statics of the buoy being built, instant
uv run spar report --design lake-1m --preset breezy # one-page report and PNGs in out/
```

### The web page

```bash
uv run python tools/bundle_web.py   # writes web/dist/index.html, standalone
```

Open `web/dist/index.html` in a browser. To work on the page itself, serve the module sources instead:

```bash
python3 -m http.server 8000 --directory web   # http://localhost:8000
```

### Online

The page is live at [boa.tintan.do](https://boa.tintan.do), served by Cloudflare Pages from `main`; [docs/hosting.md](docs/hosting.md) has the details.

## Using it

Every subcommand shares the same design and wave flags, so a design carries from `solve` into `report` into `rao`:

```bash
uv run spar sim    --preset breezy --wind-speed 6      # time-domain run
uv run spar rao    --tmin 0.5 --tmax 4                 # tilt and sway RAO curves
uv run spar decay                                      # free decay against the analytic periods
uv run spar sweep  --vars ballast,pipe_len --preset breezy --workers 12
uv run spar solve  --preset breezy --minimize mass --workers 12
```

`--design lake-1m` starts from the buoy being built and any other flag overrides it. Matplotlib runs on the Agg backend, so nothing opens a window: every command writes PNGs to `out/`. [docs/usage.md](docs/usage.md) has the flags, the named designs and the foam placement syntax.

In the browser, drag the foam diameter up until the heave period crosses into the wave band and watch the tilt readouts spike as the table above predicts. [docs/web.md](docs/web.md) covers presets, ghosts and the drawing.

## How it works

**Geometry.** The body is a bottom-up stack of axisymmetric segments, each carrying three areas per unit length: what the structure displaces, the outer envelope, and the interior of a flooded member. Water inside a flooded member rides along as entrained mass, adding inertia and no buoyancy. The ballast is a ball whose diameter follows from its mass and density, and foam is cut in whole 3 cm slab layers. [docs/physics.md](docs/physics.md) has the full model and the assumptions worth checking.

**Statics.** Equilibrium draft by bisection on buoyancy minus weight with exact partial-segment volumes, then KB, KG, the waterplane, BM and GM. For a slender spar BM is about a hundredth of a millimetre, so stability comes down to whether B is above G, and the report says that in words.

**Dynamics.** Three degrees of freedom (surge, heave, pitch) integrated with RK4. Each step slices the strips against the wave surface at their own positions, so the top and bottom of the buoy feel different water.

**Two engines, one model.** `web/src/` is a module-for-module port of `spar/`, with the same file names so they read side by side. `tools/export_cases.py` writes 33 reference cases (geometry, statics, wave kinematics, a full force assembly, step-for-step integrations); the Python tests re-derive them, and the web page replays them. Both agree to 1e-9, the rounding of the JSON.

## Testing

`uv run pytest -q` runs 85 tests in about four minutes. They are analytic checks: a uniform cylinder floats at its density ratio, free decay reproduces the analytic heave and pitch periods, zero waves leave the buoy motionless, and in the long-wave limit tilt and sway converge on the wave slope and orbital amplitude (ratios 1.03 and 0.99 at T = 20 s). Halving the time step, doubling the strip count or switching to RK45 moves the answers by under 3 %. [docs/validation.md](docs/validation.md) lists every check.

The web page's self-test button replays the reference cases through the JavaScript engine. CI runs the Python suite and builds the bundle on every push and pull request to `main`; it does not open the page in a browser, so the self-test and the drawing are checked by hand.

## Scope and known gaps

- **Three degrees of freedom in a plane.** Surge, heave and pitch only. No sway, roll or yaw, so waves and wind are taken as coming from one direction.
- **Linear waves.** Airy kinematics and no breaking. At the steepest preset (Hs 30 cm, Tp 2.2 s) the steepness is mild; the response is still fully nonlinear, through the instantaneous wetted geometry and quadratic drag.
- **Morison coefficients are standard slender-cylinder values.** Cd = 1.2 transverse and 1.5 on the end disk, Ca = 1.0, not fitted to this buoy. Drag is the only damping, so absolute motion amplitudes carry that uncertainty; comparisons between designs are far less sensitive to it.
- **The interior water level follows the outside surface.** A flooded pipe is filled to the local wave elevation at each strip, with no sloshing or lag through the bore.
- **The rod mass is a guess.** 123 g/m, inferred from a 1.14 m stick weighing 140 g, and it is the input most worth replacing with a measurement.
- **No mooring.** The buoy is free-floating; drift is reported and removed from the sway metric, not resisted.
- **The web page is checked by hand.** The self-test proves the physics port; the drawing, controls and charts have no automated tests.

## Repository map

```
spar/                    # Python engine and the `spar` CLI
├── components.py        # segments, materials, the foam layout
├── body.py              # the strip set and its wetted geometry
├── hydrostatics.py      # equilibrium, KB, KG, BM, GM, ballast trimming
├── waves.py             # Airy waves, spectra, lake conditions
├── morison.py           # strip-theory force assembly
├── sim.py               # time integration, RAO sweeps, decay
├── metrics.py           # camera tilt, sway, clearance
├── design.py            # the design record and the search criteria
├── presets.py           # named designs (lake-1m)
├── plots.py             # report figures
└── cli.py               # sim, rao, decay, sweep, solve, report, hydro
web/
├── index.html           # the page, its styles and the design tokens
├── src/                 # the JavaScript port, one module per Python module
│   └── ui/              # scene, charts, controls, presets, worker pool
└── fonts/               # IBM Plex (IBM's woff2, unmodified) and its OFL licence
tests/                   # analytic checks and reference_cases.json
tools/                   # bundler, case export, lake optimiser, README tables
docs/                    # physics, findings, validation, usage, web, hosting
3d-printed/              # printable stick adapter, pipe coupler and parts
```

## Built with

Python with NumPy, SciPy and Matplotlib, managed by uv, with pytest for the tests. The web page is plain JavaScript modules and DOM, drawn on canvas: no UI framework, no chart library and no build toolchain beyond a 171-line Python bundler. Its type is IBM Plex Sans and Mono.

## Acknowledgements

The load model is Morison's equation (Morison, O'Brien, Johnson and Schaaf, 1950) applied in strip theory, with JONSWAP and Pierson–Moskowitz spectra as in the standard offshore literature. IBM Plex is by Mike Abbink and Bold Monday for IBM.

## License

MIT, see [LICENSE](LICENSE).

The bundled IBM Plex fonts in `web/fonts/` are © IBM Corp. and licensed under the SIL Open Font License 1.1, included as [web/fonts/OFL.txt](web/fonts/OFL.txt). The standalone page built by `tools/bundle_web.py` embeds them under the same licence.

`3d-printed/vendor/` bundles three.js and its OrbitControls (© three.js authors, MIT, as stated in each file's header) and manifold (Apache License 2.0, included as [3d-printed/vendor/manifold/LICENSE](3d-printed/vendor/manifold/LICENSE)).
