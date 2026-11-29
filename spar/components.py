"""Materials, standard sizes and the axisymmetric segment that the stack is built from.

Body coordinates
----------------
``s`` runs along the body axis, ``s = 0`` at the bottom of the ballast and
increasing towards the camera.  Every component is an axisymmetric annulus
``(s0, s1, d_outer, d_inner)``.

Displacement bookkeeping
------------------------
Each segment exposes three areas per unit length, and keeping them distinct is
what stops the classic sealed/flooded double-count:

``a_disp``
    Area whose volume is displaced by the *structure*: the full outer circle for
    a sealed member, the wall annulus only for a flooded one (the water inside a
    flooded member is part of the lake, not part of the displaced volume).
``a_ext``
    Outer envelope area.  Drives added mass and Froude-Krylov, which see the
    outer surface whether or not the member is flooded.
``a_int``
    Interior area of a flooded member.  The water filling it is carried as
    *entrained* mass: it adds inertia and is driven by the undisturbed pressure
    gradient, but it is exactly neutrally buoyant, so it contributes no net
    static force.

Two inner diameters, not one
---------------------------
``d_inner`` bounds the *material* and ``d_flood`` bounds the *void open to the
lake*, and they are only the same thing on a bare pipe.  Where the pipe runs
through the foam disk the section is foam from ``foam_d`` in to ``pipe_d``, then
pipe wall, then the bore: the material stops at ``d_inner = pipe_d`` while the
water (if the pipe is open) only reaches ``d_flood = the bore``.  Collapsing
the two would either flood the foam or seal the pipe.

The material-free member
------------------------
``d_inner == d_outer`` is legal and deliberate: a segment with no wall of its
own, whose mass is carried entirely in ``extra_mass``.  Flooded, it is a tube
whose wall has zero thickness -- ``a_disp = 0``, ``a_int = a_ext`` -- so it
displaces nothing while still presenting its outer envelope to drag and added
mass, and still carrying the water it encloses as entrained mass.  That is what
the rod is: an open-ended stick of unknown section that no one should be counting
on for lift.  Only ``d_inner > d_outer`` -- a void wider than the envelope that
bounds it -- is rejected.

``a_disp + a_int == a_ext`` always holds, which is the identity ``test_hydrostatics``
checks when it compares the sealed and flooded bookkeeping against hand values.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

G = 9.80665
RHO_WATER = 998.0  # fresh water, ~20 C
RHO_AIR = 1.225

#: Bulk densities, kg/m^3.
MATERIALS: dict[str, float] = {
    "steel": 7850.0,
    "lead": 11340.0,
    "stainless": 7900.0,
    "pvc": 1400.0,
    "abs": 1050.0,
    "foam_xps": 35.0,
    "foam_eps": 20.0,
    "foam_pu": 45.0,
    "carbon": 1600.0,
    "aluminium": 2700.0,
    "water": RHO_WATER,
}

#: Nominal PVC-U pressure pipe: outer diameter (mm) -> wall thickness (mm).
PVC_NOMINAL: dict[int, float] = {32: 2.4, 40: 3.0, 50: 3.7, 63: 4.7}

#: The foam disk is cut from stock in whole 3 cm steps, so its height is not a
#: continuous variable: every height the engine builds is a multiple of this.
FOAM_STEP = 0.03


#: Rod presets: name -> (linear density kg/m, description).
#: ``generic`` is the default and reproduces the 140 g of the 1.14 m stick this
#: mast replaces.  If the real rod's mass is known, that one number should
#: replace it -- mass this far above the CG is what most directly erodes stability.
ROD_PRESETS: dict[str, tuple[float, str]] = {
    "generic": (0.123, "generic 23 mm stick, 123 g/m (140 g over 1.14 m)"),
    "carbon": (0.111, "23x1.0 mm carbon tube"),
    "aluminium": (0.274, "23x1.5 mm aluminium tube"),
    "pvc_solid": (0.582, "23 mm solid PVC rod"),
    "pvc_tube": (0.192, "23x3.0 mm PVC tube"),
}


def circle_area(d: float) -> float:
    return 0.25 * math.pi * d * d


def annulus_area(d_outer: float, d_inner: float) -> float:
    return 0.25 * math.pi * (d_outer * d_outer - d_inner * d_inner)


def second_moment(d_outer: float, d_inner: float = 0.0) -> float:
    """Second moment of area of an annular waterplane, m^4."""
    return math.pi * (d_outer**4 - d_inner**4) / 64.0


def snap_foam_height(h: float) -> float:
    """Nearest buildable foam height: a whole number of :data:`FOAM_STEP` slabs."""
    if h <= 0:
        return 0.0
    return round(h / FOAM_STEP) * FOAM_STEP


@dataclass(frozen=True)
class FoamStack:
    """One run of identical discs, drilled and threaded onto the pipe.

    ``at`` is measured **from the bottom of the pipe**, not from the keel.  The
    ballast is a ball sized from its own mass, so its diameter -- and with it the
    keel-to-pipe offset -- moves whenever the ballast does.  A keel-referenced
    position would therefore slide the foam up and down the pipe every time
    ``trim_ballast`` touched the weight, which is exactly what ``--trim`` and the
    whole solver do.  Referenced to the pipe, the number means what a builder
    would measure: how far up the tube the first disc sits.

    ``n`` is a whole count of :data:`FOAM_STEP` slabs, so the height is buildable
    by construction rather than by snapping.  Where the stack sits, though, is
    continuous -- and when the foam is the only buoyant member of the stack, that
    one number spans everything from a capsize to a 45 cm GM.
    """

    at: float  # m from the bottom of the pipe to the bottom of the stack
    d: float  # m outer diameter
    n: int  # whole 3 cm discs

    @property
    def height(self) -> float:
        return self.n * FOAM_STEP


#: A sphere's mean cross-section over its own diameter, as a fraction of its
#: equatorial circle: (pi D^3 / 6) / D / (pi D^2 / 4) = 2/3.  Every "per unit
#: length" area of a sphere segment is that fraction of the equator, which is
#: exactly what makes ``a_disp * length == volume_displaced`` hold for it too.
SPHERE_AREA_FACTOR = 2.0 / 3.0

#: Blunt-body axial drag relative to a flat disk: Cd_sphere / Cd_disk ~ 0.47/1.17.
#: ``cd_a`` stays a disk-referenced coefficient, and a spherical end simply
#: presents less of it.
SPHERE_END_CD_FACTOR = 0.40


@dataclass
class Segment:
    """One axisymmetric slice of the stack, in body coordinates.

    ``shape`` is ``"cylinder"`` (an annulus of constant diameter) or ``"sphere"``
    (a solid ball, ``length == d_outer``).  The sphere exists for the ballast: a
    lump of steel on the end of the pipe is a ball, not a slug of pipe-diameter
    stock, and drawing it as one is the only way its size reads correctly on the
    page.  Its diameter follows from its mass and density, so buoyancy and
    displacement track the weight with no extra design variable.
    """

    name: str
    s0: float  # m, lower end along the body axis
    s1: float  # m, upper end
    d_outer: float  # m
    d_inner: float = 0.0  # m, inner bound of the material; 0 for a solid member
    d_flood: float = 0.0  # m, void open to the lake; 0 -> same as d_inner
    rho: float = MATERIALS["pvc"]  # kg/m^3, of the *material*
    flooded: bool = False
    extra_mass: float = 0.0  # kg, lumped uniformly over the segment (end caps, camera guts)
    cd_n: float = 1.2  # transverse drag coefficient
    ca_n: float = 1.0  # transverse added-mass coefficient
    ca_a: float = 0.0  # axial added-mass coefficient
    wind_area: float = 0.0  # m^2, projected area when above the waterline
    shape: str = "cylinder"  # "cylinder" | "sphere"

    def __post_init__(self) -> None:
        if self.s1 < self.s0:
            raise ValueError(f"segment {self.name!r}: s1 < s0")
        if self.d_inner > self.d_outer and self.d_outer > 0:
            raise ValueError(f"segment {self.name!r}: d_inner > d_outer")
        if self.d_flood <= 0:
            self.d_flood = self.d_inner
        if self.d_flood > self.d_inner + 1e-12:
            raise ValueError(f"segment {self.name!r}: d_flood > d_inner -- the void must lie inside the material")
        if self.flooded and self.d_flood <= 0:
            raise ValueError(f"segment {self.name!r}: flooded but solid")
        if self.shape not in ("cylinder", "sphere"):
            raise ValueError(f"segment {self.name!r}: unknown shape {self.shape!r}")
        if self.shape == "sphere":
            if self.flooded or self.d_inner > 0:
                raise ValueError(f"segment {self.name!r}: a sphere is solid")
            if abs(self.length - self.d_outer) > 1e-12:
                raise ValueError(f"segment {self.name!r}: a sphere's length must equal its diameter")

    @property
    def is_sphere(self) -> bool:
        return self.shape == "sphere"

    @property
    def length(self) -> float:
        return self.s1 - self.s0

    @property
    def radius(self) -> float:
        return 0.5 * self.d_outer

    # -- mean areas: constant along a cylinder, volume-preserving on a sphere --

    @property
    def a_ext(self) -> float:
        """Outer envelope area -- added mass, Froude-Krylov, drag width."""
        if self.is_sphere:
            return SPHERE_AREA_FACTOR * circle_area(self.d_outer)
        return circle_area(self.d_outer)

    @property
    def a_int(self) -> float:
        """Interior area carrying entrained water (0 unless flooded)."""
        return circle_area(self.d_flood) if self.flooded else 0.0

    @property
    def a_disp(self) -> float:
        """Structural displacement area: outer circle sealed, wall annulus flooded."""
        return self.a_ext - self.a_int

    @property
    def a_material(self) -> float:
        """Cross-section of solid material."""
        if self.is_sphere:
            return SPHERE_AREA_FACTOR * circle_area(self.d_outer)
        return annulus_area(self.d_outer, self.d_inner)

    @property
    def i_wp(self) -> float:
        """Waterplane second moment, at the widest section.

        Only a reference value on a sphere, where it varies along the axis --
        :meth:`i_wp_at` is what the hydrostatics actually asks.
        """
        return self.i_wp_at(self.s_cg)

    # -- local geometry: where the free surface actually is -------------------

    def d_at(self, s):
        """Outer diameter at axis coordinate ``s``."""
        if not self.is_sphere:
            return self.d_outer
        r = self.radius
        u = np.asarray(s, dtype=float) - self.s_cg
        return 2.0 * np.sqrt(np.clip(r * r - u * u, 0.0, None))

    def a_wp_at(self, s) -> float:
        """Waterplane area if the free surface cuts this segment at ``s``."""
        if self.is_sphere:
            return float(circle_area(self.d_at(s)))
        return self.a_disp

    def i_wp_at(self, s) -> float:
        """Waterplane second moment if the free surface cuts this segment at ``s``."""
        if self.is_sphere:
            return float(second_moment(float(self.d_at(s))))
        if self.flooded:
            return second_moment(self.d_outer, self.d_flood)
        return second_moment(self.d_outer)

    def strip_volume(self, s_lo, s_hi):
        """Exact displaced volume between two axis coordinates.

        Integrating the local circle in closed form rather than sampling it keeps
        the sphere's mass and displacement exact at any strip count -- the midpoint
        rule would leave an O(1/n^2) error in both, and a ballast segment only gets
        a handful of strips.
        """
        lo = np.asarray(s_lo, dtype=float)
        hi = np.asarray(s_hi, dtype=float)
        if not self.is_sphere:
            return self.a_disp * (hi - lo)
        r = self.radius
        a = np.clip(lo - self.s_cg, -r, r)
        b = np.clip(hi - self.s_cg, -r, r)
        cap = lambda u: r * r * u - u**3 / 3.0  # noqa: E731 -- the antiderivative, named
        return math.pi * (cap(b) - cap(a))

    # -- bulk properties ------------------------------------------------------

    @property
    def mass(self) -> float:
        """Structural mass only -- entrained water is handled separately."""
        return self.a_material * self.length * self.rho + self.extra_mass

    @property
    def volume_material(self) -> float:
        return self.a_material * self.length

    @property
    def volume_displaced(self) -> float:
        """Structural displacement of the whole segment, if fully submerged."""
        return self.a_disp * self.length

    @property
    def volume_internal(self) -> float:
        return self.a_int * self.length

    @property
    def s_cg(self) -> float:
        return 0.5 * (self.s0 + self.s1)

    @property
    def i_transverse(self) -> float:
        """Pitch inertia about the segment's own CG."""
        if self.is_sphere:
            return 0.4 * self.mass * self.radius**2
        r_out, r_in = 0.5 * self.d_outer, 0.5 * self.d_inner
        return self.mass * (self.length**2 / 12.0 + (r_out**2 + r_in**2) / 4.0)

    # -- the end of the stack that faces the water ---------------------------

    def heave_added_mass(self, rho: float) -> float:
        """Axial added mass of this segment taken as the bottom of the stack."""
        if self.is_sphere:
            return 0.5 * rho * (math.pi * self.d_outer**3 / 6.0)
        return rho * self.d_outer**3 / 3.0  # circular disk in heave, (8/3) rho a^3

    @property
    def end_drag_area(self) -> float:
        """Frontal area for axial form drag, already scaled for bluntness."""
        area = circle_area(self.d_outer)
        return SPHERE_END_CD_FACTOR * area if self.is_sphere else area


@dataclass
class CameraSpec:
    """Insta360 X5-ish: 204 g in a small box on top of the rod."""

    mass: float = 0.204  # kg
    width: float = 0.046  # m, across the lens axis
    depth: float = 0.040  # m
    height: float = 0.12  # m
    cg_offset: float = 0.5  # fraction of height where the CG sits -- mass only
    lens_at: float = 0.10  # m from the camera's bottom up to its optical centre

    @property
    def wind_area(self) -> float:
        return self.width * self.height

    @property
    def d_equiv(self) -> float:
        """Diameter of the cylinder with the same horizontal section area."""
        return math.sqrt(4.0 * self.width * self.depth / math.pi)

    @property
    def volume(self) -> float:
        return self.width * self.depth * self.height


def pipe_wall(d_outer_mm: float, wall_mm: float | None = None) -> float:
    """Wall thickness in metres: an explicit override, else the nearest nominal size."""
    if wall_mm is not None:
        return wall_mm * 1e-3
    nominal = min(PVC_NOMINAL, key=lambda d: abs(d - d_outer_mm))
    return PVC_NOMINAL[nominal] * 1e-3
