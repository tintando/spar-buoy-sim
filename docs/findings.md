[&larr; Spar buoy simulator](../README.md)

# What the sweeps say

## The lake buoy (`lake-1m`)

`tools/optimise_lake.py` sizes the buoy actually being built, on fixed parts:

- a 2.5 kg steel ball;
- 25 × 1.5 mm PVC pipe (at most 1.80 m), **flooded up to the top of the foam and sealed above it**;
- 3 cm XPS discs;
- a stick of at least 23 cm that weighs 126 g at any length and is never credited with buoyancy;
- a 204 g, 12 cm camera with its optical centre 10 cm above its bottom.

The discs' count, diameter and position and the stick's length are free. For every candidate the pipe length is bisected so that the lens sits at **1.00 m** above still water.

The hard constraints are:

- It floats, with GM ≥ 5 cm and both natural periods at least 2 × Tp.
- The waterline sits on the sealed pipe, and the top of the foam is at least 10 cm under water.
- The pipe top (the bottom of the stick) is at least 10 cm above the water.
- **Reserve:** with 150 g more at the camera it still floats on its pipe with a positive GM.
- **Wind:** it heels at most 10° in a steady 6 m/s beam wind.

Survivors are simulated in calm-air `light-chop` and ranked by `Weights`, with the length term charged on the pipe. The search assumes the seal does not leak. A leak would sink any design that floats on its sealed pipe.

### Why the margins are there
The first run had only the first three constraints and optimised for wave motion. It found 100.3 cm of pipe, 9 × 111 mm discs from 9 cm up, a 75 cm stick, GM 5.2 cm and 0.29° RMS tilt. The buoy moved very little, but it was fragile in two ways:

- **No reserve.** Only 15 cm of sealed pipe stood above the water, which is about 74 g of extra lift. Any one of +100 g of unweighed hardware, discs cut 2 mm undersize, or foam soaking up 3 % of its volume put the camera under water.
- **Heel.** With the dry pipe's windage counted (the model now does), it heels 22° at 5 m/s and 33° at 6 m/s. That is about the wind that raises `light-chop` in the first place.

### The result
Only 35 of 36 828 coarse candidates meet every constraint, and a finer grid adds 45. The winner, shipped as `lake-1m` and as the page's default:

| pipe | discs | stick | GM | T_heave | T_pitch | reserve | heel at 5 / 6 / 8 m/s |
|---|---|---|---|---|---|---|---|
| 125.4 cm | 5 × 149 mm from 33.0 cm | 55 cm | 17.5 cm | 5.33 s | 2.97 s | 171 g | 6.6° / 9.6° / 17.2° |

The lens is 100.0 cm up. The waterline sits on the sealed pipe 42 cm above the foam, and the pipe top is 35 cm above the water. That 35 cm of dry sealed pipe is the reserve.

**What the margins cost:**

| design | tilt RMS | tilt rate RMS | sway RMS | tilt RMS in `breezy` |
|---|---|---|---|---|
| motion-only optimum | 0.29° | 1.19 °/s | 1.48 cm | 0.86° |
| `lake-1m` | 0.51° | 2.15 °/s | 2.24 cm | 1.77° |

Holding the heel down needs GM (17.5 cm), and GM stiffens pitch, so T_pitch drops to 2.97 s. That is 2.1 × the `light-chop` peak but only 1.65 × the `breezy` one, which is where most of the extra motion comes from. With a gyro-stabilised 360 camera, half a degree of tilt should still be invisible. The tilt rate is the number to watch for blur.

Shorter pipe, best design per 5 cm band (`light-chop`):

| pipe | tilt RMS | sway RMS | GM | heel at 6 m/s |
|---|---|---|---|---|
| 105 cm | 0.71° | 2.98 cm | 14.2 cm | 9.9° |
| 110 cm | 0.60° | 2.58 cm | 15.2 cm | 10.0° |
| 119 cm | 0.57° | 2.46 cm | 15.7 cm | 9.9° |
| **125 cm** | **0.51°** | **2.24 cm** | 17.5 cm | 9.6° |
| 138 cm | 0.53° | 2.29 cm | 17.3 cm | 9.5° |
| 166 cm | 0.48° | 2.18 cm | 23.5 cm | 7.7° |

