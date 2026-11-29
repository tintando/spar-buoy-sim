[&larr; Spar buoy simulator](../README.md)

# The web simulator

```bash
uv run python tools/bundle_web.py     # -> web/dist/index.html, standalone
```

`web/` is authored as ES modules (`web/src/*.js`), one per Python module and with the same names, so the two can be read against each other. Modules need an HTTP origin, so either serve the directory (`python3 -m http.server` from `web/`) or use the bundled build, which inlines everything and carries the reference cases with it: it opens straight off disk, no server and no network.

The bundle flattens every module into one scope, so two modules that each declare the same top-level name produce a file the browser refuses to parse, and the modular page would go on working, hiding it. `bundle_web.py` fails the build on that rather than writing it.

The page has sliders for every dimension and wave setting, an animated cross-section drawn to scale, live readouts, rolling time series, a PSD, a recomputed RAO curve, and the self-test button. The scene stays pinned to the top of the viewport while the controls and the charts scroll past it, because reaching for a slider is exactly when you want to keep watching the buoy.

Drag the foam diameter up until the heave period crosses into the wave band and the tilt readouts spike exactly as [the README's problem statement](../README.md#the-problem) predicts. That is the whole argument for this shape of buoy, in one slider.

## How it is drawn

The page is drawn as a technical drawing on a paper sheet: navy ink for structure, rose for what has changed or what to look at (a slider moved off its starting value, the camera and its path, the chart cursor), green for "running", and four identity colours that name things the same way everywhere. Water is teal, foam ochre, G (centre of gravity) a cobalt point and B (centre of buoyancy) a violet one, each 14 px with a paper halo and its name beside it. Saved designs take the identity colours in the order ochre, teal, violet, cobalt. Type starts at 17 px and nothing, canvas text included, is under 14 px, because the page is read from a chair on a 27" monitor. Canvas drawings read the colour tokens from CSS and redraw on a theme change, and the dark sheet is its own set of tokens rather than an inversion. Light, dark or auto is a text toggle in the header, kept per browser. IBM Plex is self-hosted from `web/fonts/` (IBM's own woff2 files, unmodified) and `bundle_web.py` inlines the faces as data URIs, so the bundle stays offline.

**Verdicts are green, amber and red.** The four results over the drawing (heave period, pitch period, stability, which part the waterline is on), the camera's clearance over a crest and the self-test are judgements you act on, and those three colours are the convention everyone already reads, so they stay instead of being folded into the drawing's inks. Each verdict also carries a glyph (tick, warning triangle, cross), a 2 px underline and a word saying why, so it survives without colour. The natural-period markers on the spectrum and RAO charts take the same colour as their verdict.

**Flooded and dry are drawn as states.** Water inside the pipe is the lake's teal, standing at the outside surface the solver fills each strip to, with its own teal surface line; a dry bore (sealed, or above the internal water) is plain white; and a label on the left names the boundary: the water level inside the pipe, the seal, or a pipe sealed dry. The cross-section is to scale in both directions. Pipe walls get a floor of 1 px, taken out of the bore, so a thin pipe still shows its contents.

## Comparing designs side by side

A slider answers "what does *this* do". The question is usually "is the 40 mm pipe better than the 50", and one slider cannot answer that, because changing it destroys the answer you were comparing against. **Save current** names the design you are on; ticking it back on simulates it beside the live one as a **ghost**: a dashed silhouette over the live scene, tinted in the preset's own identity colour, a line in that colour on all four charts, the same colour in its preset row, and a row in a compare table carrying tilt RMS, sway RMS, T heave and draft. The colour is stored with the preset (`identity`, 0–3), so it survives a reload and an export/import; two ticked presets never share one: a clash is resolved by giving the later one the first free colour.

A ghost is not a replay of a recorded run. It is a second `Runner` over the *same* `WaveField` instance as the live one, advanced by the same `dt × speed` in the same frame, so the two are in the same sea to the bit and the overlay is a true A/B of hulls rather than of two different days. A preset stores the design alone, so changing the sea state moves every design at once.

- **Ghosts run at the live strip count**, not a reduced one. Halving the strips moves the answer by about 3 % (see the convergence note under [Validation](validation.md)), and a systematic 3 % bias is precisely what a comparison feature must not carry. That fixes the price at roughly 1 ms of integration per frame per ghost, which is why **four is the limit**: about 5 ms of a 16.7 ms frame, leaving the rest for drawing. The real cost driver is `speed × (1 + ghosts)`, so 3× playback with four ghosts will dip below 60 fps.
- **Settling is a batch.** A ghost cannot be pre-rolled on its own (by the time its twenty seconds landed, the live runner would have moved on and the lockstep would be gone) so the live design and every visible ghost go to the worker pool as one job set from one `t0` and are adopted together. With no workers, the same batch is fast-forwarded on the main thread under a 5 ms frame budget: slower in wall time, same frame rate.
- **A ghost starts where the live buoy is.** Equilibrium fixes its draft and its trim, but an unmoored buoy has drifted a long way by the time you tick a preset on, and a ghost started at x = 0 would not be superimposed on anything. At the same x and the same t it is also in literally the same water. Separation after that is the two hulls drifting differently, which is real and worth seeing.
- **The RAO sweep is cached** per design and lake depth. It is the one genuinely expensive part (twenty regular-wave runs, about 1.8 s of one core per design at 80 strips) so re-ticking a preset is free and only a change of depth invalidates.
- Presets persist in `localStorage` and export to JSON, which re-imports by id and so round-trips exactly. Storage that is blocked or full degrades to a session-only list rather than taking the page down with it.

## The design it opens on, and the one it comes with

`web/src/default-preset.js` holds the design the page boots with, and it is `lake-1m`, the buoy actually being built: a 2.5 kg steel ball under 125.4 cm of 25 × 1.5 mm PVC pipe, five 149 mm XPS discs threaded on from 33.0 cm up, a 55 cm stick and the camera, with the lens 1.00 m above still water. It is sized to survive 150 g of unplanned weight and to heel under 10° in a 6 m/s wind. The pipe is **flooded up to the top of the foam and sealed above it**, the stick weighs 126 g at any length and never counts for buoyancy, and the camera's optical centre is 10 cm above its bottom. `tools/optimise_lake.py` chose the numbers; [findings](findings.md#the-lake-buoy-lake-1m) has the result.

`web/src/design-presets.js` holds the named designs (just `lake-1m`, the same as `spar/presets.py` number for number) and it is seeded into the saved list, so once the sliders have moved the live design it is one tick away as a ghost. The numbers are not duplicated by hand: both engines run the same reference cases, `lake-1m` among them.

Seeding happens only when the browser has never stored a list *under the current key*, which is not the same as the stored list being empty: someone who deleted every preset on purpose should not find them back on the next visit. `hasStoredPresets()` distinguishes the two, and the seeded list is written back immediately, so the seed both survives the reload and cannot happen twice.

The key is `…presets.v4`, and it is a clean break: every design the older lists were seeded with (the `camera-1m5` family, `foam-on-top`, `page-default`) was sized for hardware that is not the buoy being built, so nothing is carried over. The v1–v3 keys are deleted on load (`LEGACY_KEYS` is empty) and the list starts again from `lake-1m`.

The pipe's bore is a three-way choice: **open** (flooded to the waterline), **sealed** (air all the way up), or **flooded to the foam top and sealed above**. The seal is drawn as a bar across the pipe, the flooded and dry parts of the bore as described under [How it is drawn](#how-it-is-drawn), and a dot on the camera marks the optical centre the height readout follows.

The foam height, diameter and **position** sliders all edit one run of discs, `foam_stacks[0]`; position is the distance from the bottom of the pipe to the lowest disc, and the pipe may run on above the foam. A design with the shorthand `foam_h`/`foam_d` is read as that stack butted against the pipe top, so the first drag spells it out without moving anything. Only a design with **several** runs disables the three sliders and says in words where its foam is: they can edit one run, and leaving them live would let a stray drag silently throw the others away.

## Italian and English

`web/src/i18n.js` carries both languages as one flat dictionary each, keyed by dotted strings, with **Italian the default** and the choice kept in `localStorage`. A value is either a string or a function of the interpolated parts: a function rather than `{0}` placeholders because several of these sentences put the number in a different place in the two languages, and a positional scheme hides that. A missing key falls back to English and then to the key itself, which is visible in the page and therefore gets fixed.

Static markup carries `data-i18n` (text), `data-i18n-html` (the few strings with an entity or a `<b>`), `data-i18n-aria` and `data-i18n-title`; everything built from script calls `t()`. Switching language rebuilds the controls, readouts, verdicts and compare table from `state`, which is untouched: the design, the sea, the preset list and the running ghosts all survive the switch.

Two things are deliberately *not* translated:

- **`hyd.note` stays English.** `trimBallast` tests it with `startsWith("sinks")` to tell an overweight design from an underweight one, so it is an internal marker, not display text. `hydNote()` in `app.js` translates it on the way to the screen.
- **The charts are relabelled, not rebuilt.** A `LineChart` registers pointer handlers on its canvas, so constructing a second one over the same canvas would leave the first alive and redrawing stale series underneath the new one. `relabelCharts()` writes the axis labels into `chart.opts` instead.

Because the bundler flattens every module into one scope, a module that wants `t` has to call it `t`: an aliased import would be stripped along with the import line. That is why the two modules that had a local `const t = theme()` now call it `th`.
