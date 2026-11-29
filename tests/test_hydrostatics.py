"""Statics: does the model float things where hand calculation says it should?"""

from __future__ import annotations

import math

import numpy as np
import pytest

from spar.body import Body, Design
from spar.body import foam_layout
from spar.components import (
    FOAM_STEP,
    G,
    RHO_WATER,
    CameraSpec,
    FoamStack,
    Segment,
    circle_area,
)
from spar.presets import DESIGN_PRESETS
from spar.hydrostatics import (
    displaced_volume,
    internal_volume,
    solve_equilibrium,
    trim_ballast,
)


#: The camera as it was before it was weighed: 200 g, 12.4 cm, lens at mid-height.
#: The fixtures below built on ``Design()``'s old camera float within a few grams of
#: their limit -- the 60 mm foam one sinks under the real 204 g camera -- so they keep
#: the camera they were written against.
OLD_CAMERA = CameraSpec(mass=0.200, height=0.124, lens_at=0.062)


class _Stack(Body):
    """A Body built straight from segments, bypassing the camera-mast stack."""

    def __init__(self, segments, n_strips=2000, rho_water=RHO_WATER):
        self.design = Design(n_strips=n_strips, rho_water=rho_water)
        self.rho_water = rho_water
        self.segments = segments
        self.s_top = segments[-1].s1
        self._discretise(n_strips)
        self._mass_properties()


def test_uniform_cylinder_draft():
    """A uniform cylinder floats at draft = (rho_body/rho_water) * L."""
    L, D, rho_b = 1.0, 0.10, 600.0
    body = _Stack([Segment("cyl", 0.0, L, D, rho=rho_b)])
    hyd = solve_equilibrium(body)
    assert hyd.floats
    expected = rho_b / RHO_WATER * L
    assert hyd.draft == pytest.approx(expected, rel=2e-3)
    # And the waterplane area is the full circle.
    assert hyd.a_wp == pytest.approx(circle_area(D), rel=1e-9)


@pytest.mark.parametrize("rho_b", [200.0, 500.0, 900.0])
def test_uniform_cylinder_draft_scales(rho_b):
    L, D = 0.8, 0.063
    body = _Stack([Segment("cyl", 0.0, L, D, rho=rho_b)])
    hyd = solve_equilibrium(body)
    assert hyd.draft == pytest.approx(rho_b / RHO_WATER * L, rel=2e-3)


def test_kb_of_uniform_cylinder_is_half_the_draft():
    body = _Stack([Segment("cyl", 0.0, 1.0, 0.1, rho=700.0)])
    hyd = solve_equilibrium(body)
    assert hyd.kb == pytest.approx(0.5 * hyd.draft, rel=2e-3)
    assert hyd.kg == pytest.approx(0.5, rel=1e-6)


def test_bm_matches_iwp_over_v():
    body = _Stack([Segment("cyl", 0.0, 1.0, 0.1, rho=700.0)])
    hyd = solve_equilibrium(body)
    i_wp = math.pi * 0.1**4 / 64.0
    assert hyd.bm == pytest.approx(i_wp / hyd.volume, rel=1e-6)
    assert hyd.gm == pytest.approx(hyd.kb + hyd.bm - hyd.kg, rel=1e-9)


# -- the sealed / flooded bookkeeping trap ----------------------------------


def _pipe(flooded: bool, L=1.0, do=0.050, wall=0.0037):
    di = do - 2 * wall
    caps = 0.0 if flooded else 2.0 * circle_area(do) * wall * 1400.0
    return Segment("pipe", 0.0, L, do, di, rho=1400.0, flooded=flooded, extra_mass=caps)


def test_sealed_pipe_displacement_and_mass_by_hand():
    seg = _pipe(flooded=False)
    do, di, L, wall = 0.050, 0.050 - 2 * 0.0037, 1.0, 0.0037
    wall_vol = 0.25 * math.pi * (do**2 - di**2) * L
    assert seg.volume_displaced == pytest.approx(0.25 * math.pi * do**2 * L, rel=1e-12)
    assert seg.mass == pytest.approx(wall_vol * 1400.0 + 2 * 0.25 * math.pi * do**2 * wall * 1400.0, rel=1e-12)
    assert seg.volume_internal == 0.0


def test_flooded_pipe_displaces_wall_volume_only():
    seg = _pipe(flooded=True)
    do, di, L = 0.050, 0.050 - 2 * 0.0037, 1.0
    wall_vol = 0.25 * math.pi * (do**2 - di**2) * L
    assert seg.volume_displaced == pytest.approx(wall_vol, rel=1e-12)
    assert seg.mass == pytest.approx(wall_vol * 1400.0, rel=1e-12)
    assert seg.volume_internal == pytest.approx(0.25 * math.pi * di**2 * L, rel=1e-12)


def test_areas_partition_exactly():
    """a_disp + a_int == a_ext is the identity that stops the double-count."""
    for flooded in (False, True):
        seg = _pipe(flooded)
        assert seg.a_disp + seg.a_int == pytest.approx(seg.a_ext, rel=1e-12)


