// Logos as the film will show them. An inline <svg> in a page header often takes its colours from the page's CSS
// (fill="var(--accent)", class rules, currentColor) or points at symbols defined elsewhere in the page (<use href>).
// Saved on its own and drawn as an <img>, such a file has no colours at all and renders fully transparent. research
// therefore freezes the computed paint of every element into the saved SVG, inlines what it references, and then
// draws every saved logo exactly like the film does to measure how much of it is visible. A logo that carries its
// own plate (a badge with lettering) is judged by how its mark reads on the plate, not by the plate's edge; an opaque
// bitmap the page shows with rounded corners is saved with those corners cut out (maskPlan).
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { relLuminance } from "./tokens.mjs";

export const LIGHT_CANVAS = "#F5F5F5", DARK_CANVAS = "#0E0E10";

/**
 * Page-side function (pass to page.evaluate with the svg element): a standalone copy of an inline SVG with every
 * computed paint written as inline style, referenced defs (<use href>, url(#id)) inlined, and a size.
 */
export const FREEZE_SVG = String.raw`(svg) => {
  // inherited paint properties are written where the computed value changes from the parent (or from the initial
  // value at the root), non-inherited ones where they differ from the initial value; anything the element declares
  // itself (attribute or inline style) is always rewritten with its computed value
  const INHERITED = { "fill": "rgb(0, 0, 0)", "fill-opacity": "1", "fill-rule": "nonzero", "stroke": "none", "stroke-width": "1px",
    "stroke-opacity": "1", "stroke-linecap": "butt", "stroke-linejoin": "miter", "stroke-miterlimit": "4", "stroke-dasharray": "none",
    "stroke-dashoffset": "0px", "visibility": "visible", "clip-rule": "nonzero", "paint-order": "normal" };
  const TEXT = { "font-family": "", "font-size": "", "font-weight": "400", "font-style": "normal", "letter-spacing": "normal", "text-anchor": "start", "dominant-baseline": "auto" };
  const OWN = { "opacity": "1", "stop-color": "rgb(0, 0, 0)", "stop-opacity": "1", "mix-blend-mode": "normal", "display": "inline",
    "clip-path": "none", "mask": "none", "filter": "none" };
  // an SVG with its own <style> keeps its classes (that stylesheet travels with it); page classes are dropped
  const declares = (el, p) => el.hasAttribute(p) || el.style.getPropertyValue(p) !== "";
  const freeze = (src, dst) => {
    const all = [src, ...src.querySelectorAll("*")], out = [dst, ...dst.querySelectorAll("*")];
    const css = new Map(all.map((e) => [e, getComputedStyle(e)]));
    for (let i = 0; i < all.length && i < out.length; i++) {
      const el = all[i], cs = css.get(el), parent = el === src ? null : css.get(el.parentElement);
      const isText = /^(text|tspan|textPath)$/i.test(el.tagName);
      const props = Object.assign({}, INHERITED, isText ? TEXT : {});
      for (const [p, initial] of Object.entries(props)) {
        const v = cs.getPropertyValue(p);
        if (v && (declares(el, p) || v !== (parent ? parent.getPropertyValue(p) : initial))) out[i].style.setProperty(p, v);
      }
      for (const [p, initial] of Object.entries(OWN)) {
        const v = cs.getPropertyValue(p);
        if (v && (declares(el, p) || v !== initial)) out[i].style.setProperty(p, v);
      }
      // what still points at the page's CSS (var(--x) attributes or declarations) cannot work on its own: drop it
      for (const a of [...out[i].attributes]) if (/var\(/.test(a.value) && a.name !== "style") out[i].removeAttribute(a.name);
      for (const p of [...out[i].style]) if (/var\(/.test(out[i].style.getPropertyValue(p))) out[i].style.removeProperty(p);
      if (!keepClasses) out[i].removeAttribute("class");
    }
  };
  const keepClasses = !!svg.querySelector("style");
  const clone = svg.cloneNode(true);
  freeze(svg, clone);
  // inline every element referenced by id that lives outside this svg (sprites, shared gradients, masks)
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  const seen = new Set();
  const refsOf = (el) => {
    const ids = [];
    for (const n of [el, ...el.querySelectorAll("*")]) {
      for (const a of ["href", "xlink:href"]) { const v = n.getAttribute(a); if (v && v.startsWith("#")) ids.push(v.slice(1)); }
      for (const a of ["fill", "stroke", "clip-path", "mask", "filter", "style"]) { const v = n.getAttribute(a) || ""; for (const m of v.matchAll(/url\(\s*["']?#([^"')\s]+)/g)) ids.push(m[1]); }
    }
    return ids;
  };
  const queue = refsOf(clone);
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id) || clone.querySelector("#" + CSS.escape(id))) continue;
    seen.add(id);
    const ref = document.getElementById(id);
    if (!ref) continue;
    const c = ref.cloneNode(true);
    freeze(ref, c);
    c.style.removeProperty("display"); // symbols and defs are display:none in the page, that is how they are kept
    defs.appendChild(c);
    queue.push(...refsOf(c));
  }
  if (defs.childNodes.length) clone.insertBefore(defs, clone.firstChild);
  const r = svg.getBoundingClientRect();
  if (!clone.getAttribute("viewBox")) clone.setAttribute("viewBox", "0 0 " + Math.max(1, r.width) + " " + Math.max(1, r.height));
  clone.setAttribute("width", String(Math.max(1, Math.round(r.width * 100) / 100)));
  clone.setAttribute("height", String(Math.max(1, Math.round(r.height * 100) / 100)));
  for (const p of ["display", "width", "height", "position", "left", "top", "margin", "transform"]) clone.style.removeProperty(p);
  if (!clone.getAttribute("style")) clone.removeAttribute("style");
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (/xlink:href/.test(clone.outerHTML)) clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  return clone.outerHTML;
}`;

