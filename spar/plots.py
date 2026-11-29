"""Matplotlib figures, Agg backend only -- there is no tkinter here, so nothing
opens a window; every entry point writes a PNG and returns its path.

Colour roles follow the project's data-viz palette: one hue per series in a fixed
order (never cycled), a single-hue light-to-dark ramp for magnitude heatmaps, and
a recessive grid.  Tilt and tilt rate are different quantities with different
units, so they always get their own panel -- never a second y-axis.
"""

from __future__ import annotations

import math
from pathlib import Path

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import LinearSegmentedColormap

# Categorical slots, fixed order.
C1 = "#2a78d6"  # blue
C2 = "#eb6834"  # orange
C3 = "#1baf7a"  # aqua
C4 = "#eda100"  # yellow
C5 = "#e87ba4"  # magenta
C8 = "#e34948"  # red
INK = "#0b0b0b"
INK2 = "#52514e"
MUTED = "#8a8982"
GRID = "#e6e5e1"
SURFACE = "#fcfcfb"

#: Single-hue sequential ramp (blue 100 -> 700), for magnitude fields.
SEQ = LinearSegmentedColormap.from_list(
    "spar_blue",
    ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"],
)

plt.rcParams.update(
    {
        "figure.facecolor": SURFACE,
        "axes.facecolor": SURFACE,
        "savefig.facecolor": SURFACE,
        "axes.edgecolor": GRID,
        "axes.labelcolor": INK2,
        "axes.titlecolor": INK,
        "axes.titlesize": 11,
        "axes.titleweight": "bold",
        "axes.labelsize": 9.5,
        "axes.grid": True,
        "grid.color": GRID,
        "grid.linewidth": 0.8,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "xtick.labelsize": 8.5,
        "ytick.labelsize": 8.5,
        "legend.frameon": False,
        "legend.fontsize": 9,
        "lines.linewidth": 1.6,
        "font.size": 10,
    }
)


def _tidy(ax):
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_axisbelow(True)
    return ax


def _save(fig, path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=150, bbox_inches="tight")
    plt.close(fig)
    return path


# -- the buoy itself ---------------------------------------------------------


def plot_profile(body, hyd, path, title: str | None = None) -> Path:
    """Scale cross-section with the waterline, CG, CB and component labels."""
    fig, ax = plt.subplots(figsize=(3.6, 7.2))
    z0 = hyd.z0 if hyd.floats else -body.s_top * 0.5
    fills = {"ballast": "#5b5b57", "pipe": "#b9b8b1", "foam": C4, "rod": "#8a8982", "camera": INK}
    for seg in body.segments:
        r = 0.5 * seg.d_outer
        zb, zt = z0 + seg.s0, z0 + seg.s1
        style = dict(facecolor=fills.get(seg.name, MUTED), edgecolor=SURFACE, linewidth=1.2, zorder=3)
        if seg.shape == "sphere":
            # The ballast is a ball; a rectangle of the same extent would read as
            # more metal than there is, and as another length of pipe.
            ax.add_patch(plt.Circle((0.0, 0.5 * (zb + zt)), r, **style))
        else:
            ax.add_patch(plt.Rectangle((-r, zb), 2 * r, zt - zb, **style))
        ax.text(
            r + 0.012, 0.5 * (zb + zt), seg.name, va="center", ha="left",
            fontsize=8.5, color=INK2, zorder=5,
        )

    lim = max(0.12, max(0.5 * s.d_outer for s in body.segments) * 2.6)
    ax.axhspan(-(body.s_top), 0.0, color="#e8f1fc", zorder=0)
    ax.axhline(0.0, color=C1, linewidth=2.0, zorder=4)
    ax.text(-lim * 0.96, -0.028 * body.s_top, "still water", color=C1, fontsize=8.5,
            va="top", zorder=5)

    if hyd.floats:
        ax.plot([0], [z0 + hyd.kg], marker="o", ms=9, color=C8, zorder=6)
        ax.text(0.014, z0 + hyd.kg, " G", color=C8, fontsize=9, va="center", zorder=6)
        ax.plot([0], [z0 + hyd.kb], marker="o", ms=9, color=C3, zorder=6)
        ax.text(0.014, z0 + hyd.kb, " B", color=C3, fontsize=9, va="center", zorder=6)
        ax.plot([0], [z0 + hyd.kb + hyd.bm], marker="_", ms=14, color=C2, zorder=6)

    ax.set_xlim(-lim, lim)
    ax.set_ylim(z0 - 0.06, z0 + body.s_top + 0.08)
    ax.set_xlabel("m")
    ax.set_ylabel("height above still water, m")
    ax.set_title(title or "Buoy profile", loc="left")
    ax.set_aspect("equal", adjustable="box")
    _tidy(ax)
    return _save(fig, path)