def test_flooded_and_sealed_agree_when_internal_water_is_counted_as_cargo():
    """The two ways of booking a flooded member must give the same net force.

    Formulation A: displace the whole outer envelope, and carry the interior water
    as ordinary weight.  Formulation B (what the engine uses): displace the wall
    only, and treat the interior water as neutrally buoyant entrained mass.  If
    these ever disagree, something is being counted twice.
    """
    L, do, wall = 1.0, 0.050, 0.0037
    di = do - 2 * wall
    wall_vol = 0.25 * math.pi * (do**2 - di**2) * L
    int_vol = 0.25 * math.pi * di**2 * L

    net_b = RHO_WATER * G * wall_vol - wall_vol * 1400.0 * G
    net_a = (
        RHO_WATER * G * (0.25 * math.pi * do**2 * L)
        - wall_vol * 1400.0 * G
        - RHO_WATER * int_vol * G
    )
    assert net_a == pytest.approx(net_b, rel=1e-12)


def test_flooded_pipe_is_heavier_in_inertia_but_not_in_weight():
    """Entrained water adds mass and pitch inertia without changing the draft."""
    base = Design(pipe_len=1.0, pipe_d=0.063, foam_h=0.35, foam_d=0.120, m_ballast=0.6, rod_len=0.3)
    sealed = solve_equilibrium(Body(base.with_(pipe_flooded=False)))
    flooded = solve_equilibrium(Body(base.with_(pipe_flooded=True)))
    assert sealed.floats and flooded.floats
    assert flooded.mass_entrained > 0.5  # kg of water inside a 63 mm, 1 m pipe
    assert flooded.mass > flooded.mass_struct
    assert sealed.mass_entrained == 0.0
    # The entrained water is neutrally buoyant, so it never enters the weight.
    assert flooded.mass_struct < sealed.mass_struct  # no end caps on a flooded pipe


def test_flooded_pipe_waterplane_is_the_annulus():
    """An open pipe at the surface has the waterplane of its wall, not its bore."""
    d = Design(pipe_len=1.2, pipe_d=0.050, foam_h=0.05, foam_d=0.060, m_ballast=0.30, rod_len=0.3,
               pipe_flooded=True)
    body = Body(d)
    hyd = solve_equilibrium(body)
    if hyd.floats and hyd.waterline_component == "pipe":
        seg = body.segment("pipe")
        assert hyd.a_wp == pytest.approx(seg.a_ext - seg.a_int, rel=1e-9)
        assert hyd.a_wp < 0.2 * seg.a_ext


# -- the stack ---------------------------------------------------------------


def test_waterplane_areas_match_the_design_table():
    """The framing numbers the whole design rests on."""
    assert circle_area(0.090) * 1e4 == pytest.approx(63.6, abs=0.1)
    assert circle_area(0.075) * 1e4 == pytest.approx(44.2, abs=0.1)
    assert circle_area(0.050) * 1e4 == pytest.approx(19.6, abs=0.1)
    assert circle_area(0.032) * 1e4 == pytest.approx(8.0, abs=0.1)
    assert circle_area(0.023) * 1e4 == pytest.approx(4.2, abs=0.1)


def test_heave_period_formula_is_consistent():
    d = Design(foam_d=0.060, camera=OLD_CAMERA)
    body = Body(d)
    hyd = solve_equilibrium(body)
    expected = 2 * math.pi * math.sqrt((hyd.mass + hyd.a33) / (RHO_WATER * G * hyd.a_wp))
    assert hyd.t_heave == pytest.approx(expected, rel=1e-9)


def test_smaller_waterplane_gives_a_longer_heave_period():
    """The table in the design brief, reproduced by the engine."""
    periods = []
    for foam_d in (0.090, 0.075, 0.060):
        hyd = solve_equilibrium(Body(Design(foam_d=foam_d)))
        periods.append(hyd.t_heave)
    assert periods == sorted(periods), "shrinking the waterplane must lengthen T_heave"


def test_equilibrium_balances_forces():
    for d in (Design(), Design(foam_d=0.06, camera=OLD_CAMERA), Design(pipe_d=0.032, foam_d=0.12)):
        body = Body(d)
        hyd = solve_equilibrium(body)
        assert hyd.floats
        assert RHO_WATER * G * hyd.volume == pytest.approx(body.m_struct * G, rel=1e-5)


def test_sinking_design_is_reported_not_crashed():
    hyd = solve_equilibrium(Body(Design(m_ballast=40.0, foam_h=0.02)))
    assert not hyd.floats
    assert "sink" in hyd.note


