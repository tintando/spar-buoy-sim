"""Named designs, the way :data:`spar.waves.PRESETS` names sea states.

A preset is a whole :class:`~spar.body.Design`, so it carries the ballast, the
pipe, where the foam sits and the mast in one name.

There is one: ``lake-1m``, the buoy actually being built, as ``tools/optimise_lake.py``
sized it.  The hardware is fixed -- a 2.5 kg steel ball, 25 x 1.5 mm PVC pipe
flooded up to the top of the foam and sealed above it, a 126 g stick, a 204 g
camera -- and the optimiser chose the discs, where they sit, the rod length, and
the pipe length that puts the lens 1.00 m above still water.  Margins were hard
constraints: it survives 150 g of unplanned weight at the camera, and heels under
10 degrees in a steady 6 m/s wind.

Positions are stored rounded to the millimetre.  A millimetre of disc position is
worth well under 0.01 cm of GM, so the round number loses nothing, and it is
also the one a builder can actually cut to.

Reach it as ``Design.from_preset("lake-1m")`` or, from the command line, as
``--design lake-1m``.
"""

from __future__ import annotations

from .body import Design
from .components import MATERIALS, CameraSpec, FoamStack

#: The lake buoy.  Five 149 mm XPS discs from 33.0 cm up 125.4 cm of pipe, a 55 cm
#: stick and the camera on top: GM 17.5 cm, T_heave 5.33 s, T_pitch 2.97 s, lens
#: 100.0 cm up.  The waterline sits on the sealed pipe, 42 cm above the top of the
#: foam, so chop never reaches the discs; the pipe top -- the bottom of the stick --
#: is 35 cm clear of still water.  That 35 cm of sealed pipe is the reserve: 171 g
#: can go on the camera before the surface leaves the pipe.  The GM is what holds the
#: heel to 9.6 degrees in a 6 m/s wind, and it is paid for in wave motion -- 0.51 deg
#: RMS tilt in light chop against 0.29 for the motion-only optimum, which heeled 33.
#:
#: ``foam_h``/``foam_d`` match the stack even though ``foam_stacks`` overrides them,
#: so a design stripped of its stacks -- an old importer, a solver that only knows
#: the scalar fields -- degrades to the same amount of foam.
LAKE_1M = Design(
    m_ballast=2.5,
    rho_ballast=MATERIALS["steel"],
    pipe_len=1.254,
    pipe_d=0.025,
    pipe_wall_mm=1.5,
    pipe_flooded=False,
    pipe_seal_above_foam=True,
    rho_pipe=MATERIALS["pvc"],
    foam_stacks=(FoamStack(at=0.330, d=0.149, n=5),),
    foam_h=0.15,
    foam_d=0.149,
    rho_foam=MATERIALS["foam_xps"],
    foam_absorption=0.0,
    rod_len=0.55,
    rod_d=0.023,
    rod_mass=0.126,
    camera=CameraSpec(mass=0.204, height=0.12, lens_at=0.10),
    n_strips=160,
)

#: Named designs: name -> (design, description).
DESIGN_PRESETS: dict[str, tuple[Design, str]] = {
    "lake-1m": (
        LAKE_1M,
        "the lake buoy: 2.5 kg ball, 125.4 cm of 25 mm pipe sealed above 5 x 149 mm discs "
        "from 33 cm up, 55 cm stick -- lens 1.00 m up, GM 17.5 cm, 171 g reserve, "
        "9.6 deg heel at 6 m/s",
    ),
}


def describe(name: str) -> str:
    """The one-line description behind a preset name."""
    try:
        return DESIGN_PRESETS[name][1]
    except KeyError as exc:
        raise ValueError(f"unknown preset {name!r}; try {', '.join(DESIGN_PRESETS)}") from exc