# -- motion ------------------------------------------------------------------


def plot_timeseries(res, metrics, path, window: float = 30.0) -> Path:
    """Tilt, tilt rate and camera sway over a window, against the wave surface."""
    m = res.mask
    t = res.t[m]
    t0 = t[0]
    keep = t <= t0 + window
    t = t[keep]
    tilt = res.tilt_deg[m][keep]
    rate = res.tilt_rate_deg[m][keep]
    x_cam, z_cam = res.camera_path()
    # Plot what the metric measures: the oscillation, with the free drift of the
    # unmoored buoy taken out. Plotting the raw track beside a detrended RMS would
    # read as a contradiction.
    from .metrics import detrend

    sway = detrend(x_cam[m][keep], t) * 100.0
    eta = np.array([float(res.env.wave.eta(np.array([0.0]), float(tt))[0]) for tt in t]) * 100.0

    fig, axes = plt.subplots(4, 1, figsize=(9.5, 8.0), sharex=True)
    panels = [
        (axes[0], eta, C1, "wave surface at x = 0", "cm"),
        (axes[1], tilt, C2, f"camera tilt  (RMS {metrics.tilt_rms_deg:.2f}°, peak {metrics.tilt_peak_deg:.2f}°)", "deg"),
        (axes[2], rate, C3, f"tilt rate  (RMS {metrics.tilt_rate_rms_dps:.1f}°/s, peak {metrics.tilt_rate_peak_dps:.1f}°/s)", "deg/s"),
        (axes[3], sway, C5,
         f"camera sway, drift removed  (RMS {metrics.sway_rms_cm:.1f} cm, peak {metrics.sway_peak_cm:.1f} cm"
         + (f"; drifting {metrics.drift_speed_cm_s:.1f} cm/s downwave)" if math.isfinite(metrics.drift_speed_cm_s) else ")"),
         "cm"),
    ]
    for ax, y, col, title, unit in panels:
        ax.plot(t, y, color=col, linewidth=1.6)
        ax.axhline(0.0, color=GRID, linewidth=1.0)
        ax.set_ylabel(unit)
        ax.set_title(title, loc="left", fontsize=10)
        _tidy(ax)
    axes[-1].set_xlabel("time, s")
    fig.suptitle(f"Camera motion: {res.env.wave.label}", x=0.005, ha="left", fontsize=12, weight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.97))
    return _save(fig, path)


