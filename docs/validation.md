[&larr; Spar buoy simulator](../README.md)

# Validation

`uv run pytest -q`: 85 tests, about four minutes. These are analytic checks, not smoke tests:

1. **Uniform cylinder** floats at draft = (ρ_body/ρ_water)·L, with KB at half the draft and BM = I_wp/V.
2. **Sealed vs flooded** displacement and mass match hand calculation, and the two ways of booking a flooded member give identical net force: the double-counting guard.
3. **Free decay** in still water reproduces the analytic T₃ and T₅ within a few percent, across several designs. This exercises mass, added mass and restoring together in a way no single formula does.
4. **Zero waves** ⇒ the buoy sits motionless at the computed equilibrium: no drift, no creep, residual acceleration below 1e-6 m/s².
5. **Long-wave limit**: as λ grows past the body, tilt → wave slope and sway → orbital amplitude. At T = 20 s the ratios are 1.03 and 0.99. This is the strongest end-to-end check in the suite: excitation, restoring, inertia and geometry all have to be right *together* for a free body to ride a long wave like a particle of water.
6. **Short-wave limit**: as λ drops below the body, both transfer functions decay monotonically to zero. They decay at different rates: tilt collapses as soon as the wave is shorter than the body, while sway only dies once the wave is short compared with the *diameter* of the near-surface section.
7. **Energy sanity**: no waves and no drag gives bounded oscillation that neither grows nor decays; with drag the decay is monotonic.

Plus convergence: halving the timestep, doubling the strip count, and switching to RK45 all move the answers by under 3 %.

## Keeping the two implementations in step

`tests/reference_cases.json` holds 33 cases exported from the Python engine: geometry, statics, wave kinematics, one full force assembly, and short step-for-step integrations. Two of the designs in it exist only to pin the placed-foam path: one with the discs in two runs and bare pipe below, between and above them, and one with a stack on the bottom of a *sealed* pipe, which is the only case where the end caps land on a foam segment.

- `tests/test_reference_cases.py` re-derives them, so the file cannot go stale.
- The web page's **self-test** button replays them through the JavaScript engine.

Both currently agree to 1e-9, which is the JSON's rounding. The cases are layered so a failure localises: if the segment table disagrees there is no point looking at the accelerations.