def test_trim_ballast_hits_the_requested_waterline():
    """Ballast is a dependent variable, and the target spans the whole component.

    The disc stack breaks this pipe into two runs that both answer to ``"pipe"``,
    so the fraction has to be measured bottom-of-the-lowest to top-of-the-highest.
    Aimed at the first run instead -- the 17 cm stub under the discs -- it would be
    a draft no ballast can reach and the trim would simply fail.

    The span is measured on the *trimmed* body: the ballast is a ball sized from
    its own mass, so moving the weight slides the whole pipe up and down the keel.

    The fractions here all clear the discs.  A fraction is a position along the
    pipe's span, and the discs occupy 17-41 cm of it, so aiming at 0.4 puts the
    draft exactly where asked and the *waterline* on foam -- which is the right
    answer to the question asked, and not the one this test is about.
    """
    d = flooded_1m5(0.174)
    assert len([seg for seg in Body(d).segments if seg.name == "pipe"]) == 2
    for frac in (0.55, 2.0 / 3.0, 0.8):
        m = trim_ballast(d, "pipe", frac)
        assert m is not None
        body = Body(d.with_(m_ballast=m))
        hyd = solve_equilibrium(body)
        lo, hi = body.component_span("pipe")
        assert hyd.draft == pytest.approx(lo + frac * (hi - lo), abs=1e-4)
        assert hyd.waterline_component == "pipe"
    # Two thirds up a 90 cm pipe is 30 cm of freeboard, and 2.366 kg is the ballast
    # that does it.
    m = trim_ballast(d, "pipe", 2.0 / 3.0)
    assert m == pytest.approx(2.366, abs=0.001)
    hyd = solve_equilibrium(Body(d.with_(m_ballast=m)))
    assert hyd.freeboard["pipe"] == pytest.approx(0.30, abs=1e-3)


def test_trimming_to_the_rod_lands_on_the_cliff_not_on_the_rod():
    """Asking for a waterline on the rod cannot give you one.

    The rod displaces nothing, so the draft error jumps straight from "floating on
    the foam" to "drowned" with no root between: the bisection is monotone, finds
    the sign change at that discontinuity and converges on it.  What comes back is
    a design balanced on the cliff, floating on its *camera* with 6 cm of the lens
    out of the water -- which is why nothing in the repo aims there any more.
    """
    d = Design(pipe_len=1.0, pipe_d=0.050, foam_h=0.20, foam_d=0.090, rod_len=0.60, camera=OLD_CAMERA)
    m = trim_ballast(d, "rod", 0.5)
    assert m is not None  # it converges -- that is the trap
    hyd = solve_equilibrium(Body(d.with_(m_ballast=m)))
    assert hyd.waterline_component != "rod"
    assert hyd.waterline_component == "camera"


def test_ballast_density_displaces_volume():
    """Ballast is a point mass *with a density*, not a massless point.

    Two ballasts of equal mass displace the same total volume -- weight decides
    that -- but the less dense one is bulkier, so it adds its own length below the
    keel and carries the camera correspondingly higher.  A model that ignored
    ballast volume would put the camera at the same height either way.
    """
    light_d = Design(m_ballast=2.0, rho_ballast=2000.0)
    dense_d = Design(m_ballast=2.0, rho_ballast=11340.0)
    light = solve_equilibrium(Body(light_d))
    dense = solve_equilibrium(Body(dense_d))
    assert light.floats and dense.floats
    assert light.volume == pytest.approx(dense.volume, rel=1e-6)

    light_seg = Body(light_d).segment("ballast")
    assert light_seg.volume_displaced == pytest.approx(2.0 / 2000.0, rel=1e-9)
    assert Body(dense_d).segment("ballast").volume_displaced == pytest.approx(2.0 / 11340.0, rel=1e-9)

    assert light.camera_height > dense.camera_height + 0.10


def test_partial_strip_volume_is_smooth_in_draft():
    """No staircase: displaced volume varies smoothly as the waterline creeps."""
    body = Body(Design(n_strips=80))
    z = np.linspace(-1.20, -1.10, 400)
    v = np.array([displaced_volume(body, zz)[0] for zz in z])
    d2 = np.diff(v, 2)
    assert np.max(np.abs(d2)) < 1e-7, "volume should be piecewise linear, not stepped"


# -- the pipe runs through the foam ------------------------------------------


def test_foam_is_threaded_onto_the_pipe_not_stacked_above_it():
    """The disk is drilled and slid down the pipe, so it costs no extra length."""
    base = Design(pipe_len=1.0, foam_h=0.0)
    for foam_h in (0.0, 0.09, 0.21, 0.30):
        body = Body(base.with_(foam_h=foam_h))
        assert body.s_top == pytest.approx(Body(base).s_top, rel=1e-12)
        pipe, foam = body.segment("pipe"), body.segment("foam")
        bare = pipe.length if pipe else 0.0
        drilled = foam.length if foam else 0.0
        assert bare + drilled == pytest.approx(1.0, abs=1e-12)
        if foam is not None:
            # and it is the *top* of the pipe that is fat
            assert foam.s1 == pytest.approx(body.segment("rod").s0, abs=1e-12)


def test_foam_height_snaps_to_buildable_slabs():
    """Foam is cut from stock in whole 3 cm steps, so nothing between them is built."""
    for asked, built in ((0.05, 0.06), (0.07, 0.06), (0.08, 0.09), (0.21, 0.21), (0.001, 0.0)):
        foam = Body(Design(foam_h=asked)).segment("foam")
        assert (foam.length if foam else 0.0) == pytest.approx(built, abs=1e-12)