Past about 125 cm, extra pipe buys a lower heel but no better motion. `--reserve` and `--heel-max` loosen or tighten the two margins, and `--reserve 0 --heel-max 90` gives the motion-only answer back.

The sections below were written against the earlier flooded-pipe `camera-1m5` family. Those presets are gone, but the physics in them is unchanged, and the commands below spell that hardware out with flags.

## 1. Where the foam sits on the pipe is the whole design

Take the hardware as built: 2.366 kg of ballast, no more than 90 cm of **flooded** 25 × 1.5 mm pipe, a 114 cm rod with no foam on it, and the camera 1.5 m above the water. **The foam is the only buoyant member of the stack.** Everything else is close to a wash or worse. The flooded pipe is 60 cm of wetted wall displacing 67 g of water while weighing 93 g of PVC, so it is 26 g net *down*. The rod displaces **nothing at all**: it is a 23 mm stick of unknown section, and the model refuses to credit it with buoyancy it may not have. Against 2.4 kg of lift from the discs, the pipe is rounding and the rod is dead weight.

The discs therefore have to carry the whole thing. Their total volume is pinned by flotation, which leaves exactly one degree of freedom: how high up the pipe they sit.

That one number is the whole outcome. Same parts, same 2.94 kg, same 68.3 cm draft, same camera height, `light-chop`:

| Stack starts (above pipe bottom) | KB | KG | GM | T_pitch | Tilt rate |
|---|---|---|---|---|---|
| 0 cm | 19.1 cm | 28.8 cm | **−9.7 cm** | – | **capsizes** |
| 16.3 cm (the old `camera-1m5-soft`) | 33.3 cm | 29.3 cm | 4.0 cm | 6.37 s | 1.14 °/s |
| 17.4 cm (the old `camera-1m5`) | 34.3 cm | 29.3 cm | 5.0 cm | 5.74 s | **0.99 °/s** |
| 66 cm, the top of the pipe (the old `foam-on-top`) | 76.6 cm | 30.8 cm | 46.2 cm | 2.43 s | **8.54 °/s** |

The last row no longer shares the draft and camera height of the others. Earlier it did, because the surface crossed the rod in every one of these cases and the rod displaced. With the rod displacing nothing, a stack whose foam is all at the top has to push that foam under to float at all. It sits 30 cm deeper and carries its camera 30 cm lower. The first three rows still match each other exactly.

The mechanism is KB and nothing else. Essentially all of the displaced volume, and all of the *net* lift, is in the discs, so the centre of buoyancy is essentially wherever they are. KG moves by under 2 cm across the whole range, because sliding about 90 g of foam up a pipe is a small part of a 2.94 kg stack. Lift the discs and GM climbs almost one-for-one with them. It passes through the window where the buoy is both stable and soft, and carries straight on into a pitch spring stiff enough to put T_pitch back near the waves.

**The window is a few centimetres wide on a 90 cm pipe, and it sits about 6 cm above the capsize point.** GM crosses zero around 11 cm and is already 5 cm by 17 cm. Below the window the buoy falls over. Above it the tilt rate climbs by a factor of eight and keeps going. `camera-1m5` was the window's middle and `camera-1m5-soft` its lower half. `foam-on-top` was the contrast case: the same discs at the top of the pipe, which is the only place a single `foam_h` could ever put them.

```bash
F="--ballast 2.366 --pipe-len 0.9 --pipe-d 0.025 --pipe-wall 1.5 --flooded --rod-len 1.14 --cam-mass 0.2"
uv run spar hydro $F --foam-stack 0.174:0.1195:8    # GM 5.0 cm, T_pitch 5.74 s
uv run spar hydro $F --foam-stack 0.66:0.1195:8     # GM 46.2 cm, T_pitch 2.43 s
```

This is why the foam became a *placed* object in the model rather than a height. Until it did, the engine could only ever build the last row of that table, and the design worth building could not be expressed.