def plot_psd(res, metrics, path) -> Path:
    """Where the motion lives in frequency, with the wave peak and both natural
    periods marked -- the plot that says *why* a design misbehaves."""
    sp = metrics.spectra
    if not sp:
        raise ValueError("metrics carry no spectra; call camera_metrics(..., spectra=True)")
    hyd = res.hyd
    wave = res.env.wave
    f_wave = 1.0 / wave.tp if wave.tp else float("nan")
    marks = [
        (f_wave, C1, f"wave peak {wave.tp:.2f} s"),
        (1.0 / hyd.t_heave if math.isfinite(hyd.t_heave) else None, C3, f"T_heave {hyd.t_heave:.2f} s"),
        (1.0 / hyd.t_pitch if math.isfinite(hyd.t_pitch) else None, C8, f"T_pitch {hyd.t_pitch:.2f} s"),
    ]

    fig, axes = plt.subplots(3, 1, figsize=(9.0, 7.4), sharex=True)
    series = [
        (axes[0], sp["tilt"], C2, "tilt", "deg²/Hz"),
        (axes[1], sp["tilt_rate"], C3, "tilt rate", "(deg/s)²/Hz"),
        (axes[2], sp["sway"], C5, "camera sway", "m²/Hz"),
    ]
    for ax, spec, col, name, unit in series:
        top = float(np.max(spec.psd)) if spec.psd.size else 1.0
        floor = max(top * 1e-7, 1e-30)  # six decades is all that carries information
        ax.semilogy(spec.f, np.maximum(spec.psd, floor), color=col, linewidth=1.6)
        ax.set_ylim(floor, top * 4.0)
        for fmark, mcol, label in marks:
            if fmark and math.isfinite(fmark):
                ax.axvline(fmark, color=mcol, linewidth=1.2, linestyle=(0, (4, 3)), alpha=0.75)
        ax.set_ylabel(unit)
        ax.set_title(f"{name}: dominant {spec.f_peak:.2f} Hz ({spec.t_peak:.2f} s)", loc="left", fontsize=10)
        _tidy(ax)
    axes[-1].set_xlabel("frequency, Hz")
    axes[-1].set_xlim(0, min(3.0, float(sp["tilt"].f.max())))
    handles = [plt.Line2D([], [], color=c, linestyle=(0, (4, 3)), linewidth=1.4, label=l) for f, c, l in marks if f]
    axes[0].legend(handles=handles, loc="upper right", ncol=1)
    fig.suptitle("Frequency content of the camera motion", x=0.005, ha="left", fontsize=12, weight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.97))
    return _save(fig, path)


def plot_rao(rao, hyd=None, tp: float | None = None, path="out/rao.png") -> Path:
    """Tilt and sway per metre of wave amplitude -- which periods a design is allergic to."""
    fig, axes = plt.subplots(2, 1, figsize=(9.0, 6.6), sharex=True)
    ax = axes[0]
    ax.plot(rao.periods, rao.tilt_per_amp, color=C2, linewidth=2.0, label="camera tilt")
    ax.plot(rao.periods, rao.wave_slope, color=MUTED, linewidth=1.4, linestyle=(0, (5, 3)),
            label="wave slope (following the surface)")
    ax.set_ylabel("deg per m of amplitude")
    ax.set_title("Tilt RAO", loc="left")
    # The slope reference diverges as 1/T^2 at short periods; let it run off the
    # top rather than flattening the curve the plot is actually about.
    top = float(np.nanmax(rao.tilt_per_amp)) if np.isfinite(rao.tilt_per_amp).any() else 1.0
    ax.set_ylim(0, max(top * 1.45, 1e-3))
    if float(np.nanmax(rao.wave_slope)) > ax.get_ylim()[1]:
        ax.annotate(
            "wave slope leaves the panel \u2014 short waves are steep",
            xy=(rao.periods[0], ax.get_ylim()[1]), xytext=(4, -4),
            textcoords="offset points", va="top", ha="left", fontsize=8.5, color=MUTED,
        )
    ax.legend(loc="upper right")
    _tidy(ax)

    ax = axes[1]
    ax.plot(rao.periods, rao.sway_per_amp, color=C5, linewidth=2.0, label="camera sway")
    ax.plot(rao.periods, rao.heave_per_amp, color=C1, linewidth=1.6, label="camera heave")
    ax.axhline(1.0, color=MUTED, linewidth=1.2, linestyle=(0, (5, 3)))
    ax.text(rao.periods[-1], 1.0, " follows the water", va="center", fontsize=8.5, color=MUTED)
    ax.set_ylabel("m per m of amplitude")
    ax.set_xlabel("wave period, s")
    ax.set_title("Sway and heave RAO", loc="left")
    ax.legend(loc="upper left")
    _tidy(ax)

    for ax in axes:
        if tp:
            ax.axvspan(0.7 * tp, 1.4 * tp, color=C1, alpha=0.08, zorder=0)
        if hyd is not None:
            for T, col, lab in (
                (hyd.t_heave, C3, "T_heave"),
                (hyd.t_pitch, C8, "T_pitch"),
            ):
                if math.isfinite(T) and rao.periods[0] <= T <= rao.periods[-1]:
                    ax.axvline(T, color=col, linewidth=1.2, linestyle=(0, (4, 3)), alpha=0.8)
                    lo, hi = ax.get_ylim()
                    ax.text(T, lo + 0.03 * (hi - lo), f" {lab}", color=col, fontsize=8, va="bottom")
    if tp:
        lo, hi = axes[1].get_ylim()
        axes[1].text(
            0.7 * tp, hi - 0.03 * (hi - lo), f" wave band, Tp = {tp:.2f} s",
            color=C1, fontsize=8.5, va="top", ha="left",
        )
    fig.suptitle(f"Response amplitude operators: regular waves, H = {rao.height * 100:.0f} cm",
                 x=0.005, ha="left", fontsize=12, weight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.96))
    return _save(fig, path)