def test_a_disk_taller_than_its_pipe_is_capped_at_it():
    body = Body(Design(pipe_len=0.30, foam_h=0.50))
    assert body.segment("pipe") is None
    assert body.segment("foam").length == pytest.approx(0.30, abs=1e-12)


def test_the_sealed_bore_through_the_foam_still_displaces():
    """The empty space inside the pipe is buoyancy, not a hole in the volume.

    Booking the drilled section as "foam annulus + pipe wall" and stopping there
    is the tempting mistake: it would lose the whole bore.  Sealed, that column of
    air displaces exactly as much as the foam it replaced.
    """
    d = Design(pipe_len=1.0, pipe_d=0.050, foam_h=0.21, foam_d=0.090)
    foam = Body(d).segment("foam")
    assert foam.volume_displaced == pytest.approx(circle_area(0.090) * 0.21, rel=1e-12)
    bore = circle_area(0.050 - 2 * 0.0037) * 0.21
    assert bore / foam.volume_displaced == pytest.approx(0.224, abs=0.005)  # a fifth of it


def test_an_open_bore_through_the_foam_floods_but_the_foam_does_not():
    """``d_flood`` is the bore, ``d_inner`` the foam's hole: only the bore takes water."""
    d = Design(pipe_len=1.0, pipe_d=0.050, foam_h=0.21, foam_d=0.090, pipe_flooded=True)
    foam = Body(d).segment("foam")
    bore_area = circle_area(0.050 - 2 * 0.0037)
    assert foam.a_int == pytest.approx(bore_area, rel=1e-12)
    assert foam.a_disp == pytest.approx(circle_area(0.090) - bore_area, rel=1e-12)
    assert foam.a_disp + foam.a_int == pytest.approx(foam.a_ext, rel=1e-12)
    # The foam material itself is untouched by the flooding.
    assert foam.a_material == pytest.approx(0.25 * math.pi * (0.090**2 - 0.050**2), rel=1e-12)


def test_drilling_the_foam_swaps_foam_for_pvc_at_the_top_of_the_pipe():
    """What the correction actually costs: pipe wall where foam used to be."""
    d = Design(pipe_len=1.0, pipe_d=0.050, foam_h=0.21, foam_d=0.090)
    foam = Body(d).segment("foam")
    wall_vol = 0.25 * math.pi * (0.050**2 - (0.050 - 2 * 0.0037) ** 2) * 0.21
    foam_vol = 0.25 * math.pi * (0.090**2 - 0.050**2) * 0.21
    assert foam.mass == pytest.approx(foam_vol * 35.0 + wall_vol * 1400.0, rel=1e-12)
    # 158 g of PVC where a solid disk would have carried 4 g of foam.
    assert wall_vol * 1400.0 == pytest.approx(0.158, abs=0.002)
    assert wall_vol * 35.0 == pytest.approx(0.004, abs=0.001)


# -- the foam is a stack of disks, placed where it is wanted -------------------
#
# The volume of foam is pinned by flotation, so on a flooded pipe -- which supplies
# no buoyancy of its own -- the only design freedom left is *where up the pipe the
# disks sit*.  That one number runs from a capsize at the bottom to a GM of 47.7 cm
# at the top, which is why it had to become something the model can say.


def segment_rows(design):
    """The comparable content of a segment list: name, ends, radii, mass."""
    return [
        (s.name, s.s0, s.s1, s.d_outer, s.d_inner, s.d_flood, s.mass, s.flooded, s.shape)
        for s in Body(design).segments
    ]


def test_the_shorthand_is_exactly_one_stack_butted_against_the_pipe_top():
    """The regression that matters: the old parameterisation is a special case.

    ``foam_h``/``foam_d`` are kept as shorthand, and their meaning is *defined* as
    one stack of disks against the top of the pipe.  Both forms funnel through
    ``foam_layout``, so this asserts on the segment lists directly rather than on
    the statics -- equal drafts would hide a swapped diameter, equal masses would
    hide a swapped position.
    """
    for pipe_len, foam_h, foam_d in ((1.0, 0.21, 0.090), (1.5, 0.12, 0.075), (0.9, 0.24, 0.1195)):
        short = Design(pipe_len=pipe_len, foam_h=foam_h, foam_d=foam_d)
        n = round(foam_h / FOAM_STEP)
        explicit = short.with_(
            foam_h=0.0, foam_d=0.0,
            foam_stacks=(FoamStack(at=pipe_len - n * FOAM_STEP, d=foam_d, n=n),),
        )
        assert segment_rows(short) == segment_rows(explicit)