## 2. Keep the foam submerged and let something slim pierce the surface

This is the other lever of that size, and it decides what the free surface cuts. Same stack, same sea (`light-chop`, Hs 10 cm, Tp 1.4 s), only the foam diameter changed:

| Foam Ø | Waterline on | A_wp | T_heave | Tilt RMS | Tilt rate | Sway RMS | Dominant |
|---|---|---|---|---|---|---|---|
| 140 mm | foam | 153.9 cm² | 0.85 s | 5.01° | 12.4 °/s | 12.8 cm | its own pitch mode |
| 110 mm | foam | 95.0 cm² | 1.07 s | 5.53° | 13.0 °/s | 15.5 cm | its own pitch mode |
| 90 mm | foam | 63.6 cm² | 1.30 s | **4.23°** | 10.4 °/s | 12.2 cm | its own pitch mode |
| 75 mm | foam | 44.2 cm² | 1.56 s | 1.78° | 6.1 °/s | 9.6 cm | its own pitch mode |
| 60 mm | **camera** | 18.4 cm² | 2.52 s | *0.46°* | *1.9 °/s* | *1.3 cm* | the wave peak |

The tilt falls ten-fold from one dimension, but read the last row's waterline column before believing it. **That design has drowned.** Shrink the disc past about 70 mm on this stack and the foam can no longer float it. With the rod displacing nothing, no slim member above the foam is left to take over, so the buoy sinks past the mast until the *camera* is what crosses the surface, 6 cm under water. Its excellent numbers are the numbers of a submerged object, and nothing in this repo aims there. The italics are the warning.

That row used to say `rod`, 4.2 cm² and 5.07 s, and it was the recommendation of this section. It came from the model crediting a stick of unknown section with 292 g/m of net lift.

What survives, and is the real content of the table, is this: **a fat waterplane at the surface couples the buoy hard to the passing wave and lands the heave period inside the chop.** Shrink it and the buoy stops following the wave. The column is not monotonic, and that is the point: **the worst foam is not the fattest but the one that tunes T_heave onto the sea.** At 90 mm the heave period is 1.30 s against a 1.4 s peak, which is dead on, and the 75 mm disc, with 70 % of that waterplane, tilts less than half as much.

