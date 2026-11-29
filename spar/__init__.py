"""Spar-buoy physics simulator.

A planar (surge-heave-pitch) rigid-body model of a camera mast floating free on a
lake, with strip-wise Morison loads integrated along the body so that the buoy may
span a large fraction of a wavelength.
"""

from .components import G, RHO_AIR, RHO_WATER, FoamStack
from .body import Body, Design
from .presets import DESIGN_PRESETS
from .waves import WaveField, PRESETS

__all__ = ["G", "RHO_AIR", "RHO_WATER", "Body", "Design", "DESIGN_PRESETS", "FoamStack",
           "WaveField", "PRESETS"]
__version__ = "0.1.0"