def test_the_partition_covers_the_whole_pipe_exactly_once():
    """No gap, no overlap, and the two ends land on the pipe's own ends."""
    designs = [
        Design(),
        Design(foam_h=0.0),
        Design(pipe_len=0.30, foam_h=0.50),
        Design(foam_stacks=(FoamStack(0.0, 0.090, 3),)),
        Design(foam_stacks=(FoamStack(0.10, 0.090, 3), FoamStack(0.40, 0.080, 2))),
        # Out of order on the way in, and one stack running off the top of the pipe.
        Design(foam_stacks=(FoamStack(0.90, 0.090, 8), FoamStack(0.20, 0.090, 2))),
    ]
    for d in designs:
        parts = foam_layout(d)
        assert parts, "a pipe of non-zero length always has at least one section"
        assert parts[0][1] == pytest.approx(0.0, abs=1e-12)
        assert parts[-1][2] == pytest.approx(d.pipe_len, abs=1e-12)
        for (_, _, s1, _), (_, s0, _, _) in zip(parts, parts[1:]):
            assert s0 == pytest.approx(s1, abs=1e-12)
        for kind, s0, s1, dia in parts:
            assert s1 > s0
            assert (dia is None) == (kind == "pipe")


def test_stacks_never_lengthen_the_stack_wherever_they_sit():
    """Threaded on, not stacked above -- the same invariant, now for any position."""
    bare = Body(Design(foam_h=0.0)).s_top
    for at in (0.0, 0.13, 0.37, 0.79, 0.95):
        d = Design(foam_stacks=(FoamStack(at=at, d=0.090, n=7),))
        assert Body(d).s_top == pytest.approx(bare, rel=1e-12)


def test_the_end_caps_are_counted_once_across_several_bare_runs():
    """Three segments called "pipe" must still carry two end caps between them.

    The caps ride on the first pipe-ish section built, which used to be unambiguous
    because there was only ever one bare run.  With the foam mid-pipe there are
    several, and the bug this guards against is silent: a few grams too many or too
    few in the mass, at the bottom of the stack, where it barely moves the draft.
    Flooding is what isolates them -- an open pipe has no caps at all, and nothing
    else about the structure changes -- so the difference is exactly their mass.
    """
    d = Design(foam_stacks=(FoamStack(0.10, 0.090, 2), FoamStack(0.50, 0.090, 2)))
    body = Body(d)
    assert [s.name for s in body.segments] == [
        "ballast", "pipe", "foam", "pipe", "foam", "pipe", "rod", "camera"
    ]
    caps = 2.0 * circle_area(0.050) * 0.0037 * 1400.0
    assert body.m_struct - Body(d.with_(pipe_flooded=True)).m_struct == pytest.approx(caps, rel=1e-12)
    # And they are on the first section, at the bottom, not spread over the three.
    first = body.segments[1]
    assert first.extra_mass == pytest.approx(caps, rel=1e-12)
    assert all(s.extra_mass == 0.0 for s in body.segments[3:6:2])


def test_a_stack_at_the_bottom_of_a_sealed_pipe_still_carries_the_caps():
    """The one case where the caps land on a foam segment rather than a bare one."""
    d = Design(foam_stacks=(FoamStack(0.0, 0.090, 7),))
    body = Body(d)
    assert [s.name for s in body.segments][:3] == ["ballast", "foam", "pipe"]
    caps = 2.0 * circle_area(0.050) * 0.0037 * 1400.0
    uncapped = Body(d.with_(pipe_flooded=True))
    got = sum(s.mass for s in body.segments) - sum(s.mass for s in uncapped.segments)
    assert got == pytest.approx(caps, rel=1e-12)


def test_two_stacks_weigh_and_displace_as_one_stack_of_the_same_total():
    """Splitting a run in two is bookkeeping, not physics."""
    one = Body(Design(foam_stacks=(FoamStack(0.20, 0.090, 6),)))
    two = Body(Design(foam_stacks=(FoamStack(0.20, 0.090, 2), FoamStack(0.26, 0.090, 4))))
    assert two.m_struct == pytest.approx(one.m_struct, rel=1e-12)
    assert two.s_cg_struct == pytest.approx(one.s_cg_struct, rel=1e-12)
    vol = lambda b: sum(s.volume_displaced for s in b.segments)  # noqa: E731
    assert vol(two) == pytest.approx(vol(one), rel=1e-12)
    assert solve_equilibrium(two).draft == pytest.approx(solve_equilibrium(one).draft, rel=1e-9)


def test_overlapping_stacks_are_refused():
    d = Design(foam_stacks=(FoamStack(0.20, 0.090, 4), FoamStack(0.25, 0.090, 2)))
    with pytest.raises(ValueError, match="overlap"):
        foam_layout(d)


def test_a_stack_too_thin_for_its_pipe_is_refused_wherever_it_sits():
    with pytest.raises(ValueError, match="must exceed the pipe"):
        foam_layout(Design(foam_stacks=(FoamStack(0.30, 0.050, 3),)))


def test_a_split_pipe_reports_one_freeboard_and_one_submergence():
    """Three runs share the name "pipe"; the report still has one row for it."""
    d = Design(pipe_len=0.90, pipe_d=0.025, pipe_wall_mm=1.5, pipe_flooded=True,
               m_ballast=2.5, rod_len=1.14,
               foam_stacks=(FoamStack(0.131, 0.1195, 5), FoamStack(0.50, 0.1195, 3)))
    body = Body(d)
    hyd = solve_equilibrium(body)
    runs = [s for s in body.segments if s.name == "pipe"]
    assert len(runs) == 3
    # Freeboard is the highest top any run reaches ...
    assert hyd.freeboard["pipe"] == pytest.approx(max(hyd.z0 + s.s1 for s in runs), rel=1e-12)
    # ... and submergence the length-weighted mean, which here is "all of it".
    assert hyd.submergence["pipe"] == pytest.approx(1.0, abs=1e-12)


