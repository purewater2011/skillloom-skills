// Design tokens (spec/tokens.default.json) + brand overrides + colour maths (OKLCH).
import { join } from "node:path";
import { readJSON, SPEC } from "./util.mjs";

const raw = readJSON(join(SPEC, "tokens.default.json"));
/** Token value by dotted path; unwraps {value, basis} records. */
export function tv(path) {
  let v = raw;
  for (const k of path.split(".")) v = v?.[k];
  return v && typeof v === "object" && "value" in v ? v.value : v;
}

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgbToHex = (rgb) => "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}
export function oklchToHex([L, C, H]) {
  const A = C * Math.cos(H), B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return rgbToHex([r, g, b].map(toGamma));
}

/** Accent for dark backgrounds: raise OKLCH lightness to >= 0.70, keep hue/chroma. */
export function accentOnDark(hex) {
  const [L, C, H] = hexToOklch(hex);
  return L >= 0.7 ? hex.toUpperCase() : oklchToHex([0.7, C, H]);
}

export function relLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => { const [x, y] = [relLuminance(a), relLuminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
}

/** Accent for light canvases: lower OKLCH lightness until large text reaches 3:1 (QA rule). */
export function accentOnLight(hex, canvas, min = 3.0) {
  if (contrast(hex, canvas) >= min) return hex.toUpperCase();
  const [L, C, H] = hexToOklch(hex);
  for (let l = L; l > 0.2; l -= 0.005) {
    const c = oklchToHex([l, C, H]);
    if (contrast(c, canvas) >= min + 0.05) return c;
  }
  return hex.toUpperCase();
}

/**
 * An accent colour that reads on `bg`: the same hue and chroma, its OKLCH lightness moved as little as needed — darker
 * on a light background, lighter on a dark one — until the contrast reaches `min` (+0.05). When no lightness gets
 * there, the one with the highest contrast. @returns { hex, contrast, ok }
 */
export function accentAgainst(hex, bg, min = 3) {
  const c0 = contrast(hex, bg);
  if (c0 >= min) return { hex: hex.toUpperCase(), contrast: c0, ok: true };
  const [L, C, H] = hexToOklch(hex);
  let best = { hex: hex.toUpperCase(), contrast: c0 };
  for (let d = 0.005; d <= 1; d += 0.005) {
    for (const l of [L - d, L + d]) {
      if (l < 0.05 || l > 0.98) continue;
      const c = oklchToHex([l, C, H]);
      const k = contrast(c, bg);
      if (k >= min + 0.05) return { hex: c, contrast: k, ok: true };
      if (k > best.contrast) best = { hex: c, contrast: k };
    }
  }
  return { ...best, ok: false };
}

/** `fg` (hex) at `alpha` over `bg` (hex): the colour the eye sees through a translucent layer. */
export const over = (fg, alpha, bg) => mix(bg, fg, alpha);

/**
 * Offline plate (no generated or supplied image): a brand-hued radial gradient, lighter at the centre and deep at
 * the edges, dark enough everywhere for white titles and glass cards (white text ≥ 4.5:1 at the brightest point).
 */
export function plateColors(hex) {
  const [L, C, H] = hexToOklch(hex);
  let centre = oklchToHex([Math.min(L, 0.56), Math.min(C, 0.16), H]);
  for (let l = Math.min(L, 0.56); contrast(centre, "#FFFFFF") < 4.5 && l > 0.2; l -= 0.01) centre = oklchToHex([l, Math.min(C, 0.16), H]);
  return { centre, edge: oklchToHex([0.25, Math.min(C, 0.07), H]) };
}

/** Resolved palette for one storyboard. */
export function palette(sb) {
  const warm = sb.brand.canvas === "porcelain-warm";
  const canvas = warm ? tv("canvas.porcelain_warm") : tv("canvas.porcelain_neutral");
  const brandAccent = sb.brand.accent.toUpperCase();
  const accent = accentOnLight(brandAccent, canvas);
  return {
    brandAccent,
    accent,
    accentDark: (sb.brand.accent_on_dark ?? accentOnDark(brandAccent)).toUpperCase(),
    accentSoft: mix(accent, "#FFFFFF", 0.62),
    plate: plateColors(brandAccent),
    ink: sb.brand.ink ?? (warm ? tv("text.ink_warm") : tv("text.ink")),
    pre: tv("text.pre_reveal"),
    onDark: tv("text.on_dark"),
    canvas,
    dot: tv("canvas.dot_grid"),
    darkGradient: tv("dark.gradient"),
    divider: tv("divider.list_colors"),
    glass: raw.glass,
  };
}
