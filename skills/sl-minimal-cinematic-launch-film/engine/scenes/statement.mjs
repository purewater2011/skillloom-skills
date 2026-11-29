// statement — porcelain, 1–3 centred lines (90px / large 144px), word-by-word reveal, accent words
// go grey → accent directly; optional inline image after a word; hand-drawn annotations drawn on.
import { createRequire } from "node:module";
import { bgHTML, layoutBlock, lineHTML, lineItem, shotSeed, wordReveal, H, SAFE_W, r3 } from "./_kit.mjs";
import { tokenOffsets, tokenize } from "../../scripts/lib/words.mjs";

const rough = createRequire(import.meta.url)("roughjs");
const SIZES = { normal: 90, large: 144 };
// all lines of a statement share one size; a line too wide for the frame shrinks the block, down to 80%
const MIN_SCALE = 0.8;

/**
 * A circled word gets a little air on each side (a thin space, an en space for a long word): the loop around it then
 * fits between the words instead of squeezing into a 0.25 em gap ("ship(real)deliverables."). Only where a space is.
 */
function airForCircles(shot, text, toks) {
  const offs = tokenOffsets(text, toks);
  for (const a of shot.annotations ?? []) {
    if (a.kind !== "circle") continue;
    const st = text.indexOf(a.target);
    if (st < 0) continue;
    const en = st + a.target.length;
    const air = [...a.target].length > 6 ? "\u2002" : "\u2009";
    const first = toks.findIndex((t, k) => offs[k] + t.core.length > st);
    let last = -1;
    toks.forEach((t, k) => { if (offs[k] < en) last = k; });
    if (first > 0 && /\s$/.test(toks[first - 1].text)) toks[first - 1] = { ...toks[first - 1], text: toks[first - 1].text + air };
    if (last >= 0 && last < toks.length - 1 && /\s$/.test(toks[last].text)) toks[last] = { ...toks[last], text: toks[last].text + air };
  }
  return toks;
}

function lineTokens(shot, ctx, i) {
  const text = shot.lines[i].text;
  const toks = airForCircles(shot, text, tokenize(text, ctx.lang));
  if (!shot.inline_image || !shot.inline_image_after) return toks;
  const j = toks.findIndex((t) => t.core.replace(/[.,!?;:，。！？]$/, "") === shot.inline_image_after || t.core === shot.inline_image_after);
  if (j < 0) return toks;
  const dim = ctx.assetSize(shot.inline_image) ?? { w: 1, h: 1 };
  if (!toks[j].text.endsWith(" ")) toks[j] = { ...toks[j], text: toks[j].text + " " };
  return [...toks.slice(0, j + 1), { text: " ", core: "", img: { w: dim.w, h: dim.h, src: ctx.asset(shot.inline_image) } }, ...toks.slice(j + 1)];
}

export function measures(shot, ctx) {
  const base = SIZES[shot.size ?? "normal"];
  return shot.lines.map((l, i) => lineItem(`${shot.id}:l${i}`, l.text, {
    size: base, lang: ctx.lang, extraTokens: lineTokens(shot, ctx, i),
    fit: { maxWidth: SAFE_W, minScale: MIN_SCALE, group: `${shot.id}:lines`, where: `shot ${shot.id}.lines[${i}]` },
  }));
}

/**
 * Glyph extent of some text around its baseline (× font size, Inter / Noto Sans SC): capitals, digits and ascenders
 * reach ~0.76, x-height letters ~0.56; g j p q y and some punctuation hang ~0.24 below, CJK sits in a 0.88 / 0.12 box.
 */