#: The flooded-pipe hardware the foam-position argument was first made on: 2.366 kg
#: of steel under 90 cm of flooded 25 x 1.5 mm pipe, a 1.14 m rod, and the camera as
#: it was then -- 200 g, 12.4 cm tall, lens at its middle.  Written out here rather
#: than named, because it is a fixture for the physics and not a buoy anyone builds:
#: nothing but the foam supplies any buoyancy, so where the discs sit is the design.
FLOODED_1M5 = Design(
    m_ballast=2.366,
    pipe_len=0.90,
    pipe_d=0.025,
    pipe_wall_mm=1.5,
    pipe_flooded=True,
    rod_len=1.14,
    rod_d=0.023,
    camera=OLD_CAMERA,
)


def flooded_1m5(at: float, d: float = 0.1195, n: int = 8) -> Design:
    return FLOODED_1M5.with_(foam_stacks=(FoamStack(at=at, d=d, n=n),), foam_h=n * FOAM_STEP, foam_d=d)


def test_where_the_foam_sits_is_the_whole_design():
    """The finding this field exists for, as a test: same parts, different buoy.

    Identical hardware and identical mass -- only the height of the disc stack on
    the pipe changes -- and the buoy goes from capsizing, through the usable window,
    to a GM nine times larger with a pitch period back inside the chop.
    """
    bottom = solve_equilibrium(Body(flooded_1m5(0.0)))
    assert bottom.floats and bottom.gm < 0.0        # capsizes

    good = solve_equilibrium(Body(flooded_1m5(0.174)))
    assert good.gm == pytest.approx(0.050, abs=0.002)
    assert good.waterline_component == "pipe"

    top = solve_equilibrium(Body(flooded_1m5(0.66)))
    assert top.gm == pytest.approx(0.462, abs=0.005)
    assert top.t_pitch == pytest.approx(2.43, abs=0.01)
    # Same parts, same weight -- only the stiffness moved, by a factor of nine.
    assert top.mass_struct == pytest.approx(good.mass_struct, rel=1e-12)
    assert top.gm / good.gm > 8.0
    # A stack whose foam is all at the top has to push that foam under to float at
    # all -- the rod displaces nothing -- so it sits 30 cm deeper and carries its
    # camera 30 cm lower.
    assert top.draft > good.draft + 0.25
    assert top.camera_height < good.camera_height - 0.25
    assert min(top.camera_height, good.camera_height) >= 1.0


def test_a_waterline_on_flooded_wall_is_a_long_heave_period_and_a_fine_trim():
    """The surface crossing the wall annulus of a flooded 25 x 1.5 mm pipe.

    1.11 cm^2 of waterplane against the 4.9 cm^2 of the same pipe sealed: that is
    what buys an 11 s heave period, and it is also why a centimetre of freeboard is
    1.1 g of ballast.
    """
    hyd = solve_equilibrium(Body(flooded_1m5(0.174)))
    assert hyd.mass_struct == pytest.approx(2.936, abs=0.001)
    assert hyd.draft == pytest.approx(0.683, abs=0.001)
    assert hyd.gm == pytest.approx(0.0495, abs=0.0005)
    assert hyd.t_heave == pytest.approx(10.99, abs=0.01)
    assert hyd.t_pitch == pytest.approx(5.75, abs=0.01)
    assert hyd.waterline_component == "pipe"
    assert hyd.a_wp * 1e4 == pytest.approx(1.11, abs=0.01)
    assert RHO_WATER * hyd.a_wp * 0.01 * 1e3 == pytest.approx(1.1, abs=0.05)  # g per cm
    # 30 cm of pipe freeboard, a 114 cm rod and 6.2 cm to the lens: 1.50 m.
    assert hyd.freeboard["pipe"] == pytest.approx(0.30, abs=0.002)
    assert hyd.camera_height == pytest.approx(hyd.freeboard["pipe"] + 1.14 + 0.062, abs=0.002)


# -- the named design ---------------------------------------------------------


def test_every_named_design_floats_and_is_a_fresh_copy():
    for name in DESIGN_PRESETS:
        hyd = solve_equilibrium(Body(Design.from_preset(name)))
        assert hyd.floats, f"{name} does not float: {hyd.note}"
    # A preset handed out twice is two objects, so the CLI trimming ballast on one
    # cannot reach into the table and change the other.
    a, b = Design.from_preset("lake-1m"), Design.from_preset("lake-1m")
    a.m_ballast = 9.0
    a.camera.mass = 9.0
    assert b.m_ballast == 2.5 and b.camera.mass == 0.204
    assert DESIGN_PRESETS["lake-1m"][0].m_ballast == 2.5


def test_an_unknown_design_name_says_what_there_is():
    with pytest.raises(ValueError, match="lake-1m"):
        Design.from_preset("nope")


