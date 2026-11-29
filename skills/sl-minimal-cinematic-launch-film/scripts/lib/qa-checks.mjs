// Pure parts of the layout QA (qa.mjs collects the numbers in the browser; the decisions live here, unit-tested).

/**
 * Ink box of a text box: the range box of a text node spans the font's whole ascent + descent (line-height 1 on a
 * 150 px numeral still reaches ~16 px above its line box), so two lines can "overlap" by their empty font margins
 * while their glyphs are far apart. Shrink the box vertically to the glyphs' measured extent.
 * @param box { x, y, w, h }  range box (viewport px)
 * @param m   { fontAscent, fontDescent, inkAscent, inkDescent } canvas TextMetrics in CSS px of the computed font
 * @param scale transform scale of the element (rendered px per CSS px)
 */
export function inkBox(box, m, scale = 1) {
  if (!m || !(m.fontAscent > 0)) return box;
  const top = box.y + Math.max(0, m.fontAscent - m.inkAscent) * scale;
  const bottom = box.y + box.h - Math.max(0, m.fontDescent - m.inkDescent) * scale;
  return bottom > top ? { x: box.x, y: top, w: box.w, h: bottom - top } : box;
}

/** Overlap of two boxes as a share of the smaller one's area (0 = apart). */
export function overlapShare(A, B) {
  const ix = Math.max(0, Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x));
  const iy = Math.max(0, Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y));
  const small = Math.min(A.w * A.h, B.w * B.h);
  return small > 0 ? (ix * iy) / small : 0;
}

/** Two different text lines overlap when their ink boxes share more than 15% of the smaller box. */
export const textsOverlap = (A, B) => overlapShare(A.ink ?? A, B.ink ?? B) > 0.15;

/**
 * Rendered words vs the plan. Each token: { text, left, planned, rendered, space } — left = planned x (CSS px),
 * planned = measured width written at build time (data-w), rendered = width of the same word in the font the page
 * actually uses, space = measured width of the following space (data-sp) or null when no space follows.
 * @returns messages (empty = the line renders as planned)
 */
export function tokenProblems(tokens, { tolerance = 1 } = {}) {
  const out = [];
  tokens.forEach((t, i) => {
    if (t.rendered == null || t.planned == null) return;
    const d = t.rendered - t.planned;
    if (Math.abs(d) > Math.max(tolerance, t.planned * 0.01)) out.push(`"${t.text}" renders ${t.rendered.toFixed(1)} px wide but was measured at ${t.planned.toFixed(1)} px (the page draws it differently from the build-time measurement: font, weight or text settings differ)`);
    const next = tokens[i + 1];
    if (!next || next.left == null) return;
    const gap = next.left - (t.left + t.rendered);
    if (t.space != null && t.space > 0 && gap < t.space * 0.5) out.push(`the space between "${t.text}" and "${next.text}" is lost (gap ${gap.toFixed(1)} px, planned ${t.space.toFixed(1)} px): they render as "${t.text}${next.text}"`);
    else if (gap < -0.5) out.push(`"${t.text}" and "${next.text}" overlap by ${(-gap).toFixed(1)} px`);
  });
  return out;
}

/**
 * An element tagged data-measured="<size>/<weight>" at build time against the font the page renders it in.
 * @param m { size, weight, rsize, rweight }  @returns message or null
 */
export function measuredMismatch(m) {
  if (Math.abs(m.size - m.rsize) <= 0.05 && m.weight === m.rweight) return null;
  return `rendered at ${m.rsize}px / ${m.rweight} but measured at ${m.size}px / ${m.weight}: its words or letters sit at positions measured in another font`;
}

/**
 * Logo pixels from two frames that differ only by the logo (shown / hidden).
 * @param a, b  RGB24 buffers (1920 wide); box { x, y, w, h } of the logo
 * @returns { covered, contrast, inkW, inkH } — covered: share of the box where the logo changes the picture;
 *   contrast: WCAG ratio of the logo's bulk (median pixel) against the background under it, part: what its most
 *   visible fifth reaches (1 when nothing changed); inkW / inkH: size of the changed area in frame px
 */