const MIME = { ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

/** The most visible part of a logo: its brightest / most distinct fifth of pixels (see partContrast). */
export const VISIBLE_PART = 0.2;

/**
 * Contrast of a logo against a background at a percentile of its pixels: `share` = 0.5 is the bulk of the logo (its
 * median pixel), VISIBLE_PART its most visible fifth. A flat mark gives the same number for both; a dark badge whose
 * lettering glows on a dark canvas has a low bulk but a high visible part (it reads), a dark banner with a little
 * white text has both low. `lums`: relative luminance of every visible pixel.
 */
export function partContrast(lums, bgLum, share = VISIBLE_PART) {
  if (!lums.length) return 1;
  const c = Array.from(lums, (l) => (Math.max(l, bgLum) + 0.05) / (Math.min(l, bgLum) + 0.05)).sort((a, b) => a - b);
  return c[Math.min(c.length - 1, Math.floor(c.length * (1 - share)))];
}

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const pixelLum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");

/** Pixels with alpha above this count as the logo (the same 25% the ink box uses). */
const VISIBLE_ALPHA = 64;
/** Plate: opaque pixels cover PLATE.coverage of the image, one colour holds PLATE.share of them. */
export const PLATE = { coverage: 0.6, share: 0.45, distance: 24, tone: 1.2, toneDistance: 64, mark: 0.02 };

/**
 * A logo that carries its own plate (a badge, a filled rounded square, an opaque bitmap): its visible pixels cover
 * ≥ 60% of the image and one colour cluster holds ≥ 45% of them — the pixels within RGB distance 24 of the plate
 * colour, plus those of the same tone (luminance contrast ≤ 1.2 to it, RGB distance ≤ 64: a textured or softly graded
 * plate is still one plate). The mark is every other visible pixel (at least 2% of them, else it is a plain shape).
 * @param data RGBA bytes, w × h
 * @returns null or { hex, share, mark_contrast, mark_median } — mark_contrast: the contrast the mark's most visible
 *   fifth reaches against the plate colour (80th percentile), mark_median: its bulk's
 */
export function findPlate(data, w, h) {
  const n = w * h;
  const vis = [];
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] > VISIBLE_ALPHA) vis.push(i);
  if (!n || vis.length / n < PLATE.coverage) return null;
  const rgb = (i) => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  const d2 = (p, c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
  // seeds: the most frequent colours (5 bits a channel); each grows into the pixels within the distance of it, once
  // re-centred on their mean; the largest wins
  const buckets = new Map();
  for (const i of vis) {
    const [r, g, b] = rgb(i);
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(k, e);
  }
  const D2 = PLATE.distance ** 2;
  const grow = (c) => {
    let m = 0;
    const s = [0, 0, 0];
    for (const i of vis) { const p = rgb(i); if (d2(p, c) <= D2) { m++; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } }
    return { m, mean: m ? s.map((v) => v / m) : c };
  };
  let best = null;
  for (const e of [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 8)) {
    const first = grow([e.r / e.n, e.g / e.n, e.b / e.n]);
    const again = grow(first.mean);
    const pick = again.m >= first.m ? { c: first.mean, m: again.m } : { c: [e.r / e.n, e.g / e.n, e.b / e.n], m: first.m };
    if (!best || pick.m > best.m) best = pick;
  }
  const plate = best.c, pl = pixelLum(...plate);
  const T2 = PLATE.toneDistance ** 2;
  const mark = [];
  let members = 0;
  for (const i of vis) {
    const p = rgb(i);
    const dd = d2(p, plate);
    const l = pixelLum(...p);
    if (dd <= D2 || (dd <= T2 && ratio(l, pl) <= PLATE.tone)) members++;
    else mark.push(l);
  }
  if (members / vis.length < PLATE.share || mark.length / vis.length < PLATE.mark) return null;
  return {
    hex: `#${plate.map(hex2).join("").toUpperCase()}`, share: Math.round((members / vis.length) * 100) / 100,
    mark_contrast: Math.round(partContrast(mark, pl) * 100) / 100, mark_median: Math.round(partContrast(mark, pl, 0.5) * 100) / 100,
  };
}

