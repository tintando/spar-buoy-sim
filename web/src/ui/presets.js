/**
 * Named designs, held beside the live one.
 *
 * A preset is plain data -- a name, a design and how it should be drawn -- so it
 * clones, serialises and survives a reload for free. It deliberately carries the
 * design alone and no sea state: a ghost is simulated in the *live* wave, which
 * is what makes the overlay an A/B of hulls rather than of two different days.
 *
 * Storage is best-effort. A blocked or full `localStorage` degrades to a
 * session-only list rather than taking the page down with it, which is why every
 * access here is wrapped.
 */

import { t } from "../i18n.js";
import { button, el, markSample } from "./controls.js";
import { ghostDash } from "./theme.js";

/** How many identity colours there are to hand out to saved designs. */
export const IDENTITIES = 4;
const validIdentity = (v) => Number.isInteger(v) && v >= 0 && v < IDENTITIES;

/**
 * Where the list lives.
 *
 * Bumped whenever the shipped designs change, so that the seeding pass runs once
 * more for everyone who already had a list.
 *
 * v4 is the lake one, and it is a clean break. Every design the older lists were
 * seeded with -- the `camera-1m5` family, `foam-on-top`, `page-default` -- was built
 * for hardware that is not the buoy being made, so nothing is carried over: the old
 * keys are deleted on load and the list starts again from `lake-1m` alone.
 * `LEGACY_KEYS` stays, empty, as the place the next carry-over would go.
 */
const KEY = "spar-buoy.presets.v4";
const LEGACY_KEYS = [];
const DEAD_KEYS = ["spar-buoy.presets.v3", "spar-buoy.presets.v2", "spar-buoy.presets.v1"];

/**
 * How many presets may be simulated at once.
 *
 * A ghost is a full runner at the live strip count -- about 1.04 ms of
 * integration per 60 fps frame on this machine -- so four of them put the
 * advance at ~5.2 ms of a 16.7 ms frame and leave the rest for drawing.
 */
export const MAX_GHOSTS = 4;

/**
 * The free colour a preset row used to store. A saved design is now coloured by
 * `identity`, an index into the page's four identity colours, so it keeps the
 * same colour in the scene, the charts, the compare table and its own row, in
 * both themes. The old fields stay in the data, so a list exported from here
 * still round-trips through any copy of the page that reads them.
 */
const STORED_COLOUR = "#7f8d9c";

// -- colour -------------------------------------------------------------------

/** `#rgb`, `#rrggbb` or junk, as the `#rrggbb` an `<input type="color">` needs. */
export function normalizeHex(v, fallback = "#7f8d9c") {
  const s = String(v || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  return fallback;
}

export function hexToRgba(hex, alpha) {
  const h = normalizeHex(hex);
  const r = parseInt(h.slice(1, 3), 16);
  const g = parseInt(h.slice(3, 5), 16);
  const b = parseInt(h.slice(5, 7), 16);
  const a = Math.min(1, Math.max(0, Number(alpha) ?? 0.18));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

// -- the store ----------------------------------------------------------------

/** Designs are plain JSON, so a round trip is both a clone and a validity check. */
const cloneDesign = (d) => JSON.parse(JSON.stringify(d));

const newId = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/**
 * One preset, named `design n` at `index` when the user gave it no name, and
 * coloured with `identity` (by default the next colour in the order).
 */
export function newPreset(name, design, index = 0, identity = index % IDENTITIES) {
  const outline = STORED_COLOUR;
  return {
    id: newId(),
    identity: validIdentity(identity) ? identity : index % IDENTITIES,
    name: String(name || "").trim() || t("presets.defaultName", index + 1),
    design: cloneDesign(design),
    outline,
    fill: outline,
    alpha: 0.18,
    on: false,
  };
}

/** Anything that came from storage or a file, forced into the shape above. */
function coerce(raw, index) {
  if (!raw || typeof raw !== "object" || !raw.design) return null;
  const outline = normalizeHex(raw.outline, "#2a78d6");
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : newId(),
    identity: validIdentity(raw.identity) ? raw.identity : index % IDENTITIES,
    name: String(raw.name || t("presets.defaultName", index + 1)).slice(0, 40),
    design: cloneDesign(raw.design),
    outline,
    fill: normalizeHex(raw.fill, outline),
    alpha: Number.isFinite(Number(raw.alpha)) ? Math.min(0.6, Math.max(0, Number(raw.alpha))) : 0.18,
    on: !!raw.on,
  };
}

export function loadPresets() {
  try {
    for (const dead of DEAD_KEYS) localStorage.removeItem(dead);
    // Newest key first, then back down whatever chain `LEGACY_KEYS` holds.
    let stored = localStorage.getItem(KEY);
    for (const legacy of LEGACY_KEYS) {
      if (stored !== null) break;
      stored = localStorage.getItem(legacy);
    }
    if (stored === null) stored = "[]";
    const raw = JSON.parse(stored);
    if (!Array.isArray(raw)) return [];
    return raw.map(coerce).filter(Boolean);
  } catch {
    return [];   // blocked, full or corrupt: start empty rather than fail to boot
  }
}

/**
 * Whether this browser holds a list under the *current* key -- an empty one counts.
 *
 * A visitor on an older key answers false, which is what re-runs the seeding pass
 * for them.
 */
export function hasStoredPresets() {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;   // no storage: every visit is a first visit
  }
}