export function logoPixels(a, b, box, { width = 1920, height = 1080, threshold = 24, contrastOf } = {}) {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width, Math.ceil(box.x + box.w)), y1 = Math.min(height, Math.ceil(box.y + box.h));
  let n = 0, hit = 0;
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  const fg = [], bg = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const o = (y * width + x) * 3;
    n++;
    const diff = Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]));
    if (diff <= threshold) continue;
    hit++;
    if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    fg.push([a[o], a[o + 1], a[o + 2]]);
    bg.push([b[o], b[o + 1], b[o + 2]]);
  }
  if (!hit) return { covered: 0, contrast: 1, inkW: 0, inkH: 0 };
  // contrast of each changed pixel against what was under it; the logo's most visible fifth decides (as research and
  // validate measure it: a dark badge whose lettering glows on a dark canvas is visible, a dark banner is not)
  const hex = (p) => `#${p.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  let c = null, part = null, plate = null;
  if (contrastOf) {
    const all = fg.map((f, i) => contrastOf(hex(f), hex(bg[i]))).sort((x, y) => x - y);
    c = all[Math.floor(all.length / 2)];
    part = all[Math.min(all.length - 1, Math.floor(all.length * 0.8))];
    // a logo that carries its own plate (an app-icon badge): one colour fills most of it and the mark sits on that
    // colour — it reads by the mark against its plate, whatever the background (research and validate judge it so)
    plate = logoPlate(fg, hit / Math.max(1, n), contrastOf, hex);
    if (plate && plate.mark >= 3) { c = Math.max(c, plate.markBulk); part = Math.max(part, plate.mark); }
  }
  return { covered: hit / Math.max(1, n), contrast: c, part, inkW: bx1 - bx0 + 1, inkH: by1 - by0 + 1, ...(plate ? { plate: { hex: plate.hex, share: plate.share, mark_contrast: plate.mark } } : {}) };
}

/**
 * The plate of a badge logo among its drawn pixels: the drawn pixels cover ≥ 50% of the logo's box and split by
 * luminance (two means) into a plate holding ≥ 45% of them and a mark. A plate may be a gradient or anti-aliased at the
 * size the frame shows it, so its pixels are grouped by luminance, not by colour.
 * @returns { hex: the plate's mean colour, share, mark: the 80th-percentile contrast of the mark's pixels against the
 *   plate, markBulk: their median } or null
 */
export function logoPlate(pixels, covered, contrastOf, hex) {
  if (covered < 0.5 || pixels.length < 16) return null;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = pixels.map((p) => 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]));
  let a = Math.min(...L), b = Math.max(...L);
  if ((b + 0.05) / (a + 0.05) < 1.5) return null; // one tone: no mark on a plate
  let inA = [];
  for (let it = 0; it < 12; it++) {
    inA = L.map((l) => Math.abs(l - a) <= Math.abs(l - b));
    const ma = L.filter((_, i) => inA[i]), mb = L.filter((_, i) => !inA[i]);
    if (!ma.length || !mb.length) return null;
    a = ma.reduce((x, y) => x + y, 0) / ma.length; b = mb.reduce((x, y) => x + y, 0) / mb.length;
  }
  const nA = inA.filter(Boolean).length;
  const plateIsA = nA >= pixels.length - nA;
  const plate = pixels.filter((_, i) => inA[i] === plateIsA), mark = pixels.filter((_, i) => inA[i] !== plateIsA);
  const share = plate.length / pixels.length;
  if (share < 0.45 || mark.length < 4) return null;
  const mean = [0, 1, 2].map((k) => Math.round(plate.reduce((x, p) => x + p[k], 0) / plate.length));
  const marks = mark.map((p) => contrastOf(hex(p), hex(mean))).sort((x, y) => x - y);
  return { hex: hex(mean), share, mark: marks[Math.min(marks.length - 1, Math.floor(marks.length * 0.8))], markBulk: marks[Math.floor(marks.length / 2)] };
}

/**
 * Logo verdict, as shown in the frame: invisible, or not even its most visible fifth at 3:1, is an error; its bulk
 * under 4.5:1, or a visible mark less than `minPx` tall (a file that is mostly empty margin), a warning. Same
 * thresholds as validate (LOGO there).
 */
export function logoVerdict({ covered, contrast, part, inkH }, { error = 3, warn = 4.5, minPx = 56 } = {}) {
  if (covered < 0.02) return { level: "error", why: `only ${(covered * 100).toFixed(1)}% of the logo box shows anything (an invisible logo: transparent file or same colour as the background)` };
  // error: not even the logo's most visible fifth stands out; warning: its bulk is dim
  const best = part ?? contrast;
  if (best != null && best < error) return { level: "error", why: `logo contrast ${best.toFixed(2)} against the background (even its most visible part; needs ≥ ${error})` };
  if (contrast != null && contrast < warn) return { level: "warn", why: `logo contrast ${contrast.toFixed(2)} against the background (< ${warn}, hard to see${part != null && part > contrast + 0.5 ? `; its most visible part ${part.toFixed(2)}` : ""})` };
  if (inkH != null && inkH > 0 && inkH < minPx) return { level: "warn", why: `the logo's visible mark is only ${inkH}px tall (< ${minPx}px)` };
  return null;
}