/**
 * How visible a logo drawn as RGBA pixels is (pure; measureLogo draws the file and calls this).
 * @returns { opaque, on_light, on_dark, part_light, part_dark, plate } — opaque: share of the box with alpha > 25%;
 *   on_*: contrast of the logo's bulk (median pixel) against the porcelain / dark canvas; part_*: what its most
 *   visible fifth reaches. A logo with its own plate (findPlate) whose mark reads on it (contrast ≥ 3) reads on any
 *   background: on_* is at least the mark's median contrast on the plate, part_* at least the mark's 80th percentile.
 *   plate: { hex, share, mark_contrast } or null.
 */
export function logoStats(data, w, h) {
  const n = w * h;
  const lums = [];
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] > VISIBLE_ALPHA) lums.push(pixelLum(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
  const r2 = (v) => Math.round(v * 100) / 100;
  const [light, dark] = [relLuminance(LIGHT_CANVAS), relLuminance(DARK_CANVAS)];
  if (!lums.length) return { opaque: 0, on_light: 1, on_dark: 1, part_light: 1, part_dark: 1, plate: null };
  let onLight = partContrast(lums, light, 0.5), onDark = partContrast(lums, dark, 0.5);
  let partLight = partContrast(lums, light), partDark = partContrast(lums, dark);
  const plate = findPlate(data, w, h);
  if (plate && plate.mark_contrast >= 3) {
    onLight = Math.max(onLight, plate.mark_median); onDark = Math.max(onDark, plate.mark_median);
    partLight = Math.max(partLight, plate.mark_contrast); partDark = Math.max(partDark, plate.mark_contrast);
  }
  return {
    opaque: Math.round((lums.length / n) * 1000) / 1000,
    on_light: r2(onLight), on_dark: r2(onDark), part_light: r2(partLight), part_dark: r2(partDark),
    plate: plate ? { hex: plate.hex, share: plate.share, mark_contrast: plate.mark_contrast } : null,
  };
}

/**
 * Draw an image file as an <img> (128 px high, transparent page) and measure it (logoStats).
 * @returns { opaque, on_light, on_dark, part_light, part_dark, plate }
 */
export async function measureLogo(page, file) {
  const mime = MIME[extname(file).toLowerCase()] ?? "image/png";
  const url = `data:${mime};base64,${readFileSync(file).toString("base64")}`;
  const px = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    try { await img.decode(); } catch { return null; }
    const h = 128, w = Math.max(1, Math.round((128 * (img.naturalWidth || 1)) / (img.naturalHeight || 1)));
    const c = document.createElement("canvas");
    c.width = Math.min(w, 1024); c.height = h;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let s = "";
    for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000));
    return { w: c.width, h: c.height, b64: btoa(s) };
  }, url);
  if (!px) return { opaque: 0, on_light: 1, on_dark: 1, part_light: 1, part_dark: 1, plate: null };
  return logoStats(Buffer.from(px.b64, "base64"), px.w, px.h);
}

/**
 * research's measurement of a logo candidate (research.json visibility): { opaque, on_light, on_dark, part_light,
 * part_dark, plate? } — see logoStats; plate only when the logo carries one.
 */
export async function logoVisibility(page, file) {
  const { plate, ...v } = await measureLogo(page, file);
  return plate ? { ...v, plate } : v;
}

// ---------------------------------------------------------------- rounded corners the page gives a logo
/**
 * Corner radii as CSS draws them: when adjacent radii add up to more than the side, all are scaled down together
 * (f = min(side / sum)). radii: [top-left, top-right, bottom-right, bottom-left], each [rx, ry].
 */
export function fitRadii(w, h, radii) {
  const [tl, tr, br, bl] = radii;
  const q = (side, sum) => (sum > 0 ? side / sum : Infinity);
  const f = Math.min(1, q(w, tl[0] + tr[0]), q(w, bl[0] + br[0]), q(h, tl[1] + bl[1]), q(h, tr[1] + br[1]));
  return radii.map(([x, y]) => [Math.max(0, x * f), Math.max(0, y * f)]);
}

/** "50% 50%" / "left top" / "30px 0px" → fractions [x, y] of the free space (px values against `free`). */
function objectPosition(pos, free) {
  const word = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" };
  const v = String(pos ?? "50% 50%").trim().split(/\s+/).map((x) => word[x] ?? x);
  return [0, 1].map((k) => {
    const x = v[k] ?? "50%";
    if (x.endsWith("%")) return parseFloat(x) / 100;
    return free[k] ? parseFloat(x) / free[k] : 0.5;
  });
}