def test_lake_1m_puts_the_lens_a_metre_up_and_meets_its_criteria():
    """The shipped design against what ``tools/optimise_lake.py`` asked of it."""
    from spar.design import Criteria

    d = Design.from_preset("lake-1m")
    assert d.m_ballast == 2.5 and d.pipe_d == 0.025 and d.pipe_wall_mm == 1.5
    assert d.pipe_seal_above_foam and d.pipe_len <= 1.80
    assert d.rod_len >= 0.23 and d.rod_mass == 0.126
    body = Body(d)
    hyd = solve_equilibrium(body)
    assert hyd.camera_height == pytest.approx(1.00, abs=0.01)
    assert body.segment("rod").mass == pytest.approx(0.126, abs=1e-12)
    criteria = Criteria(
        tp=1.4, gm_min=0.05, period_ratio=2.0, camera_clearance_min=0.99,
        waterline_on=("pipe",), foam_depth_min=0.10, rod_clearance_min=0.10,
        reserve_mass=0.150, heel_max_deg=10.0, heel_wind=6.0,
    )
    assert criteria.check(body, hyd) == []
    # On the sealed run above the foam, not on the flooded pipe below it.
    wl = body.segment_at(hyd.draft)
    assert wl.name == "pipe" and not wl.flooded


# -- the rod is a mast, not a float -------------------------------------------


def test_the_rod_displaces_nothing_and_carries_entrained_water():
    """The assumption the whole family was re-solved under.

    Modelled as solid stock the 23 mm rod displaced 415 g/m against 123 g/m of
    weight -- 292 g/m of net lift out of a stick whose section nobody knows.  It is
    built as the material-free member instead: flooded, zero wall, mass in
    ``extra_mass``.  So it displaces nothing, the water it encloses rides along as
    entrained mass, and ``a_disp + a_int == a_ext`` still holds exactly.
    """
    body = Body(Design(rod_len=0.60, rod_d=0.023))
    rod = body.segment("rod")
    assert rod.a_disp == 0.0
    assert rod.a_int == rod.a_ext == pytest.approx(circle_area(0.023), rel=1e-12)
    assert rod.a_disp + rod.a_int == pytest.approx(rod.a_ext, abs=1e-12)
    assert rod.volume_displaced == 0.0
    # Drag and added mass still see the full envelope: an open-ended tube, not an
    # invisible one.
    assert rod.d_outer == 0.023
    assert rod.heave_added_mass(RHO_WATER) > 0.0
    # 140 g over 1.14 m, 74 g over the 60 cm default -- unchanged by any of it.
    assert rod.mass == pytest.approx(0.123 * 0.60, rel=1e-12)
    assert Body(Design(rod_len=1.14)).segment("rod").mass == pytest.approx(0.140, abs=0.001)
    # The waterplane it would offer if the surface ever reached it is nothing at all,
    # which is the same statement from the stability side.
    assert rod.a_wp_at(rod.s_cg) == 0.0
    assert rod.i_wp_at(rod.s_cg) == 0.0


def test_a_submerged_rod_entrains_water_rather_than_lifting():
    """Push the rod under and the buoy gains inertia, not buoyancy."""
    d = Design(pipe_len=0.90, pipe_d=0.025, pipe_wall_mm=1.5, pipe_flooded=True,
               rod_len=1.14, m_ballast=2.60,
               foam_stacks=(FoamStack(at=0.174, d=0.1195, n=8),))
    body = Body(d)
    hyd = solve_equilibrium(body)
    rod = body.segment("rod")
    assert hyd.draft > rod.s0, "this fixture is meant to put the rod under water"
    submerged = min(hyd.draft, rod.s1) - rod.s0
    # Not a cubic centimetre of displacement from any of it ...
    _, _, dv = displaced_volume(body, hyd.z0)
    rod_strips = body.seg_id == body.segments.index(rod)
    assert float(dv[rod_strips].sum()) == 0.0
    # ... and ~415 g of water per submerged metre carried along as inertia.
    assert hyd.mass_entrained > RHO_WATER * circle_area(0.023) * submerged * 0.99


# -- the floor every named design has to clear --------------------------------


@pytest.mark.parametrize("name", list(DESIGN_PRESETS))
def test_no_named_design_rests_its_waterline_on_the_camera(name):
    """A waterline on the camera is not a design, and never on the rod is physics.

    """
    hyd = solve_equilibrium(Body(Design.from_preset(name)))
    assert hyd.waterline_component != "camera"
    assert hyd.waterline_component != "rod"


# -- the pipe sealed above the foam -------------------------------------------


def _sealed_above(at: float, pipe_len: float = 1.20) -> Design:
    return Design(
        m_ballast=2.5, pipe_len=pipe_len, pipe_d=0.025, pipe_wall_mm=1.5,
        pipe_seal_above_foam=True, rod_len=0.40, rod_mass=0.126,
        foam_stacks=(FoamStack(at=at, d=0.12, n=6),),
    )


