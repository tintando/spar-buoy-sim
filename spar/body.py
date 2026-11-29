"""The buoy: a bottom-up stack of segments, discretised into strips.

The design variables are all in :class:`Design`.  :class:`Body` turns a design
into segments, mass properties, and a fixed strip set; :meth:`Body.wetted_geometry`
then slices that strip set against an arbitrary instantaneous free surface, so the
waterline may cross any component and the loads are integrated along the body
rather than lumped at a point.

Rigid-body reference point
--------------------------
The equations of motion are written about the *inertial* CG, which includes the
entrained water of a flooded pipe.  Gravity, however, acts only on the structure,
at the structural CG -- the entrained water is exactly neutrally buoyant, so its
weight is cancelled by its own buoyancy and it contributes inertia alone.  The two
centres coincide unless a flooded member is in the stack.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

import numpy as np

from .components import (
    FOAM_STEP,
    G,
    MATERIALS,
    RHO_WATER,
    ROD_PRESETS,
    CameraSpec,
    FoamStack,
    Segment,
    annulus_area,
    circle_area,
    pipe_wall,
    snap_foam_height,
)


@dataclass
class Design:
    """Every free dimension of the buoy, in SI units (metres, kilograms)."""

    # --- ballast -----------------------------------------------------------
    m_ballast: float = 1.5  # kg
    rho_ballast: float = MATERIALS["steel"]

    # --- PVC pipe ----------------------------------------------------------
    pipe_len: float = 1.0  # m
    pipe_d: float = 0.050  # m outer diameter
    pipe_wall_mm: float | None = None  # None -> nearest nominal size
    pipe_flooded: bool = False
    # Flooded from the bottom of the pipe to the top of the highest foam run and
    # sealed (air-filled) above it.  Overrides ``pipe_flooded`` whenever there is
    # foam to put the seal on; with none it falls back to ``pipe_flooded``.
    pipe_seal_above_foam: bool = False
    rho_pipe: float = MATERIALS["pvc"]

    # --- foam --------------------------------------------------------------
    # The disks are threaded onto the pipe, not stacked above it, so the foam eats
    # into ``pipe_len`` rather than adding to the stack.  Cut from slab stock, so
    # every height built is a whole number of ``FOAM_STEP`` layers.
    #
    # ``foam_h``/``foam_d`` are the shorthand: one disk butted against the *top* of
    # the pipe, which is what the whole model used to be able to express.
    # ``foam_stacks`` is the general form -- any number of runs of identical disks,
    # each placed where it is wanted along the pipe -- and when it is non-empty it
    # **overrides** the shorthand.  It exists because when the foam is the only
    # buoyant member -- a flooded pipe is near enough a wash -- *where* it sits is the largest
    # lever in the model: the same disks at the bottom of the pipe capsize the buoy
    # and at the top give a GM of 45 cm and five times the tilt rate.  The usable
    # window is a few centimetres wide, and the shorthand cannot name any point in it.
    foam_h: float = 0.21  # m
    foam_d: float = 0.090  # m
    foam_stacks: tuple[FoamStack, ...] = ()  # overrides foam_h/foam_d when non-empty
    rho_foam: float = MATERIALS["foam_xps"]
    foam_absorption: float = 0.0  # fraction of foam volume taken up by soaked water

    # --- rod ---------------------------------------------------------------
    rod_len: float = 0.60  # m
    rod_d: float = 0.023  # m
    rod_material: str = "generic"
    rod_lin_density: float | None = None  # kg/m, overrides the preset
    # kg for the whole rod, overriding both of the above: a stick that weighs what
    # it weighs whatever length it is cut to.
    rod_mass: float | None = None

    # --- camera ------------------------------------------------------------
    camera: CameraSpec = field(default_factory=CameraSpec)

    # --- hydrodynamic coefficients ----------------------------------------
    cd_n: float = 1.2  # transverse cylinder drag
    cd_a: float = 1.5  # axial form drag on the bottom end disk
    ca_n: float = 1.0  # transverse added mass
    ca_a: float = 0.0  # axial added mass along the slender body

    # --- environment -------------------------------------------------------
    rho_water: float = RHO_WATER

    # --- numerics ----------------------------------------------------------
    n_strips: int = 160

    def rod_mass_per_m(self) -> float:
        if self.rod_mass is not None and self.rod_len > 0:
            return self.rod_mass / self.rod_len
        if self.rod_lin_density is not None:
            return self.rod_lin_density
        try:
            return ROD_PRESETS[self.rod_material][0]
        except KeyError as exc:  # pragma: no cover - guarded by the CLI
            raise ValueError(f"unknown rod material {self.rod_material!r}") from exc

    def with_(self, **kw) -> "Design":
        """A copy with some fields replaced -- used by the sweeps and the solver."""
        return replace(self, **kw)

    @classmethod
    def from_preset(cls, name: str) -> "Design":
        """A fresh copy of one of the named designs in :mod:`spar.presets`."""
        from .presets import DESIGN_PRESETS

        try:
            design, _ = DESIGN_PRESETS[name]
        except KeyError as exc:
            raise ValueError(f"unknown preset {name!r}; try {', '.join(DESIGN_PRESETS)}") from exc
        # A copy, camera included: the table holds one instance per name and callers
        # (the CLI, the solver) treat what they get back as theirs to modify.
        return replace(design, camera=replace(design.camera))


#: A section of the pipe: ``(kind, s0, s1, d)`` with ``kind`` either ``"pipe"``
#: (bare tube) or ``"foam"`` (disks drilled over it, ``d`` their outer diameter).
#: Coordinates run from the *bottom of the pipe*, not the keel.
PipeSection = tuple[str, float, float, float | None]


def foam_layout(design: Design) -> list[PipeSection]:
    """The full partition of the pipe into bare runs and drilled-foam runs.

    Returns an ordered list of ``("pipe" | "foam", s0, s1, d_or_None)`` covering
    ``[0, pipe_len]`` with no gap and no overlap, measured from the bottom of the
    pipe.  The disks are drilled and threaded onto the pipe, so they never lengthen
    the stack -- they convert stretches of it into fat sections.

    Both ways of saying where the foam goes funnel through here, and the shorthand
    is expressed *in terms of* the general form -- ``foam_h``/``foam_d`` become a
    single stack butted against the top of the pipe -- so the geometry the engine
    used to build is reproduced by construction rather than by a parallel branch.

    Every normalisation lives here rather than in :class:`Design`, so that the
    Python and JavaScript engines agree on the geometry they build from the same
    numbers: slab snapping, capping at the pipe, ordering, the overlap check, and
    the requirement that a disk be fatter than the pipe it is drilled over.
    """
    d = design
    pipe_len = max(d.pipe_len, 0.0)

    runs: list[tuple[float, float, float]] = []  # (at, height, diameter)
    if d.foam_stacks:
        for st in d.foam_stacks:
            at = min(max(st.at, 0.0), pipe_len)
            # A stack that runs off the top is cut short at it, the same way an
            # over-tall single disk always has been -- the pipe is what it is
            # threaded onto, so there is nothing above the pipe to thread it to.
            h = min(max(st.n, 0) * FOAM_STEP, pipe_len - at)
            if h > 0:
                runs.append((at, h, st.d))
        runs.sort(key=lambda r: r[0])
        for (a0, h0, _), (a1, _, _) in zip(runs, runs[1:]):
            if a1 < a0 + h0 - 1e-12:
                raise ValueError(
                    f"foam stacks overlap: one runs {a0 * 1e2:.1f}-{(a0 + h0) * 1e2:.1f} cm "
                    f"up the pipe and the next starts at {a1 * 1e2:.1f} cm"
                )
    else:
        foam_h = min(snap_foam_height(d.foam_h), pipe_len)
        if foam_h > 0:
            runs.append((pipe_len - foam_h, foam_h, d.foam_d))

    for _, _, dia in runs:
        if dia <= d.pipe_d:
            raise ValueError(
                f"foam diameter {dia * 1e3:.0f} mm must exceed the pipe it is "
                f"threaded onto ({d.pipe_d * 1e3:.0f} mm)"
            )

    out: list[PipeSection] = []
    at = 0.0
    for a, h, dia in runs:
        if a > at:
            out.append(("pipe", at, a, None))
        out.append(("foam", a, a + h, dia))
        at = a + h
    if pipe_len > at:
        out.append(("pipe", at, pipe_len, None))
    return out


def build_segments(design: Design) -> list[Segment]:
    """Bottom-up stack: ballast, pipe interleaved with foam-on-pipe, rod, camera."""
    d = design
    segs: list[Segment] = []
    s = 0.0

    # Ballast: a ball of its material hung on the bottom of the pipe.  Its
    # diameter is not a design variable -- it follows from the mass and the
    # density, ``D = (6 m / (pi rho))**(1/3)``, so displacement tracks the weight
    # automatically.  A ball is also what a real weight on the end of a pipe
    # looks like, which the old pipe-diameter slug did not: at 1.5 kg of steel
    # that slug was a 50 mm x 97 mm cylinder indistinguishable from the pipe
    # above it, where the ball is 71 mm across and reads as what it is.
    v_ballast = d.m_ballast / d.rho_ballast
    d_ballast = (6.0 * v_ballast / math.pi) ** (1.0 / 3.0) if v_ballast > 0 else 0.0
    if d_ballast > 0:
        segs.append(
            Segment(
                name="ballast",
                s0=s,
                s1=s + d_ballast,
                d_outer=d_ballast,
                rho=d.rho_ballast,
                cd_n=d.cd_n,
                ca_n=d.ca_n,
                ca_a=d.ca_a,
                shape="sphere",
            )
        )
        s += d_ballast

    # The pipe, walked section by section up :func:`foam_layout`'s partition.  A
    # run of N identical disks is ONE segment of height N*FOAM_STEP rather than N
    # segments: physically identical, and it keeps the segment count -- and with it
    # ``_discretise``'s floor of two strips per segment -- proportional to the
    # geometry rather than to the slab thickness.
    #
    # Sealed members carry end caps; flooded ones carry wall only and pick up
    # entrained interior water through ``flooded=True``.  The caps go onto the
    # first sealed section built, whichever kind it turns out to be -- with the foam
    # anywhere but the very bottom that is a bare run, but a stack sitting at the
    # bottom of the pipe has to carry them itself or they vanish from the mass.
    #
    # ``pipe_seal_above_foam`` floods every section up to the top of the highest
    # foam run and seals the rest.  That top is always a boundary of the layout, so
    # no section needs splitting; the two caps -- the seal and the top plug where the
    # rod goes in -- ride on the first sealed run, the one they bound.
    wall = pipe_wall(d.pipe_d * 1e3, d.pipe_wall_mm)
    d_bore = max(d.pipe_d - 2.0 * wall, 1e-4)
    layout = foam_layout(d)
    foam_top = max((b for kind, _, b, _ in layout if kind == "foam"), default=None)
    caps = 2.0 * circle_area(d.pipe_d) * wall * d.rho_pipe
    for kind, a, b, dia in layout:
        if d.pipe_seal_above_foam and foam_top is not None:
            flooded = b <= foam_top + 1e-12
        else:
            flooded = d.pipe_flooded
        cap_mass = 0.0 if flooded else caps
        if kind == "pipe":
            segs.append(
                Segment(
                    name="pipe",
                    s0=s + a,
                    s1=s + b,
                    d_outer=d.pipe_d,
                    d_inner=d_bore,
                    rho=d.rho_pipe,
                    flooded=flooded,
                    extra_mass=cap_mass,
                    cd_n=d.cd_n,
                    ca_n=d.ca_n,
                    ca_a=d.ca_a,
                    # Whatever of the pipe stands above the surface catches wind like
                    # the rod does; 25 mm of tube is more area than the 23 mm stick.
                    wind_area=d.pipe_d * (b - a),
                )
            )
        else:
            # Foam, with the pipe running through it.  The section is three
            # materials at three radii -- foam from the disk diameter in to the
            # pipe, then pipe wall, then the bore -- so it is booked as a foam
            # annulus (``d_inner = pipe_d`` gives the right foam volume) carrying
            # the pipe wall as extra mass, with the bore tracked separately by
            # ``d_flood``.
            #
            # The bore is the part that is easy to get wrong in both directions.
            # It is *empty*, so no foam mass belongs there -- but a sealed pipe's
            # bore still displaces, and on the default design that is 299 cm^3, a
            # fifth of the whole foam section's displacement.  Booking the section
            # as "foam annulus plus pipe wall" and stopping there would quietly
            # throw 300 g of buoyancy away.  What the drilling really costs is the
            # swap of foam for PVC over the wall annulus: 158 g of pipe where 4 g
            # of foam used to be, and at the top of the pipe, where added weight
            # hurts KG most.
            h = b - a
            v_foam = annulus_area(dia, d.pipe_d) * h
            soaked = d.foam_absorption * v_foam * d.rho_water
            pipe_in_foam = annulus_area(d.pipe_d, d_bore) * h * d.rho_pipe
            segs.append(
                Segment(
                    name="foam",
                    s0=s + a,
                    s1=s + b,
                    d_outer=dia,
                    d_inner=d.pipe_d,
                    d_flood=d_bore,
                    rho=d.rho_foam,
                    flooded=flooded,
                    extra_mass=soaked + pipe_in_foam + cap_mass,
                    cd_n=d.cd_n,
                    ca_n=d.ca_n,
                    ca_a=d.ca_a,
                    wind_area=dia * (b - a),
                )
            )
        if not flooded:
            caps = 0.0
    s += max(d.pipe_len, 0.0)

    # Rod: uniform diameter, mass set by a linear density -- and it displaces
    # *nothing*.
    #
    # Modelled as solid stock the 23 mm rod would displace 415 g/m against 123 g/m
    # of weight, so every centimetre submerged would push up with 292 g/m of net
    # lift, and designs were leaning on it: 20 cm of rod under water carried 84 cm^3
    # and the last 59 g of trim.  The rod is a mast, not a float.  It is a stick of
    # unknown section -- the presets alone span a solid PVC bar and a 1 mm carbon
    # tube -- and the one thing all of them share is that nobody should be counting
    # on it for buoyancy.
    #
    # So it is built as the material-free member of :mod:`spar.components`, flooded:
    # zero wall thickness, mass in ``extra_mass``.  ``a_disp = 0`` and the water it
    # encloses (~415 g/m submerged) rides along as entrained mass, which keeps the
    # identity ``a_disp + a_int == a_ext`` intact.  Drag and added mass still see the
    # full 23 mm envelope: an open-ended tube, not an invisible one.
    if d.rod_len > 0:
        lin = d.rod_mass_per_m()
        segs.append(
            Segment(
                name="rod",
                s0=s,
                s1=s + d.rod_len,
                d_outer=d.rod_d,
                d_inner=d.rod_d,
                d_flood=d.rod_d,
                rho=0.0,
                flooded=True,
                extra_mass=lin * d.rod_len,
                cd_n=d.cd_n,
                ca_n=d.ca_n,
                ca_a=d.ca_a,
                wind_area=d.rod_d * d.rod_len,
            )
        )
        s += d.rod_len

    cam = d.camera
    if cam.height > 0:
        rho_equiv = cam.mass / max(cam.volume, 1e-9)
        segs.append(
            Segment(
                name="camera",
                s0=s,
                s1=s + cam.height,
                d_outer=cam.d_equiv,
                rho=rho_equiv,
                cd_n=1.1,
                ca_n=d.ca_n,
                ca_a=d.ca_a,
                wind_area=cam.wind_area,
            )
        )
        s += cam.height

    return segs


class Body:
    """A design turned into segments, mass properties and a strip set."""

    def __init__(self, design: Design):
        self.design = design
        self.rho_water = design.rho_water
        self.segments = build_segments(design)
        if not self.segments:
            raise ValueError("design produced an empty stack")
        self.s_top = self.segments[-1].s1
        self._discretise(design.n_strips)
        self._mass_properties()

    # -- construction -------------------------------------------------------

    def _discretise(self, n_total: int) -> None:
        """Split every segment into strips, ~proportional to its length."""
        total_len = sum(seg.length for seg in self.segments)
        s_mid, ds, a_disp, a_ext, a_int, d_out = [], [], [], [], [], []
        cd_n, ca_n, ca_a, seg_id, lin_mass, wind = [], [], [], [], [], []
        for i, seg in enumerate(self.segments):
            if seg.length <= 0:
                continue
            n = max(2, int(round(n_total * seg.length / total_len)))
            edges = np.linspace(seg.s0, seg.s1, n + 1)
            mids = 0.5 * (edges[:-1] + edges[1:])
            width = np.diff(edges)
            if seg.is_sphere:
                # Effective areas from the *exact* strip volumes, so the sphere's
                # displacement and mass come out right at any strip count; the
                # diameter for drag and added mass is the local one.
                a_eff = seg.strip_volume(edges[:-1], edges[1:]) / width
                a_disp.append(a_eff)
                a_ext.append(a_eff)
                a_int.append(np.zeros(n))
                d_out.append(seg.d_at(mids))
                lin_mass.append(seg.rho * a_eff)
            else:
                a_disp.append(np.full(n, seg.a_disp))
                a_ext.append(np.full(n, seg.a_ext))
                a_int.append(np.full(n, seg.a_int))
                d_out.append(np.full(n, seg.d_outer))
                lin_mass.append(np.full(n, seg.mass / seg.length))
            s_mid.append(mids)
            ds.append(width)
            cd_n.append(np.full(n, seg.cd_n))
            ca_n.append(np.full(n, seg.ca_n))
            ca_a.append(np.full(n, seg.ca_a))
            seg_id.append(np.full(n, i))
            wind.append(np.full(n, seg.wind_area / seg.length))

        self.s = np.concatenate(s_mid)
        self.ds = np.concatenate(ds)
        self.a_disp = np.concatenate(a_disp)
        self.a_ext = np.concatenate(a_ext)
        self.a_int = np.concatenate(a_int)
        self.d_out = np.concatenate(d_out)
        self.cd_n = np.concatenate(cd_n)
        self.ca_n = np.concatenate(ca_n)
        self.ca_a = np.concatenate(ca_a)
        self.seg_id = np.concatenate(seg_id)
        self.lin_mass = np.concatenate(lin_mass)
        self.wind_per_m = np.concatenate(wind)
        self.s_lo = self.s - 0.5 * self.ds
        self.s_hi = self.s + 0.5 * self.ds
        self.n = self.s.size

    def _mass_properties(self) -> None:
        """Structural mass, CG and pitch inertia (entrained water added later)."""
        m = np.array([seg.mass for seg in self.segments])
        s_cg = np.array([seg.s_cg for seg in self.segments])
        self.m_struct = float(m.sum())
        self.s_cg_struct = float((m * s_cg).sum() / self.m_struct) if self.m_struct else 0.0
        # Pitch inertia of the dry structure about the structural CG.
        i = 0.0
        for seg in self.segments:
            i += seg.i_transverse + seg.mass * (seg.s_cg - self.s_cg_struct) ** 2
        self.i_struct = float(i)

    # -- lookups ------------------------------------------------------------

    def segment(self, name: str) -> Segment | None:
        for seg in self.segments:
            if seg.name == name:
                return seg
        return None

    def component_span(self, name: str) -> tuple[float, float] | None:
        """Axis coordinates the whole component covers, bottom to top.

        A mid-pipe foam stack splits the pipe into several segments that all answer
        to ``"pipe"``, and :meth:`segment` returns whichever comes first -- the
        3 cm stub under the discs, say.  Anything positioning the waterline along a
        component wants the component, not its first run, so this spans them all,
        the same way :func:`~spar.hydrostatics._per_component` aggregates freeboard.
        Identical to ``(seg.s0, seg.s1)`` when there is only one run.
        """
        runs = [seg for seg in self.segments if seg.name == name]
        if not runs:
            return None
        return min(s.s0 for s in runs), max(s.s1 for s in runs)

    @property
    def s_camera(self) -> float:
        """Axis coordinate of the camera's optical centre, ``lens_at`` above its bottom."""
        cam = self.segment("camera")
        if cam is None:
            return self.s_top
        return cam.s0 + min(self.design.camera.lens_at, cam.length)

    def segment_at(self, s: float) -> Segment | None:
        for seg in self.segments:
            if seg.s0 - 1e-12 <= s <= seg.s1 + 1e-12:
                return seg
        return None

    # -- kinematics ---------------------------------------------------------

    @staticmethod
    def axis(pitch: float) -> tuple[float, float]:
        """Unit vector along the body axis, (x, z), for a right-handed pitch about +y."""
        return math.sin(pitch), math.cos(pitch)

    def world_points(self, s_arr, x_ref: float, z_ref: float, s_ref: float, pitch: float):
        """World (x, z) of body-axis coordinates ``s_arr`` about a reference point."""
        ax, az = self.axis(pitch)
        off = np.asarray(s_arr) - s_ref
        return x_ref + off * ax, z_ref + off * az

    # -- wetted geometry ----------------------------------------------------

    def strip_stations(self, x_ref: float, s_ref: float, pitch: float):
        """World x of each strip's midpoint -- the stations the surface is sampled at."""
        return x_ref + (self.s - s_ref) * math.sin(pitch)

    def wetted_geometry(self, x_ref: float, z_ref: float, s_ref: float, pitch: float, eta, active=None):
        """Slice the strip set against an arbitrary instantaneous free surface.

        ``eta`` is a float (flat surface), a callable ``eta(x)``, or an array already
        evaluated at :meth:`strip_stations` (over ``active`` only, if given).  When
        ``active`` is supplied, strips outside it are taken to be dry -- the caller is
        asserting they cannot reach the surface.  Returns a dict with, per strip, the
        submerged fraction, the world position of the *submerged part's* centroid
        and its body-axis coordinate.  The partial-strip fraction is what keeps the
        forces smooth as the waterline creeps along a component.
        """
        ax, az = self.axis(pitch)
        x_lo = x_ref + (self.s_lo - s_ref) * ax
        z_lo = z_ref + (self.s_lo - s_ref) * az
        x_hi = x_ref + (self.s_hi - s_ref) * ax
        z_hi = z_ref + (self.s_hi - s_ref) * az
        x_mid = 0.5 * (x_lo + x_hi)

        if callable(eta):
            surf = np.asarray(eta(x_mid), dtype=float)
        elif np.ndim(eta) > 0:
            surf = np.asarray(eta, dtype=float)
            if active is not None and surf.size != self.n:
                full = np.full(self.n, -np.inf)
                full[active] = surf
                surf = full
        else:
            surf = np.full(self.n, float(eta))

        dz = z_hi - z_lo
        flat = np.abs(dz) < 1e-9
        with np.errstate(divide="ignore", invalid="ignore"):
            frac = np.where(flat, 0.0, (surf - np.minimum(z_lo, z_hi)) / np.abs(np.where(flat, 1.0, dz)))
        frac = np.clip(frac, 0.0, 1.0)
        # A strip lying exactly horizontal is either fully wet or fully dry.
        frac = np.where(flat, (surf > 0.5 * (z_lo + z_hi)).astype(float), frac)

        # The submerged part runs from the lower end towards the upper one.
        up = dz >= 0.0
        s_from = np.where(up, self.s_lo, self.s_hi)
        s_to = np.where(up, self.s_hi, self.s_lo)
        s_cen = s_from + 0.5 * frac * (s_to - s_from)
        x_cen = x_ref + (s_cen - s_ref) * ax
        z_cen = z_ref + (s_cen - s_ref) * az

        return {
            "frac": frac,
            "s_cen": s_cen,
            "x_cen": x_cen,
            "z_cen": z_cen,
            "x_mid": x_mid,
            "z_mid": 0.5 * (z_lo + z_hi),
            "eta": surf,
            "dv_disp": frac * self.a_disp * self.ds,
            "dv_ext": frac * self.a_ext * self.ds,
            "dv_int": frac * self.a_int * self.ds,
        }

    # -- inertia including entrained water ---------------------------------

    def inertia(self, dv_int) -> tuple[float, float, float]:
        """Total mass, inertial-CG axis coordinate and pitch inertia about it.

        ``dv_int`` is the per-strip submerged interior volume of flooded members.
        The water filling them moves with the body, so it adds mass and inertia,
        but being in free communication with the lake it is neutrally buoyant and
        adds no weight.
        """
        m_int = self.rho_water * np.asarray(dv_int)
        m_entr = float(m_int.sum())
        if m_entr <= 0.0:
            return self.m_struct, self.s_cg_struct, self.i_struct
        m_tot = self.m_struct + m_entr
        s_cg = (self.m_struct * self.s_cg_struct + float((m_int * self.s).sum())) / m_tot
        shift = s_cg - self.s_cg_struct
        i = self.i_struct + self.m_struct * shift**2
        i += float((m_int * (self.s - s_cg) ** 2).sum())
        return m_tot, s_cg, i

    # -- reporting ----------------------------------------------------------

    def summary(self) -> dict:
        rows = []
        for seg in self.segments:
            rows.append(
                {
                    "name": seg.name,
                    "s0": seg.s0,
                    "s1": seg.s1,
                    "d_outer": seg.d_outer,
                    "d_inner": seg.d_inner,
                    "flooded": seg.flooded,
                    "shape": seg.shape,
                    "mass": seg.mass,
                    "vol_disp": seg.volume_displaced,
                    "vol_int": seg.volume_internal,
                }
            )
        return {
            "segments": rows,
            "m_struct": self.m_struct,
            "s_cg_struct": self.s_cg_struct,
            "i_struct": self.i_struct,
            "s_top": self.s_top,
            "s_camera": self.s_camera,
        }