The way to act on it comes from [§1](#1-where-the-foam-sits-on-the-pipe-is-the-whole-design), not from this section: keep the discs fat enough to float the buoy, sink them well below the surface, and let the **pipe** pierce it. On a flooded pipe that is 1.11 cm² of wall annulus, four times slimmer than the rod this section used to recommend, and it earns 11 s of heave period: `camera-1m5`.

Note the last column. In a good design the motion happens *at the wave frequency*. A bad design rings at its own natural period, driven by wave groups, and keeps ringing between them.

## 3. A longer rod is dead weight aloft

The rod carries no buoyancy (it is a 23 mm stick of unknown section and the model credits it with none), so every centimetre of it is mass added at the very top of the stack, where mass hurts KG most. Ballast is trimmed to hold the waterline 40 % up the foam, in `breezy` (Hs 20 cm, Tp 1.8 s). **Bold** rows clear the criteria (both periods ≥ 2 Tp = 3.6 s, GM ≥ 5 cm):

| Foam Ø | Rod | Ballast | GM | T_pitch | Tilt RMS | Tilt rate RMS | Sway RMS | Camera height |
|---|---|---|---|---|---|---|---|---|
| 90 mm | 30 cm | 1190 g | 16.3 cm | 2.87 s | 10.04° | 23.0 °/s | 21.2 cm | 49 cm |
| 90 mm | 50 cm | 1161 g | 13.0 cm | 3.42 s | 9.74° | 19.4 °/s | 22.2 cm | 69 cm |
| 90 mm | 70 cm | 1133 g | 9.4 cm | 4.30 s | 10.43° | 16.4 °/s | 26.7 cm | 89 cm |
| 90 mm | **90 cm** | 1105 g | 5.5 cm | 6.02 s | 9.53° | 10.8 °/s | 26.9 cm | 109 cm |
| 90 mm | 110 cm | 1077 g | 1.5 cm | 12.56 s | 15.51° | 10.6 °/s | 58.2 cm | 129 cm |
| 90 mm | 130 cm | 1049 g | −2.8 cm | – (GM ≤ 0) | *3.99°* | *11.2 °/s* | *65.1 cm* | 149 cm |
| 90 mm | 150 cm | 1020 g | −7.4 cm | – (GM ≤ 0) | *3.51°* | *11.8 °/s* | *71.2 cm* | 169 cm |
| 60 mm | 30 cm | 880 g | 6.7 cm | 4.33 s | 10.26° | 17.5 °/s | 15.7 cm | 49 cm |
| 60 mm | 50 cm | 852 g | 2.7 cm | 7.35 s | 8.32° | 9.2 °/s | 16.3 cm | 69 cm |
| 60 mm | 70 cm | 824 g | −1.5 cm | – (GM ≤ 0) | *5.81°* | *15.6 °/s* | *48.9 cm* | 89 cm |
| 60 mm | 110 cm | 767 g | −10.8 cm | – (GM ≤ 0) | *2.64°* | *10.3 °/s* | *46.7 cm* | 129 cm |
| 60 mm | 150 cm | 711 g | −21.3 cm | – (GM ≤ 0) | *2.02°* | *7.3 °/s* | *39.4 cm* | 169 cm |

Italic motion columns mark designs with **GM ≤ 0**. The numbers are real integrations, but they describe oscillations about an *inverted* equilibrium: the apparently excellent 2.02° at the bottom of the table is a capsized buoy lying quietly on its side. Read only the upright rows.

**There is an interior optimum, and GM bounds it from above.** On this stack the 90 mm design runs out of righting moment somewhere past 110 cm of rod and the 60 mm design past 50 cm. The ballast column shows why the trim cannot rescue it. A longer rod *reduces* the ballast the trim asks for, because the extra mass aloft sinks the stack to the same waterline with less lead at the keel. So the rod raises KG twice over: it adds mass at the top, and the trim takes mass away from the bottom.

**The foam decides how much rod you can carry, because the foam decides the ballast.** The 90 mm disc demands 300 g more lead than the 60 mm one, all of it at the keel, and that lead buys the headroom to stand a metre of rod up. The slimmer disc gives a softer, more comfortable buoy, but it cannot hold a mast up at all.

The rod is bounded from below by resonance and from above by capsize. The way to widen that window is not to argue about the rod but to move the *buoyancy* up the pipe so that KB rises to meet KG, which is [§1](#1-where-the-foam-sits-on-the-pipe-is-the-whole-design). `camera-1m5` carries its 114 cm rod comfortably, on a 90 cm pipe, precisely because its discs sit 17 cm up rather than at the top.

*(This reverses the previous reading of this section, in which longer was simply better and GM did not bind until past 3 m of rod. That was the model in which the rod itself displaced 415 g/m, so lengthening it added buoyancy at the top as fast as it added weight, and KB rose with KG. With the rod contributing nothing, only the weight is left. The reading before that one put the optimum at 1.0–1.2 m, bounded by GM. It turns out to have been closer to right, for a reason neither version had identified.)*

## 4. Ballast is trimmed, not chosen

With the 1.11 cm² waterplane of a flooded 25 × 1.5 mm pipe wall, **±1.1 g moves the waterline a centimetre**. That is four times finer than the rod this used to be measured against, and it is the price of the 11 s heave period that the same slimness buys. Over the whole sampled space (`breezy`, both periods ≥ 2 Tp, GM ≥ 5 cm, camera ≥ 1 m), sampling ballast mass independently of the other dimensions finds a feasible design **0 %** of the time: never, in 2000 draws. Solving for the ballast that puts the waterline where you want it finds one about 0.75 % of the time on the same space, and that is what makes the search possible at all. Build the buoy with a way to add trim weight. A handful of lead shot is the difference between the design and a drowned one.

## 5. Get the ballast about a metre down

At Tp = 1.2 s the orbital velocity is 6 % of its surface value at 1 m depth. Mass below that depth is mass the waves cannot easily shake, and it is what the drag on the bottom end disk works against. Every design the solver likes has its ballast 1.0–1.6 m under.

## 6. What actually contributes to stability, ranked

Each feature is scaled by ±10 % with **the ballast re-trimmed each time** to put the waterline back 40 % up the foam, around a design that stands up (1.44 kg ballast, 130 cm × 50 mm pipe, 21 × 90 mm foam, 150 cm rod; GM 6.2 cm, T_pitch 7.71 s, T_heave 1.37 s, 9.90° tilt RMS in `breezy`). Re-trimming makes the comparison a design question rather than a flotation question. Flotation is fixed with a handful of lead shot, so letting the ballast vary would just rank "how much does this upset the draft".

The waterline is held on the **foam** here, and this reference design is a poor buoy: it floats on its discs, which [§2](#2-keep-the-foam-submerged-and-let-something-slim-pierce-the-surface) argues against, and it shows in the 9.9° of tilt. That is forced rather than chosen. The table has to perturb `foam_h` and `foam_d`, which only mean anything while the foam is placed by the shorthand. The shorthand always butts the discs against the top of the pipe, so everything above them is rod, the rod displaces nothing, and there is no waterline on bare pipe to hold. The *elasticities* are still a fair comparison, because every perturbed design is measured in the same flotation state as the base. Read them as derivatives, not as a recommendation.

The numbers are elasticities, `d ln(output) / d ln(input)`: **a 1 % increase in the feature gives this % change in the quantity.** Signs are kept, and they are the interesting part.

| Feature | GM | T_pitch | **Tilt RMS** | Tilt rate RMS |
|---|---|---|---|---|
| rod length | −5.30 | +3.08 | **+3.11** | +0.33 |
| camera mass | −3.55 | +1.96 | **+2.54** | +1.15 |
| pipe length | +15.01 | −7.07 | **−2.48** | −2.14 |
| pipe diameter | +16.70 | −8.75 | **+2.18** | −1.26 |
| foam diameter | +7.29 | −3.68 | **−1.83** | +0.93 |
| foam height | +0.24 | −0.15 | **+1.32** | +1.42 |
| rod mass per metre | −2.31 | +1.22 | **+0.86** | +0.25 |
| ballast density | −0.02 | +0.01 | **+0.16** | +0.07 |

**The GM column has turned back the right way round, and that is the main thing this table now has to say.** It used to run backwards: every feature that raised GM made the camera worse, because the binding danger was a pitch spring stiff enough to resonate. On a design with only 6.2 cm of GM the binding danger is the other one, falling over. Every feature that *costs* GM (longer rod, heavier camera) now makes the camera tilt more, and every feature that buys GM (longer pipe, fatter foam) makes it tilt less.

That does not contradict the earlier reading. It is the same curve seen from the other side, and the lesson of having seen both is that **GM is not a quantity to maximise or to minimise. It is a quantity to place.** With too little, the buoy falls over. With too much, `T₅ = 2π√((I + A₅₅)/(ρgV·GM))` pulls the pitch period down into the sea. The target is a few centimetres of GM, which is what `camera-1m5` is trimmed to, and why its description names 5.0 cm rather than "as much as possible".

Reading the ranking itself:

1. **Rod length** is still the strongest single lever (+3.11 on tilt, −5.30 on GM), but the sign has flipped and the mechanism with it. It used to add pitch inertia while its own displacement kept KB up with KG. With no displacement, it is mass at the top of the stack and nothing else. A longer mast is now something you *buy* with ballast, not something that comes free.
2. **Pipe length and diameter** are the strongest helpful features (−2.48 on tilt for length, and +16.70 on GM for diameter). Both work by putting more displaced volume under the waterline, which raises KB. Pipe diameter is the odd one. It buys GM faster than anything else here and still costs tilt (+2.18), because fattening the pipe also fattens the waterplane the surface crosses, which is §2's mechanism pulling the other way.
3. **Camera mass** (+2.54) has flipped with the rod, for the same reason and at the same place: it is mass at the top. It was previously listed as a pleasant surprise (a heavier camera steadying the buoy), and it is not one any more.
4. **Rod mass per metre** (+0.86) answers this project's own caveat about the [123 g/m guess](physics.md#assumptions-worth-checking). It matters modestly, and now in the *harmful* direction: being wrong about it by 20 % moves tilt by about 17 %. A lighter mast is worth having, and that is the one piece of advice that survived the change with its sign intact.
5. **Ballast density does essentially nothing** (+0.16). Steel or lead, it is the same buoy: the mass is what matters, and the trim solves for it either way. Use whatever is to hand.

The one thing this table cannot show is the biggest lever of all, because it is not a smooth derivative: **which component the waterline lands on** ([§2](#2-keep-the-foam-submerged-and-let-something-slim-pierce-the-surface)), and its twin, **how high up the pipe the buoyancy sits** ([§1](#1-where-the-foam-sits-on-the-pipe-is-the-whole-design)). Moving the discs 17 cm up a 90 cm pipe takes the same parts from capsizing to a 5 cm GM. That is a change of regime rather than of degree, and no ±10 % perturbation here comes close to it.

`uv run python tools/stability_ranking.py --preset breezy` reproduces the table, and takes its reference design from the command line.

## A design the solver recommends

`uv run spar solve --preset breezy --minimize mass` converges on roughly:

```
ballast   4.47 kg     pipe  150 cm of 41 mm      foam  39 cm × 121 mm (13 discs),
rod       129 cm of 23 mm                              drilled over the pipe 12.5 cm up
                                                camera 200 g
```

That is 5.74 kg and 3.02 m overall, drawing 1.00 m **with the waterline on the pipe** and the camera 1.96 m up. GM is 8.5 cm, T_heave 4.3 s and T_pitch 5.0 s, both comfortably clear of a 1.8 s sea. In `breezy` conditions (Hs 20 cm) the camera sees **0.82° tilt RMS, 2.3 °/s tilt rate and 5.9 cm sway**, against an RMS wave slope of about 7.2°. Rather than following the surface, the buoy holds to about a ninth of it.

Reproduce it with:

```bash
uv run spar report --ballast 4.474 --pipe-len 1.501 --pipe-d 0.0412 \
                   --foam-stack 0.125:0.1213:13 --rod-len 1.288 --preset breezy
```

Two things changed about this answer, and both come from the rod.

**It is more than five times the ballast and nearly four times the mass** of the design this section used to recommend (0.85 kg of lead, 1.49 kg all up). That design floated with its waterline on the rod and its camera 74 cm up. Neither is available now: the rod cannot carry a waterline, and 74 cm does not clear the metre of camera height the criteria ask for. What is left is a buoy that holds itself up on pipe and foam alone, and that costs lead.

**The solver had to be taught where the discs go before it could find the design at all.** `foam_h`/`foam_d` put the foam at the top of the pipe and nowhere else, and with no buoyant rod above it that region of the space is empty: 711 of 800 samples could not be trimmed to any waterline, and none of the remainder was feasible. `foam_at`, the disc position as a fraction of the room on the pipe, is now a search variable alongside the rest. This is [§1](#1-where-the-foam-sits-on-the-pipe-is-the-whole-design) arriving as a hard constraint on the *tooling* rather than as advice about designs. Note where the solver put the discs once it was allowed to choose: 12.5 cm up a 150 cm pipe, low, exactly as §1 says.

Compare this with [§6](#6-what-actually-contributes-to-stability-ranked). The solver lands on 8.5 cm of GM, in the few-centimetres band that section argues for, and it spends its ballast on getting the buoyancy *low and large* rather than on righting moment for its own sake. It is also 3 m long and weighs 5.7 kg, a different object from the `camera-1m5` family. That one is 2.4 kg of ballast and 2.2 m overall, and it gets an 11 s heave period instead of 4.3 s by piercing the surface on a flooded pipe wall rather than a 41 mm one. The solver minimises mass under the criteria. It does not know that a 1.11 cm² waterplane is available if you are willing to flood the tube.
