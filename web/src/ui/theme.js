/**
 * Canvas drawing has to read its colours from the same tokens the CSS uses,
 * or the charts print one theme's ink on the other theme's paper.
 *
 * The tokens are the design language's: navy ink for structure, rose for
 * change, green for running, grey for excluded, and four identity colours that
 * name things. A drawing asks for a role, never for a hue, so the dark sheet is
 * redrawn rather than inverted.
 */

let cache = null;
let cacheKey = "";

const TOKENS = [
  "paper", "sheet", "text", "text-muted", "ink", "line", "line-faint",
  "navy-tint", "navy-tint-2",
  "rose", "rose-text", "rose-edge", "rose-tint",
  "live", "live-edge", "live-tint",
  "off", "off-tint",
  "ok", "ok-tint", "warn", "warn-tint", "bad", "bad-tint",
  "ochre", "ochre-tint", "teal", "teal-tint", "violet", "violet-tint", "cobalt", "cobalt-tint",
];

export function theme() {
  const root = document.documentElement;
  const key = `${root.dataset.theme || ""}|${matchMedia("(prefers-color-scheme: dark)").matches}`;
  if (cache && cacheKey === key) return cache;
  const cs = getComputedStyle(root);
  const out = {};
  for (const tok of TOKENS) out[tok.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = cs.getPropertyValue(`--${tok}`).trim();
  cache = out;
  cacheKey = key;
  return out;
}

export function invalidateTheme() { cache = null; }

/** Size a canvas to its CSS box at device pixel ratio. Returns the 2D context. */
export function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

/**
 * The type scale, as canvas fonts. Nothing on a canvas is smaller than 14 px: the
 * page is read from a chair, on a large monitor.
 */
export const UI_FONT = '17px "IBM Plex Sans", system-ui, sans-serif';
export const LABEL_FONT = '15px "IBM Plex Sans", system-ui, sans-serif';
export const NOTE_FONT = 'italic 15px "IBM Plex Sans", system-ui, sans-serif';
export const NUM_FONT = '500 15px "IBM Plex Mono", ui-monospace, monospace';
export const NUM_FONT_SM = '14px "IBM Plex Mono", ui-monospace, monospace';

/**
 * The four identity colours, in the order they are handed out. A saved design
 * keeps one of these everywhere on the page: its silhouette in the scene, its
 * line on every chart, its swatch in the preset row and the compare table.
 */
export const IDENTITY = ["ochre", "teal", "violet", "cobalt"];
export const identityStroke = (th, i) => th[IDENTITY[((i % 4) + 4) % 4]];
export const identityTint = (th, i) => th[`${IDENTITY[((i % 4) + 4) % 4]}Tint`];

/**
 * Dash patterns for saved designs, the secondary cue after colour: in the scene a
 * ghost's outline is dashed in its own rhythm so it never reads as the live body.
 */
export const GHOST_DASHES = [[6, 4], [2, 3], [10, 4], [6, 3, 2, 3]];
export const ghostDash = (i) => GHOST_DASHES[((i % GHOST_DASHES.length) + GHOST_DASHES.length) % GHOST_DASHES.length];