export function savePresets(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;   // session-only from here on; the list in memory is still live
  }
}

export const exportJson = (list) =>
  JSON.stringify({ kind: "spar-buoy.presets", version: 1, presets: list }, null, 2);

/** Throws on anything that is not a preset file, so the caller can say so. */
export function importJson(text) {
  const doc = JSON.parse(text);
  const raw = Array.isArray(doc) ? doc : doc && Array.isArray(doc.presets) ? doc.presets : null;
  if (!raw) throw new Error(t("presets.noList"));
  const out = raw.map(coerce).filter(Boolean);
  if (!out.length) throw new Error(t("presets.noUsable"));
  return out;
}

// -- geometry -----------------------------------------------------------------

/** Points on the sphere's arc. Enough to read as a ball, few enough to be free. */
const ARC_POINTS = 12;

/**
 * The stack's outline as `[s, r]` samples up one side, in axis coordinates.
 *
 * Cylinders contribute their two ends; the spherical ballast is walked along its
 * arc, so a ghost's ball reads as a ball rather than as a box. The caller mirrors
 * the list for the other side and closes the path.
 */
export function silhouette(body) {
  const out = [];
  for (const seg of body.segments) {
    if (seg.length <= 0) continue;
    if (seg.isSphere) {
      for (let i = 0; i < ARC_POINTS; i++) {
        const s = seg.s0 + (i * seg.length) / (ARC_POINTS - 1);
        out.push([s, 0.5 * seg.dAt(s)]);
      }
    } else {
      out.push([seg.s0, 0.5 * seg.dOuter], [seg.s1, 0.5 * seg.dOuter]);
    }
  }
  return out;
}

// -- the panel rows -----------------------------------------------------------

/**
 * One preset's row: `[tick] [swatch] [name] [Load] [× delete]`.
 *
 * The swatch is the design's identity colour, as its silhouette is drawn in the
 * scene; `setMark` is how the panel keeps it current when a colour is reassigned.
 *
 * @param {object} p - the preset
 * @param {object} h - { onToggle, onRename, onLoad, onDelete }
 */
export function presetRow(p, h) {
  const row = el("div", "preset");
  row.dataset.id = p.id;

  const tick = el("input", "check preset-on");
  tick.type = "checkbox";
  tick.id = `pre-on-${p.id}`;
  tick.checked = !!p.on;
  tick.title = t("presets.rowTick");
  tick.setAttribute("aria-label", t("presets.rowTick"));
  tick.addEventListener("change", () => h.onToggle(p, tick.checked));

  const mark = el("span", "preset-mark");
  mark.setAttribute("aria-hidden", "true");
  const setMark = (identity) => {
    mark.textContent = "";
    if (identity !== null && identity !== undefined) mark.append(markSample("box", identity, ghostDash(identity)));
  };
  setMark(p.identity);

  const name = el("input", "preset-name");
  name.type = "text";
  name.id = `pre-name-${p.id}`;
  name.value = p.name;
  name.maxLength = 40;
  name.setAttribute("aria-label", t("presets.rowName"));
  name.addEventListener("change", () => h.onRename(p, name.value));

  const load = button({
    id: `pre-load-${p.id}`, label: t("presets.rowLoad"), variant: "small",
    onClick: () => h.onLoad(p),
  });
  load.title = t("presets.rowLoadTitle");
  const del = button({
    id: `pre-del-${p.id}`, label: t("presets.rowDeleteShort"), variant: "small",
    onClick: () => h.onDelete(p),
  });
  del.classList.add("btn-danger");
  del.title = t("presets.rowDelete");
  del.setAttribute("aria-label", t("presets.rowDeleteAria", p.name));

  row.append(tick, mark, name, load, del);
  return { row, tick, setMark };
}
