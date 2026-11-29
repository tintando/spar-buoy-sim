[&larr; Spar buoy simulator](../README.md)

# Usage

`uv` handles the dependencies (numpy, scipy, matplotlib). **matplotlib runs on the Agg backend**: there is no tkinter here, so nothing opens a window; every command writes PNGs to `out/`.

```bash
uv sync
uv run pytest -q                                        # the validation suite (~4 min)

uv run spar hydro   --design lake-1m                    # statics only, instant
uv run spar hydro   --preset light-chop                 # statics only, instant
uv run spar report  --preset light-chop                 # one-page report + PNGs in out/
uv run spar sim     --preset breezy --wind-speed 6      # time-domain run
uv run spar rao     --tmin 0.5 --tmax 4                 # tilt/sway RAO curves
uv run spar decay                                       # free decay vs the analytic periods
uv run spar sweep   --vars ballast,pipe_len --preset breezy --workers 12
uv run spar solve   --preset breezy --minimize mass --workers 12
uv run python tools/export_cases.py                     # refresh reference_cases.json
uv run python tools/optimise_lake.py                    # re-size lake-1m (~4 min, 16 cores)
```

Every subcommand shares the same design and wave flags, so a design carries from `solve` into `report` into `rao`. `spar solve` prints the command line that reproduces its recommendation.

## Named designs

`--design NAME` starts from one of the designs in `spar/presets.py` (the same table the web page seeds its preset list from) and every other design flag overrides it, so `--design lake-1m --rod-len 0.6` means what it reads as. Without `--design` the flags apply to `Design()`, the engine's field defaults. The flags have no printed defaults of their own: `--help` says *"default: from --design"*, and the one copy of every number lives in `Design`'s field defaults and this table.

| `--design` | what it is |
|---|---|
| `lake-1m` | **the buoy being built.** 2.5 kg steel ball, 125.4 cm of 25 × 1.5 mm pipe flooded to the foam top and sealed above it, 5 × 149 mm XPS discs from 33.0 cm up, a 55 cm stick weighing 126 g, the 204 g camera. GM 17.5 cm, draft 98.9 cm, T_heave 5.33 s, T_pitch 2.97 s, lens 100.0 cm up, **waterline on the sealed pipe** 42 cm above the foam, pipe top 35 cm clear of the water. It survives 171 g of extra weight at the camera and heels 9.6° in a 6 m/s wind |

`--seal-above-foam` floods the pipe up to the top of the highest foam run and seals it above (it overrides `--flooded` whenever there is foam), and `--rod-mass KG` prices the stick whole, the same at any length, overriding `--rod-kg-per-m` and `--rod-material`.

`--foam-stack AT:D:N` places foam explicitly and is repeatable, `N` whole 3 cm discs of diameter `D`, their bottom `AT` metres up from the **bottom of the pipe**. Using it at all replaces `--foam-h`/`--foam-d` for that run:

```bash
uv run spar report --design lake-1m --preset breezy --components 48
uv run spar hydro  --ballast 2.5 --pipe-len 1.254 --pipe-d 0.025 --pipe-wall 1.5 --seal-above-foam \
                   --foam-stack 0.33:0.149:5 --rod-len 0.55 --rod-mass 0.126   # lake-1m, spelled out
```

Some notes:

- `--trim 0.4` solves for the ballast that puts the waterline 40 % up the **pipe**, instead of you guessing it. Not the rod: the rod displaces nothing, so no ballast puts a floating waterline on it, and the fraction spans the whole pipe including the stretch the discs are threaded over.
- `spar solve` takes a couple of minutes with `--no-refine`, or roughly ten with the serial Nelder-Mead polish. The grid stage parallelises; the polish does not.
- `spar sweep` tells you *which* constraint rules designs out, which matters because with the other dimensions held at their defaults it is common for nothing in a 2-variable grid to qualify.
- `sweep` and `solve` search disc **position** as `foam_at`: a fraction of the room the stack has on the pipe, 0 at the keel end and 1 butted against the top. It had to be taught: with no buoyant rod, designs with the foam at the pipe top mostly cannot be trimmed to a waterline at all, and without this variable `solve` finds nothing in the whole sampled space. `foam_at` rebuilds the stack from `foam_h`/`foam_d` on every sample, so it **replaces** any explicit stacks the base design carries; without it they are held fixed and sweeping `foam_h`/`foam_d` moves nothing. Both commands say which applies.

Building and serving the page itself is under [The web simulator](web.md), and putting it online under [Hosting it at boa.tintan.do](hosting.md).