def test_sealed_above_foam_floods_to_the_foam_top_and_seals_the_rest():
    d = _sealed_above(0.30)
    body = Body(d)
    top = 0.30 + 6 * FOAM_STEP
    pipe0 = body.segment("pipe").s0  # the bottom of the pipe, above the ballast ball
    for seg in body.segments:
        if seg.name not in ("pipe", "foam"):
            continue
        below = seg.s1 - pipe0 <= top + 1e-9
        assert seg.flooded == below, f"{seg.name} {seg.s0 - pipe0:.2f}-{seg.s1 - pipe0:.2f}"
    # The seal falls on a layout boundary: no section straddles the foam top.
    assert any(abs(seg.s0 - pipe0 - top) < 1e-12 and not seg.flooded for seg in body.segments)


def test_sealed_above_foam_books_the_two_caps_once():
    wall = 1.5e-3
    caps = 2.0 * circle_area(0.025) * wall * 1400.0
    body = Body(_sealed_above(0.30))
    sealed = [s for s in body.segments if s.name == "pipe" and not s.flooded]
    assert len(sealed) == 1 and sealed[0].extra_mass == pytest.approx(caps, rel=1e-12)
    flooded_pipe = [s for s in body.segments if s.name == "pipe" and s.flooded]
    assert all(s.extra_mass == 0.0 for s in flooded_pipe)
    # And the whole stack weighs exactly that much more than the all-flooded build.
    open_ = Body(_sealed_above(0.30).with_(pipe_seal_above_foam=False, pipe_flooded=True))
    assert body.m_struct - open_.m_struct == pytest.approx(caps, rel=1e-9)


def test_sealed_above_foam_is_the_flooded_pipe_when_the_foam_is_at_the_top():
    pipe_len = 0.30 + 6 * FOAM_STEP  # the stack ends exactly at the pipe top
    a = Body(_sealed_above(0.30, pipe_len))
    b = Body(_sealed_above(0.30, pipe_len).with_(pipe_seal_above_foam=False, pipe_flooded=True))
    assert a.m_struct == pytest.approx(b.m_struct, rel=1e-12)
    ha, hb = solve_equilibrium(a), solve_equilibrium(b)
    assert ha.draft == pytest.approx(hb.draft, abs=1e-9)
    assert ha.gm == pytest.approx(hb.gm, abs=1e-9)


def test_sealed_above_foam_without_foam_falls_back_to_pipe_flooded():
    base = Design(pipe_seal_above_foam=True, foam_h=0.0)
    for flooded in (True, False):
        segs = Body(base.with_(pipe_flooded=flooded)).segments
        assert all(s.flooded == flooded for s in segs if s.name == "pipe")


def test_rod_mass_is_the_same_at_any_length():
    for length in (0.23, 0.50, 1.14):
        body = Body(Design(rod_len=length, rod_mass=0.126))
        assert body.segment("rod").mass == pytest.approx(0.126, rel=1e-12)
    # Unset, the material's per-metre figure still applies.
    assert Body(Design(rod_len=1.0)).segment("rod").mass == pytest.approx(0.123, rel=1e-12)


def test_the_lens_sits_lens_at_above_the_camera_bottom():
    body = Body(Design(camera=CameraSpec(mass=0.204, height=0.12, lens_at=0.10)))
    cam = body.segment("camera")
    assert body.s_camera == pytest.approx(cam.s0 + 0.10, abs=1e-12)
    # The CG is still the box's middle: ``lens_at`` moves the optics, not the mass.
    assert cam.s_cg == pytest.approx(cam.s0 + 0.06, abs=1e-12)
    # An optical centre above the box is clamped to its top.
    tall = Body(Design(camera=CameraSpec(height=0.05, lens_at=0.10)))
    assert tall.s_camera == pytest.approx(tall.segment("camera").s1, abs=1e-12)


def test_pipe_above_the_water_catches_wind():
    """Every dry member has windage, not only the rod and the camera.

    The sealed pipe that stands above the surface is 25 mm of tube -- more area per
    metre than the 23 mm stick -- and leaving it out made a long dry pipe look free.
    """
    body = Body(Design.from_preset("lake-1m"))
    for seg in body.segments:
        if seg.name == "pipe":
            assert seg.wind_area == pytest.approx(0.025 * seg.length, rel=1e-12)
        if seg.name == "foam":
            assert seg.wind_area == pytest.approx(seg.d_outer * seg.length, rel=1e-12)


def test_the_margin_criteria_catch_a_buoy_with_no_margin():
    """The motion-only optimum: 15 cm of sealed pipe above water, GM 5.2 cm."""
    from spar.design import Criteria

    d = Design.from_preset("lake-1m").with_(
        pipe_len=1.003, rod_len=0.75, foam_h=0.27, foam_d=0.111,
        foam_stacks=(FoamStack(at=0.09, d=0.111, n=9),),
    )
    body = Body(d)
    hyd = solve_equilibrium(body)
    v = Criteria(reserve_mass=0.150, heel_max_deg=10.0, heel_wind=6.0,
                 camera_clearance_min=0.0).check(body, hyd)
    assert any(x.startswith("+150 g drowns it") for x in v)
    assert any(x.startswith("heel ") for x in v)