def plot_decay(results: dict, path) -> Path:
    """Free-decay traces, one panel per mode, annotated with the measured period."""
    n = len(results)
    fig, axes = plt.subplots(n, 1, figsize=(9.0, 2.6 * n), squeeze=False)
    colors = [C1, C2, C3]
    for ax, (name, (t, sig, T, zeta, T_analytic)), col in zip(axes[:, 0], results.items(), colors):
        ax.plot(t, sig, color=col, linewidth=1.5)
        ax.axhline(0.0, color=GRID, linewidth=1.0)
        ax.set_title(
            f"{name} decay: measured {T:.3f} s, analytic {T_analytic:.3f} s "
            f"({100 * (T / T_analytic - 1):+.1f}%), ζ = {zeta:.3f}",
            loc="left", fontsize=10,
        )
        ax.set_ylabel("cm" if name == "heave" else "deg")
        _tidy(ax)
    axes[-1, 0].set_xlabel("time, s")
    fig.suptitle("Free decay in still water", x=0.005, ha="left", fontsize=12, weight="bold")
    fig.tight_layout(rect=(0, 0, 1, 0.96))
    return _save(fig, path)


def plot_sweep(sweep, key: str, path, label: str | None = None, best=None) -> Path:
    """Heatmap of one metric over a two-variable grid, infeasible region hatched."""
    if len(sweep.var_names) != 2:
        raise ValueError("heatmaps need exactly two swept variables")
    field = sweep.field(key)
    feas = sweep.feasible_mask()
    xs, ys = sweep.axes[1], sweep.axes[0]

    fig, ax = plt.subplots(figsize=(8.2, 6.2))
    masked = np.ma.masked_invalid(field)
    im = ax.pcolormesh(xs, ys, masked, cmap=SEQ, shading="nearest")
    # Infeasible cells: hatched, so "no design here" never reads as "low value here".
    infeasible = np.ma.masked_where(feas, np.ones_like(field))
    ax.pcolormesh(
        xs, ys, infeasible, cmap=matplotlib.colors.ListedColormap(["#f0efec"]),
        shading="nearest", zorder=2,
    )
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            if not feas[i, j]:
                ax.plot([x], [y], marker="x", ms=5, color=MUTED, zorder=3, markeredgewidth=1.2)

    if best is not None:
        ax.plot([best[1]], [best[0]], marker="o", ms=13, mfc="none", mec=C2, mew=2.4, zorder=5)
        ax.annotate("best", (best[1], best[0]), textcoords="offset points", xytext=(12, 10),
                    color=C2, fontsize=9.5, weight="bold", zorder=5)

    cb = fig.colorbar(im, ax=ax, pad=0.02)
    cb.set_label(label or key, color=INK2)
    cb.outline.set_visible(False)
    ax.set_xlabel(sweep.var_names[1])
    ax.set_ylabel(sweep.var_names[0])
    ax.set_title(
        f"{label or key} over {sweep.var_names[0]} × {sweep.var_names[1]}\n"
        "hatched × = no feasible design (see the report for which constraint bites)",
        loc="left", fontsize=11,
    )
    ax.grid(False)
    _tidy(ax)
    fig.tight_layout()
    return _save(fig, path)