export function inkExtent(text) {
  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(text)) return { ascent: 0.88, descent: 0.12 };
  return { ascent: /[A-Z0-9bdfhiklt'"!?&%$#@/\\|(){}[\]]|[^\x00-\x7F]/.test(text) ? 0.76 : 0.56, descent: /[gjpqy,;(){}[\]]/.test(text) ? 0.24 : 0.03 };
}
/** Room a circle keeps from its target's letters, and from the neighbouring words and lines (× font size). */
const CIRCLE_MARGIN = 0.1, CIRCLE_CLEAR = 0.06;

/**
 * Loop around a target: a superellipse (|x/a|⁴ + |y/b|⁴ = 1) circumscribing the target's glyph box plus a margin,
 * kept inside `room` (the space between the neighbouring words and the lines above / below). A plain ellipse would
 * have to be √2× the box to contain its corners and so runs through the next words; the superellipse needs ~1.19×.
 * @param box  { x0, x1, top, bottom } target glyph box; room { left, right, top, bottom } limits
 * @returns { cx, cy, a, b } semi-axes (canvas px)
 */
export function circleShape(box, room, size) {
  const cx = (box.x0 + box.x1) / 2, cy = (box.top + box.bottom) / 2;
  const A = Math.min(cx - room.left, room.right - cx), B = Math.min(cy - room.top, room.bottom - cy);
  for (let m = CIRCLE_MARGIN * size; m >= 0; m -= 0.02 * size) {
    const hw = (box.x1 - box.x0) / 2 + m, hh = (box.bottom - box.top) / 2 + m;
    // as round as the room allows: start at the symmetric fit (k = 2^¼) and trade width for height when narrow
    let a = Math.min(hw * 2 ** 0.25, A);
    if (a <= hw) continue;
    const b = hh / (1 - (hw / a) ** 4) ** 0.25;
    if (b <= B) return { cx, cy, a, b };
  }
  // no room at all: hug the box (corners may touch the neighbours)
  return { cx, cy, a: Math.max((box.x1 - box.x0) / 2 + 2, Math.min(A, (box.x1 - box.x0) / 2 + 6)), b: Math.min(B, (box.bottom - box.top) / 2 + 6) };
}

/** Points along a superellipse loop, starting a little before the top-left and overlapping its start (hand-drawn). */
function loopPoints({ cx, cy, a, b }, n = 48) {
  const pts = [];
  const t0 = -2.2, span = 2 * Math.PI + 0.45;
  for (let i = 0; i <= n; i++) {
    const t = t0 + (span * i) / n, c = Math.cos(t), s = Math.sin(t);
    pts.push([cx + a * Math.sign(c) * Math.abs(c) ** 0.5, cy + b * Math.sign(s) * Math.abs(s) ** 0.5]);
  }
  return pts;
}

/** Rough.js annotation path around a token range (canvas px). */
function annotationPath(kind, box, size, seed) {
  const g = rough.generator();
  const o = { seed, roughness: 1.1, bowing: 1.2, strokeWidth: 5, disableMultiStroke: false };
  const { x0, x1, top, baseline } = box;
  if (kind === "strike") { const y = baseline - size * 0.3; return g.toPaths(g.line(x0 - 10, y + 4, x1 + 10, y - 4, o)); }
  if (kind === "squiggle") {
    const y = baseline + size * 0.18, n = Math.max(4, Math.round((x1 - x0) / 34)), pts = [];
    for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, y + (i % 2 ? 9 : -9)]);
    return g.toPaths(g.curve(pts, o));
  }
  if (kind === "circle") {
    // the wobble of the hand-drawn stroke stays inside the clearance: low roughness, little bowing
    const ink = inkExtent(box.text ?? "");
    const shape = circleShape({ x0, x1, top: baseline - ink.ascent * size, bottom: baseline + ink.descent * size }, box.room, size);
    return g.toPaths(g.curve(loopPoints(shape), { ...o, roughness: 0.45, bowing: 0.3 }));
  }
  // superscript: a small hand-drawn spark above the word's top-right corner
  const cx = x1 + size * 0.12, cy = top + size * 0.05, r = size * 0.16;
  const lines = [0, 60, 120].map((a) => {
    const t = (a * Math.PI) / 180;
    return g.line(cx - r * Math.cos(t), cy - r * Math.sin(t), cx + r * Math.cos(t), cy + r * Math.sin(t), { ...o, strokeWidth: 4, seed: seed + a });
  });
  return lines.flatMap((d) => g.toPaths(d));
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const lines = layoutBlock(ctx, shot.lines.map((l, i) => ({
    key: `${shot.id}:l${i}`, text: l.text, accent: l.accent, tokens: lineTokens(shot, ctx, i),
  })), { cy: H / 2 });
  const ids = lines.map((_, i) => `${shot.id}-l${i}`);
  let html = bgHTML(ctx.bgFor(shot), ctx) + lines.map((l, i) => lineHTML(l, ids[i], { color: pal.pre })).join("");
  let settled = wordReveal(anim, lines, ids, { at: t0 + 0.05, pre: pal.pre, ink: pal.ink, accent: pal.accent });

  // annotations: locate the target within the final (fully revealed, centred) layout
  const svg = [];
  (shot.annotations ?? []).forEach((a, k) => {
    const li = lines.findIndex((l) => l.text.includes(a.target));
    const line = lines[li];
    const start = line.text.indexOf(a.target);
    let pos = 0, x0 = Infinity, x1 = -Infinity;
    for (const t of line.tokens) {
      if (t.img) continue;
      const s = line.text.indexOf(t.core, pos);
      const e = s + t.core.length;
      pos = s + t.core.length;
      if (s < start + a.target.length && e > start) {
        // partial overlap: interpolate inside the token by character share
        const c0 = Math.max(start, s) - s, c1 = Math.min(start + a.target.length, e) - s;
        const n = Math.max(1, [...t.core].length);
        x0 = Math.min(x0, line.left + t.x + (t.w * c0) / n);
        x1 = Math.max(x1, line.left + t.x + (t.w * c1) / n);
      }
    }
    // room for a circle: between the neighbouring words' glyphs and the lines above / below (clearance included)
    const clear = CIRCLE_CLEAR * line.size + 2.5; // + half the 5px stroke
    const before = line.tokens.filter((t) => !t.img && line.left + t.x + t.w <= x0 + 0.5);
    const after = line.tokens.filter((t) => !t.img && line.left + t.x >= x1 - 0.5);
    // a target inside a word (CJK runs are words of several characters): its neighbours are the letters right next
    // to it — the loop can only hug the target there (validate warns about such targets)
    const inside = line.tokens.filter((t) => !t.img && line.left + t.x < x1 - 0.5 && line.left + t.x + t.w > x0 + 0.5);
    const partLeft = inside.some((t) => line.left + t.x < x0 - 0.5), partRight = inside.some((t) => line.left + t.x + t.w > x1 + 0.5);
    const prevLine = lines[li - 1], nextLine = lines[li + 1];
    const room = {
      left: partLeft ? x0 - 1 : before.length ? line.left + Math.max(...before.map((t) => t.x + t.w)) + clear : 96,
      right: partRight ? x1 + 1 : after.length ? line.left + Math.min(...after.map((t) => t.x)) - clear : 1920 - 96,
      top: prevLine ? prevLine.top + prevLine.baseline + inkExtent(prevLine.text).descent * prevLine.size + clear : 96,
      bottom: nextLine ? nextLine.top + nextLine.baseline - inkExtent(nextLine.text).ascent * nextLine.size - clear : 1080 - 96,
    };
    const paths = annotationPath(a.kind, { x0, x1, top: line.top, baseline: line.top + line.baseline, room, text: a.target }, line.size, shotSeed(ctx.seed, `${shot.id}-a${k}`) % 100000);
    const begin = Math.max(ctx.tb(a.at_beat), settled - 0.1);
    paths.forEach((p, j) => {
      const pid = `${shot.id}-a${k}-${j}`;
      svg.push(`<path id="${pid}" data-kind="${a.kind}" data-target="${a.target.replace(/"/g, "&quot;")}" d="${p.d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" fill="none" stroke="${pal.accent}" stroke-width="${a.kind === "superscript" ? 4 : 5}" stroke-linecap="round"/>`);
      anim.to(`#${pid}`, "strokeDashoffset", 1, 0, begin + j * 0.12, 0.4, "power1.inOut");
      settled = Math.max(settled, begin + j * 0.12 + 0.4);
    });
  });
  if (svg.length) html += `<svg class="annot" width="1920" height="1080" viewBox="0 0 1920 1080">${svg.join("")}</svg>`;
  return { html, settled: r3(settled) };
}