/**
 * Where a drawn path (sampled points, canvas px) runs through glyphs: the word boxes it enters (shrunk by `inset`).
 * @param points [[x, y], …]; words [{ text, box: { x, y, w, h } }]
 * @returns the words crossed
 */
export function pathCrossings(points, words, { inset = 1 } = {}) {
  return words.filter(({ box: b }) => points.some(([x, y]) => x > b.x + inset && x < b.x + b.w - inset && y > b.y + inset && y < b.y + b.h - inset));
}

// composition of a subject and its limits live with the rest of the frame geometry (validate judges with them too)
export { CARDS_MIN, SUBJECT_MIN, SUBJECT_OFF, composition } from "./framing.mjs";

/** Uncovered px of the 1920×1080 frame by a box { x, y, w, h } (all zero = covered). */
export function frameGaps(r, W = 1920, H = 1080) {
  return { left: Math.max(0, r.x), top: Math.max(0, r.y), right: Math.max(0, W - (r.x + r.w)), bottom: Math.max(0, H - (r.y + r.h)) };
}

/** Sample times for an every-N-seconds contact sheet: 0, N, 2N … strictly inside the film (last frame excluded). */
export function everyTimes(total, step) {
  const out = [];
  for (let t = 0; t < total - 1e-6; t += step) out.push(+t.toFixed(3));
  return out;
}

/**
 * Edge bands on a grey proxy of the film (W×H bytes per frame, n frames): per edge, how many frames have a pure-black
 * outermost row / column (mean ≤ 1) while the row / column ~10% further in carries content (mean ≥ 12) — the picture
 * cut off by a strip of black (a browser that gave HyperFrames a smaller page than the frame). A dark stage, a vignette
 * or a dark frame fades to near-black instead and does not count.
 * @returns { bottom, top, left, right } frame counts
 */
export function edgeBands(gray, n, W = 160, H = 90) {
  const P = W * H;
  const rowMean = (f, y) => { let a = 0; for (let x = 0; x < W; x++) a += gray[f * P + y * W + x]; return a / W; };
  const colMean = (f, x) => { let a = 0; for (let y = 0; y < H; y++) a += gray[f * P + y * W + x]; return a / H; };
  const iy = Math.round(H * 0.11), ix = Math.round(W * 0.1);
  const edges = { bottom: [(f) => rowMean(f, H - 1), (f) => rowMean(f, H - 1 - iy)], top: [(f) => rowMean(f, 0), (f) => rowMean(f, iy)], left: [(f) => colMean(f, 0), (f) => colMean(f, ix)], right: [(f) => colMean(f, W - 1), (f) => colMean(f, W - 1 - ix)] };
  const out = {};
  for (const [edge, [outer, inner]] of Object.entries(edges)) { let c = 0; for (let f = 0; f < n; f++) if (outer(f) <= 1 && inner(f) >= 12) c++; out[edge] = c; }
  return out;
}
/** Enough frames with an edge band to call it a defect, not a stray dark frame. */
export const edgeBandLimit = (n) => Math.max(10, n * 0.02);