/**
 * Where an opaque raster logo's rounded mask falls in its file. The page draws the image into an element box
 * (object-fit / object-position) and rounds it (border-radius, a clip-path circle / inset, or a wrapper that clips
 * with rounded corners); `shape` is that rounded rect in the element's CSS px: { x, y, w, h, radii }.
 * @returns null when nothing of the image shows, else { crop: [x, y, w, h] of the file (natural px) that the page
 *   shows, out: [w, h] of the output (at most `max` px on its long side), rect: [x, y, w, h] of the rounded rect in
 *   output px, radii: [[rx, ry] × 4] in output px (CSS overlap rule applied) }
 */
export function maskPlan({ box, natural, fit = "fill", position = "50% 50%", shape, max = 1024 }) {
  const [ew, eh] = box, [nw, nh] = natural;
  if (!(ew > 0 && eh > 0 && nw > 0 && nh > 0) || !shape) return null;
  let cw = ew, ch = eh;
  if (fit && fit !== "fill") {
    const contain = Math.min(ew / nw, eh / nh);
    const s = fit === "cover" ? Math.max(ew / nw, eh / nh) : fit === "contain" ? contain : fit === "none" ? 1 : Math.min(1, contain);
    cw = nw * s; ch = nh * s;
  }
  const [px, py] = objectPosition(position, [ew - cw, eh - ch]);
  const cx = (ew - cw) * px, cy = (eh - ch) * py;
  const vx0 = Math.max(0, cx, shape.x), vy0 = Math.max(0, cy, shape.y);
  const vx1 = Math.min(ew, cx + cw, shape.x + shape.w), vy1 = Math.min(eh, cy + ch, shape.y + shape.h);
  if (vx1 - vx0 < 1 || vy1 - vy0 < 1) return null;
  const kx = nw / cw, ky = nh / ch; // file px per CSS px
  const crop = [(vx0 - cx) * kx, (vy0 - cy) * ky, (vx1 - vx0) * kx, (vy1 - vy0) * ky];
  const k = Math.min(1, max / Math.max(crop[2], crop[3]));
  const out = [Math.max(1, Math.round(crop[2] * k)), Math.max(1, Math.round(crop[3] * k))];
  const sx = out[0] / (vx1 - vx0), sy = out[1] / (vy1 - vy0); // output px per CSS px
  const radii = fitRadii(shape.w, shape.h, shape.radii).map(([rx, ry]) => [rx * sx, ry * sy]);
  return { crop, out, rect: [(shape.x - vx0) * sx, (shape.y - vy0) * sy, shape.w * sx, shape.h * sy], radii };
}

/** Score adjustment for a measured logo: invisible files rank last, low contrast on one canvas ranks lower. */
export function visibilityScore(score, v) {
  if (!v) return score;
  if (v.opaque < 0.02) return 0;
  return Math.max(0, Math.min(1, score - (Math.min(v.on_light, v.on_dark) < 1.5 ? 0.15 : 0)));
}

/**
 * Where a logo file actually draws: the box of its visible pixels (alpha > 25%) as fractions of the image,
 * { x0, y0, x1, y1 }, plus its contrast on the porcelain and the dark canvas (measureLogo, plate-aware). Scenes size
 * a logo by this ink box (a file with wide transparent margins would otherwise show a small mark), and validate checks
 * contrast and size before anything is rendered. Missing or unreadable files are left out of the map.
 * @param files absolute paths
 * @returns Map path → { x0, y0, x1, y1, opaque, on_light, on_dark, part_light, part_dark, plate }
 */
export async function logoInks(files) {
  const out = new Map();
  const list = [...new Set(files.filter(Boolean))];
  if (!list.length) return out;
  const { chromium } = await import("playwright-core");
  const { browserPath } = await import("./hf.mjs");
  const browser = await chromium.launch({ executablePath: browserPath(), headless: true });
  try {
    const page = await browser.newPage();
    for (const file of list) {
      let url;
      try { url = `data:${MIME[extname(file).toLowerCase()] ?? "image/png"};base64,${readFileSync(file).toString("base64")}`; } catch { continue; }
      const box = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        try { await img.decode(); } catch { return null; }
        const h = 256, w = Math.max(1, Math.min(2048, Math.round((256 * (img.naturalWidth || 1)) / (img.naturalHeight || 1))));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] <= 64) continue;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        return x1 < 0 ? null : { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h };
      }, url);
      if (!box) continue;
      const v = await measureLogo(page, file);
      const r3 = (n) => Math.round(n * 1000) / 1000;
      out.set(file, { x0: r3(box.x0), y0: r3(box.y0), x1: r3(box.x1), y1: r3(box.y1), ...v });
    }
  } finally { await browser.close(); }
  return out;
}
