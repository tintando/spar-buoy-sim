"""Still-water equilibrium, stability and natural periods.

For a slender spar ``BM = I_wp/V`` is tiny -- a 50 mm pipe piercing the surface has
``I_wp`` of order 3e-7 m^4 -- so stability is essentially "is B above G?".  The
report says so in words rather than leaving the reader to infer it from a number.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .body import Body
from .components import G, RHO_AIR


@dataclass
class Hydrostatics:
    """Everything the still-water solve knows about a design."""

    floats: bool
    z0: float = 0.0  # world z of the keel (s = 0) at equilibrium
    draft: float = 0.0  # m of body below the waterline
    volume: float = 0.0  # m^3 displaced
    mass: float = 0.0  # kg, total inertial mass (structure + entrained)
    mass_struct: float = 0.0  # kg, structure only (what gravity acts on)
    mass_entrained: float = 0.0  # kg of water inside flooded members
    kb: float = 0.0  # m, centre of buoyancy above the keel
    kg: float = 0.0  # m, structural CG above the keel
    kg_inertial: float = 0.0  # m, CG including entrained water
    bm: float = 0.0  # m, metacentric radius I_wp/V
    gm: float = 0.0  # m, KB + BM - KG
    a_wp: float = 0.0  # m^2 waterplane area
    i_wp: float = 0.0  # m^4
    i_pitch: float = 0.0  # kg m^2 about the inertial CG
    a33: float = 0.0  # kg, heave added mass
    a55: float = 0.0  # kg m^2, pitch added inertia
    t_heave: float = float("nan")
    t_pitch: float = float("nan")
    waterline_component: str = "-"
    freeboard: dict[str, float] = field(default_factory=dict)
    submergence: dict[str, float] = field(default_factory=dict)
    camera_height: float = 0.0  # m of the camera's optical centre above still water
    wind_heel_deg: float = 0.0
    note: str = ""

    @property
    def stable(self) -> bool:
        return self.floats and self.gm > 0.0


def displaced_volume(body: Body, z0: float, eta: float = 0.0) -> tuple[float, float, np.ndarray]:
    """Displaced volume, its centroid in body coordinates, and the per-strip volumes."""
    z = z0 + body.s
    z_lo = z0 + body.s_lo
    z_hi = z0 + body.s_hi
    frac = np.clip((eta - z_lo) / np.maximum(z_hi - z_lo, 1e-12), 0.0, 1.0)
    dv = frac * body.a_disp * body.ds
    v = float(dv.sum())
    if v <= 0:
        return 0.0, 0.0, dv
    s_cen = body.s_lo + 0.5 * frac * body.ds
    return v, float((dv * s_cen).sum() / v), dv


def internal_volume(body: Body, z0: float, eta: float = 0.0) -> np.ndarray:
    z_lo = z0 + body.s_lo
    z_hi = z0 + body.s_hi
    frac = np.clip((eta - z_lo) / np.maximum(z_hi - z_lo, 1e-12), 0.0, 1.0)
    return frac * body.a_int * body.ds


def solve_equilibrium(body: Body, tol: float = 1e-9, iters: int = 200) -> Hydrostatics:
    """Bisect on keel elevation until buoyancy balances the structural weight.

    Entrained water is left out of the balance on purpose: inside a flooded member
    it is in free communication with the lake, so its weight is exactly cancelled by
    its own buoyancy.  It reappears in the inertia, which is where it matters.
    """
    rho = body.rho_water
    weight = body.m_struct * G

    def net(z0: float) -> float:
        v, _, _ = displaced_volume(body, z0)
        return rho * v * G - weight

    lo, hi = -(body.s_top + 1.0), 1.0
    if net(lo) < 0:
        return Hydrostatics(floats=False, mass_struct=body.m_struct, note="sinks: fully submerged buoyancy is below its weight")
    if net(hi) > 0:
        return Hydrostatics(floats=False, mass_struct=body.m_struct, note="no waterline found above the stack")

    # net() decreases with keel elevation: deep -> lots of buoyancy, high -> none.
    for _ in range(iters):
        mid = 0.5 * (lo + hi)
        if net(mid) > 0:
            lo = mid
        else:
            hi = mid
        if hi - lo < tol:
            break
    z0 = 0.5 * (lo + hi)
    return _assemble(body, z0)


def _per_component(body: Body, z0: float) -> tuple[dict[str, float], dict[str, float]]:
    """Freeboard and submerged fraction per component *name*, not per segment.

    A mid-pipe foam stack splits the pipe into two runs, so two segments share the
    name ``"pipe"`` and a plain ``dict[name] = ...`` would silently keep whichever
    came last.  Aggregating instead: freeboard is the highest top any run of that
    name reaches, and submergence is the length-weighted mean over its runs, which
    is what "how much of the pipe is under water" means when the pipe is in pieces.

    One segment per name -- every design the shorthand can express -- takes the
    single-run path and returns exactly the numbers it always did.
    """
    freeboard: dict[str, float] = {}
    runs: dict[str, list[tuple[float, float]]] = {}
    for seg in body.segments:
        top = z0 + seg.s1  # top of the component above still water
        if seg.name not in freeboard or top > freeboard[seg.name]:
            freeboard[seg.name] = top
        sub = float(np.clip((-z0 - seg.s0) / max(seg.length, 1e-12), 0.0, 1.0))
        runs.setdefault(seg.name, []).append((sub, seg.length))

    submergence: dict[str, float] = {}
    for name, rows in runs.items():
        if len(rows) == 1:
            submergence[name] = rows[0][0]
            continue
        total = sum(length for _, length in rows)
        submergence[name] = (
            sum(sub * length for sub, length in rows) / total if total > 0 else max(s for s, _ in rows)
        )
    return freeboard, submergence


def _assemble(body: Body, z0: float) -> Hydrostatics:
    rho = body.rho_water
    v, s_b, _ = displaced_volume(body, z0)
    dv_int = internal_volume(body, z0)
    m_tot, s_cg_i, i_pitch = body.inertia(dv_int)
    m_entr = m_tot - body.m_struct

    s_wl = -z0  # body-axis coordinate of the waterline
    seg = body.segment_at(s_wl)
    # Asked at the waterline, not of the segment as a whole: on the ballast ball
    # both shrink to nothing at the poles and peak at the equator.
    a_wp = seg.a_wp_at(s_wl) if seg else 0.0
    i_wp = seg.i_wp_at(s_wl) if seg else 0.0
    name = seg.name if seg else ("above the stack" if s_wl > body.s_top else "below the keel")

    kb = s_b
    kg = body.s_cg_struct
    bm = i_wp / v if v > 0 else 0.0
    gm = kb + bm - kg

    a33 = body.segments[0].heave_added_mass(rho)

    z_lo = z0 + body.s_lo
    z_hi = z0 + body.s_hi
    frac = np.clip((0.0 - z_lo) / np.maximum(z_hi - z_lo, 1e-12), 0.0, 1.0)
    dv_ext = frac * body.a_ext * body.ds
    lever = body.s_lo + 0.5 * frac * body.ds - s_cg_i
    a55 = float((rho * body.ca_n * dv_ext * lever**2).sum())

    t_heave = float("nan")
    if a_wp > 0:
        t_heave = 2.0 * math.pi * math.sqrt((m_tot + a33) / (rho * G * a_wp))
    t_pitch = float("nan")
    if gm > 0 and v > 0:
        t_pitch = 2.0 * math.pi * math.sqrt((i_pitch + a55) / (rho * G * v * gm))

    freeboard, submergence = _per_component(body, z0)

    return Hydrostatics(
        floats=True,
        z0=z0,
        draft=-z0,
        volume=v,
        mass=m_tot,
        mass_struct=body.m_struct,
        mass_entrained=m_entr,
        kb=kb,
        kg=kg,
        kg_inertial=s_cg_i,
        bm=bm,
        gm=gm,
        a_wp=a_wp,
        i_wp=i_wp,
        i_pitch=i_pitch,
        a33=a33,
        a55=a55,
        t_heave=t_heave,
        t_pitch=t_pitch,
        waterline_component=name,
        freeboard=freeboard,
        submergence=submergence,
        camera_height=z0 + body.s_camera,
    )


def wind_heel(body: Body, hyd: Hydrostatics, wind_speed: float, cd: float = 1.2) -> float:
    """Static heel angle, degrees, under a steady beam wind."""
    if not hyd.stable or wind_speed <= 0:
        return 0.0
    rho = body.rho_water
    force = 0.0
    moment = 0.0
    for seg in body.segments:
        if seg.wind_area <= 0:
            continue
        s_dry0 = max(seg.s0, -hyd.z0)
        if s_dry0 >= seg.s1:
            continue
        frac_dry = (seg.s1 - s_dry0) / seg.length
        area = seg.wind_area * frac_dry
        f = 0.5 * RHO_AIR * cd * area * wind_speed**2
        lever = 0.5 * (s_dry0 + seg.s1) - hyd.kg_inertial
        force += f
        moment += f * lever
    restoring = rho * G * hyd.volume * hyd.gm
    if restoring <= 0:
        return float("nan")
    return math.degrees(math.asin(min(1.0, moment / restoring)))


def report_text(body: Body, hyd: Hydrostatics, tp: float | None = None) -> str:
    """The human-readable still-water block used by ``spar report``."""
    out = []
    a = out.append
    if not hyd.floats:
        a(f"  DOES NOT FLOAT: {hyd.note}")
        return "\n".join(out)
    a(f"  mass (structure)      {hyd.mass_struct * 1e3:8.0f} g")
    if hyd.mass_entrained > 1e-6:
        a(f"  entrained water       {hyd.mass_entrained * 1e3:8.0f} g  (inertia only, neutrally buoyant)")
    a(f"  displaced volume      {hyd.volume * 1e6:8.0f} cm^3")
    a(f"  draft                 {hyd.draft * 1e2:8.1f} cm   waterline on the {hyd.waterline_component}")
    a(f"  A_wp                  {hyd.a_wp * 1e4:8.1f} cm^2")
    a(f"  KB {hyd.kb * 1e2:6.1f} cm   KG {hyd.kg * 1e2:6.1f} cm   BM {hyd.bm * 1e3:7.2f} mm   GM {hyd.gm * 1e2:6.1f} cm")
    if hyd.bm < 0.01:
        a(f"  BM is {hyd.bm * 1e3:.2f} mm, i.e. negligible: this is a spar, so stability is")
        a(f"  essentially KB > KG -- the centre of buoyancy "
          f"{'is' if hyd.kb > hyd.kg else 'is NOT'} above the centre of gravity.")
    a(f"  camera optical centre {hyd.camera_height * 1e2:8.1f} cm above still water")
    a("")
    a(f"  T_heave  {hyd.t_heave:5.2f} s     T_pitch  {hyd.t_pitch:5.2f} s")
    if tp:
        band = (0.7 * tp, 1.4 * tp)
        for label, t in (("heave", hyd.t_heave), ("pitch", hyd.t_pitch)):
            if not math.isfinite(t):
                a(f"    {label}: no finite period (no restoring)")
            elif band[0] <= t <= band[1]:
                a(f"    {label}: {t:.2f} s sits INSIDE the wave band {band[0]:.2f}-{band[1]:.2f} s -- resonant")
            elif t >= 2.0 * tp:
                a(f"    {label}: {t:.2f} s is clear of Tp = {tp:.2f} s (ratio {t / tp:.2f})")
            else:
                a(f"    {label}: {t:.2f} s is close to Tp = {tp:.2f} s (ratio {t / tp:.2f}) -- marginal")
    return "\n".join(out)


def trim_ballast(
    design,
    component: str = "pipe",
    fraction: float = 0.5,
    bounds: tuple[float, float] = (0.02, 12.0),
    tol: float = 1e-6,
) -> float | None:
    """Ballast mass that puts the waterline at ``fraction`` along ``component``.

    The default is the pipe, and it has to be: the rod displaces nothing, so no
    ballast in the world puts a *floating* waterline on it.  Asked for the rod,
    the bisection sees the draft error jump straight from "floating on the foam"
    to "drowned" with no root in between, converges on that cliff, and hands back
    a design balanced on it.  The pipe is the member that can actually carry the
    surface.

    Trimming rather than sampling is the point either way.  A flooded 25 mm pipe
    pierces the surface on 1.1 cm^2 of wall annulus: one centimetre of freeboard
    is 1.1 grams, four times finer than the rod this replaces.  Sampling ballast
    independently of the other dimensions therefore almost never lands a design
    with the waterline on the pipe at all -- the feasible set is a knife edge.  In
    practice you do not pick the ballast, you *trim* it, so the search does the
    same and treats ballast as a dependent variable.

    Returns ``None`` if no ballast in ``bounds`` achieves it.
    """
    from .body import Body

    def draft_error(m: float) -> float:
        body = Body(design.with_(m_ballast=m))
        hyd = solve_equilibrium(body)
        if not hyd.floats:
            return float("inf") if hyd.note.startswith("sinks") else float("-inf")
        # The whole component, not its first run: foam mid-pipe splits the pipe into
        # several segments that all answer to "pipe", and aiming at the 3 cm stub
        # below the discs is a target no ballast can reach.
        span = body.component_span(component)
        if span is None:
            return float("nan")
        s0, s1 = span
        target = s0 + fraction * (s1 - s0)
        return hyd.draft - target

    lo, hi = bounds
    e_lo, e_hi = draft_error(lo), draft_error(hi)
    if not (math.isfinite(e_lo) or math.isfinite(e_hi)):
        return None
    # More ballast always means more draft, so the error increases monotonically.
    if e_lo > 0 or e_hi < 0:
        return None
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if draft_error(mid) < 0:
            lo = mid
        else:
            hi = mid
        if hi - lo < tol:
            break
    return 0.5 * (lo + hi)
