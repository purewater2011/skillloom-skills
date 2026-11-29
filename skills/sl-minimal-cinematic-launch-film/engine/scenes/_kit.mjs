// Scene toolkit (Node side). Scenes describe HTML + a flat list of fromTo tweens; nothing here
// runs in the browser. All randomness comes from mulberry32(seed) so builds are reproducible.
import { tokenize, accentParts } from "../../scripts/lib/words.mjs";
import { isCJK } from "../../scripts/lib/faithfulness.mjs";

export const W = 1920, H = 1080, SAFE = 96;
/** Width inside the safe area: the room a centred line has. */
export const SAFE_W = W - 2 * SAFE;
export const STAGGER = 0.125, WORD_IN = 0.3;

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const px = (n) => `${+n.toFixed(3)}px`;
export const r3 = (n) => +n.toFixed(3);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Stable per-shot seed from meta.seed and the shot id. */
export function shotSeed(seed, id) {
  let h = 2166136261 ^ seed;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Collects primitive tweens: { s, p, f, t, a, d, e }. */
export class Anim {
  constructor() { this.tweens = []; }
  to(sel, prop, from, to, at, dur = 0.001, ease = "none") {
    this.tweens.push({ s: sel, p: prop, f: from, t: to, a: r3(at), d: r3(Math.max(dur, 0.001)), e: ease });
    return at + dur;
  }
  /** Instant change at `at` (a 1 ms tween — still a fromTo, still seek-safe). */
  set(sel, prop, from, to, at) { return this.to(sel, prop, from, to, at, 0.001, "none"); }
  /** Several properties at once (each becomes its own chain). */
  many(sel, props, at, dur, ease) {
    for (const [p, [f, t]] of Object.entries(props)) this.to(sel, p, f, t, at, dur, ease);
    return at + dur;
  }
}

/** Font size for a line: CJK lines use 0.92 of the latin size. */
export const sizeFor = (text, base) => (isCJK(text) ? Math.round(base * 0.92) : base);

/**
 * Measurement item for one text line. `fit` = { maxWidth, minScale = 1, group, where }: the room the line has (px of
 * the coordinate space it is drawn in) and how far it may shrink; lines of one group share one size
 * (scripts/lib/fit.mjs). The size a scene must render is the measured one (ctx.M.get(key).size).
 */
export function lineItem(key, text, { size, weight = 400, lineHeight = 1.2, lang = "en", chars = false, extraTokens, fit } = {}) {
  const tokens = extraTokens ?? tokenize(text, lang);
  return { key, tokens, size: sizeFor(text, size), weight, lineHeight, chars, ...(fit ? { fit: { ...fit, text: fit.text ?? text } } : {}) };
}

/**
 * ` data-measured="<size>/<weight>"` for an element whose text was measured at build time and is drawn at measured
 * positions or widths: it must be rendered in exactly that size and weight (qa --stage layout compares).
 */
export const measuredAttr = (m) => ` data-measured="${r3(m.size)}/${m.weight ?? 400}"`;

/**
 * Lay out pre-measured lines as a centred block.
 * @returns [{ key, id, text, left, top, width, height, size, baseline, tokens:[{x,w,core,accent}] }]
 */
export function layoutBlock(ctx, lines, { cx = W / 2, cy = H / 2, align = "center", left: leftEdge = SAFE, gap = 0 } = {}) {
  const ms = lines.map((l) => ctx.M.get(l.key) ?? (() => { throw new Error(`text-fit: line ${l.key} was not measured`); })());
  const total = ms.reduce((s, m) => s + m.height, 0) + gap * (lines.length - 1);
  let top = cy - total / 2;
  return lines.map((l, i) => {
    const m = ms[i];
    // centred on what the line draws: a full-width "，" or "。" at its end (「 at its start) keeps half its box empty
    const left = align === "center" ? cx - (m.width + (m.blankL ?? 0) - (m.blankR ?? 0)) / 2 : leftEdge;
    if (m.tokens.length !== l.tokens.length) throw new Error(`text-fit: line ${l.key} measured ${m.tokens.length} tokens, laid out ${l.tokens.length}`);
    if (l.size != null && m.size != null && Math.abs(l.size - m.size) > 1e-6) throw new Error(`text-fit: line ${l.key} measured at ${m.size}px but laid out at ${l.size}px`);
    const toks = l.tokens.map((t, j) => ({ ...t, x: m.tokens[j].x, w: m.tokens[j].w, wFull: m.tokens[j].wFull }));
    // the accent is coloured exactly: a token partly inside an accent substring gets its accented characters coloured
    const parts = l.text != null ? accentParts(l.text, l.tokens, l.accent ?? []) : l.tokens.map(() => false);
    toks.forEach((t, j) => { t.accent = parts[j] === true; if (Array.isArray(parts[j])) t.accentParts = parts[j]; });
    // size and weight come from the measurement: the HTML must use the font the positions were measured with
    const out = { ...l, left, top, width: m.width, height: m.height, baseline: m.baseline, size: m.size ?? l.size, weight: m.weight ?? 400, tokens: toks, chars: m.chars, ...(align === "center" ? { cx } : {}) };
    top += m.height + gap;
    return out;
  });
}

/**
 * HTML for a laid-out line: container + absolutely placed token spans (initial = hidden). The font size and weight are
 * the ones the line was measured with (layoutBlock copies them from the measurement); passing a different `weight`
 * throws, because words placed at positions measured in another weight overlap or lose their spaces. Each token
 * carries its measured width (data-w) and, when a space follows it, the measured space width (data-sp), so QA can
 * compare the rendered words with the plan.
 */
export function lineHTML(line, id, { color, weight, extraClass = "", hidden = true } = {}) {
  const w = line.weight ?? 400;
  if (weight != null && +weight !== +w) throw new Error(`text-fit: line ${line.key ?? id} was measured at weight ${w} but would render at ${weight}; pass the weight to lineItem()`);
  const toks = line.tokens.map((t, j) => {
    if (t.img) return `<img id="${id}-t${j}" class="tok tok-img" src="${t.img.src}" style="left:${px(t.x)};top:${px(line.baseline - line.size * 0.78)};height:${px(line.size * 0.9)};${hidden ? "opacity:0;" : ""}" alt="">`;
    const sp = /\s$/.test(t.text) && t.wFull != null && j < line.tokens.length - 1 ? ` data-sp="${r3(Math.max(0, t.wFull - t.w))}"` : "";
    return `<span id="${id}-t${j}" class="tok" data-w="${r3(t.w)}"${sp} style="left:${px(t.x)};${hidden ? "opacity:0;" : ""}color:${color};">${tokenInner(t, `${id}-t${j}`, color)}</span>`;
  }).join("");
  return `<div id="${id}" class="tline ${extraClass}"${measuredAttr({ size: line.size, weight: w })}${line.cx != null ? ` data-cx="${r3(line.cx)}"` : ""} style="left:${px(line.left)};top:${px(line.top)};width:${px(line.width)};height:${px(line.height)};font-size:${px(line.size)};font-weight:${w};line-height:${px(line.height)};">${toks}</div>`;
}

/** A token's characters: the accented part of a partly accented token in its own span (`<id>-a<k>`), coloured apart. */
function tokenInner(t, id, color) {
  if (!t.accentParts) return esc(t.core);
  let out = "", at = 0; // accentParts are offsets into t.core
  t.accentParts.forEach(([a, b], k) => {
    out += esc(t.core.slice(at, a)) + `<span id="${id}-a${k}" class="acc" style="color:${color}">${esc(t.core.slice(a, b))}</span>`;
    at = b;
  });
  return out + esc(t.core.slice(at));
}

/**
 * The colour of a revealed token: ink, or the accent — and, for a token only partly accented, its accented characters
 * in the accent while the rest goes to ink.
 */
export function colourTween(anim, sel, tok, { pre, ink, accent, at, dur = WORD_IN, ease = "power1.out" }) {
  if (tok.img) return;
  anim.to(sel, "color", pre, tok.accent ? accent : ink, at, dur, ease);
  (tok.accentParts ?? []).forEach((_, k) => anim.to(`${sel}-a${k}`, "color", pre, accent, at, dur, ease));
}

/**
 * Word-by-word reveal that keeps each line centred.
 * Lines reveal in order; `centre:false` for left-aligned captions.
 * @returns time the last word finished
 */
export function wordReveal(anim, lines, ids, { at, stagger = STAGGER, pre, ink, accent, centre = true, blur = 6, dy = 12 }) {
  let t = at, end = at;
  lines.forEach((line, li) => {
    const id = ids[li];
    const shift = (k) => (line.width - (line.tokens[k].x + line.tokens[k].w)) / 2;
    line.tokens.forEach((tok, k) => {
      const sel = `#${id}-t${k}`;
      anim.to(sel, "opacity", 0, 1, t, WORD_IN, "power2.out");
      anim.to(sel, "y", dy, 0, t, WORD_IN, "power2.out");
      if (blur) anim.to(sel, "filter", `blur(${blur}px)`, "blur(0px)", t, WORD_IN, "power2.out");
      colourTween(anim, sel, tok, { pre, ink, accent, at: t });
      if (centre && k > 0) recentre(anim, `#${id}`, shift(k - 1), shift(k), t, k === line.tokens.length - 1, stagger);
      end = t + WORD_IN;
      t += stagger;
    });
  });
  return end;
}

/**
 * One segment of the line's recentring chain. Segments must not overlap, so each
 * lasts until the next word starts; the last one eases out over WORD_IN.
 */
export function recentre(anim, sel, from, to, at, last, stagger = STAGGER) {
  return last ? anim.to(sel, "x", from, to, at, WORD_IN, "power2.out") : anim.to(sel, "x", from, to, at, stagger, "none");
}

/** Static centring offset for a line whose first k words are visible (used by hero_word). */
export const centreShift = (line, k) => (line.width - (line.tokens[k].x + line.tokens[k].w)) / 2;

/** Background div for a shot. */
export function bgHTML(kind, ctx) {
  const { pal } = ctx;
  if (kind === "dark") return `<div class="bg" style="background:${pal.darkGradient}"></div>`;
  if (kind === "brand_gradient") return `<div class="bg" style="background:radial-gradient(ellipse 80% 70% at 30% 20%, ${pal.accentSoft} 0%, ${pal.canvas} 70%)"></div>`;
  if (kind === "none") return "";
  const d = pal.dot;
  return `<div class="bg" style="background-color:${pal.canvas};background-image:radial-gradient(circle, ${d.color} ${d.dot_px / 2}px, transparent ${d.dot_px / 2 + 0.5}px);background-size:${d.gap_px}px ${d.gap_px}px;background-position:${d.gap_px / 2}px ${d.gap_px / 2}px"></div>`;
}

/** Floating motion as finite back-and-forth segments up to `until` (no infinite repeat). */
export function float(anim, sel, { from, until, amp = 6, period = 2.6, phase = 0, prop = "y" }) {
  const half = period / 2;
  let t = from + phase * half, dir = 1, y0 = 0;
  if (t > from) { anim.to(sel, prop, 0, -amp, from, t - from, "sine.out"); y0 = -amp; }
  while (t + half <= until + 1e-6) {
    const y1 = dir > 0 ? amp : -amp;
    anim.to(sel, prop, y0, y1, t, half, "sine.inOut");
    y0 = y1; dir = -dir; t += half;
  }
}

/** Shot-relative beat → absolute seconds (interpolated between actual beats). */
export const at = (ctx, beat) => ctx.tb(beat);

/** Full-bleed landscape plate with the offline fallback (brand two-tone radial gradient). */
export function plateHTML(ctx, ref, id) {
  const src = ctx.asset(ref);
  const { pal } = ctx;
  const inner = src
    ? `<img src="${src}" style="width:100%;height:100%;object-fit:cover;display:block" alt="">`
    : `<div style="position:absolute;inset:0;background:radial-gradient(ellipse 85% 75% at 50% 38%, ${pal.plate.centre} 0%, ${pal.plate.edge} 100%)"></div>`;
  return `<div id="${id}" class="plate" style="position:absolute;inset:0;transform-origin:50% 50%">${inner}</div>`;
}

/** Text candidates for a title: one line, or two lines split at the space nearest the middle. */
export function splitCandidates(text) {
  const words = text.split(" ");
  if (words.length < 2) return [[text]];
  let best = 1, bestD = Infinity;
  for (let i = 1; i < words.length; i++) {
    const d = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
    if (d < bestD) { bestD = d; best = i; }
  }
  return [[text], [words.slice(0, best).join(" "), words.slice(best).join(" ")]];
}

/**
 * Measurement items for a title that may need two lines: one line at the normal size if it fits, else two lines,
 * which shrink together (down to `minScale`) when even they are too wide.
 */
export function titleItems(key, text, { maxWidth, minScale = 1, where, ...opts }) {
  const cands = splitCandidates(text);
  return cands.flatMap((cand, ci) => cand.map((t, li) => lineItem(`${key}:c${ci}:${li}`, t, {
    ...opts, ...(ci === cands.length - 1 ? { fit: { maxWidth, minScale, group: `${key}:c${ci}`, where, text } } : {}),
  })));
}
/** Pick the first candidate that fits `maxW` (the last one is fitted at measure time); throws if none fits. */
export function pickTitle(ctx, key, text, maxW) {
  const cands = splitCandidates(text);
  for (let ci = 0; ci < cands.length; ci++) {
    const ms = cands[ci].map((_, li) => ctx.M.get(`${key}:c${ci}:${li}`));
    if (ms.every((m) => m.width <= maxW + 0.5)) return cands[ci].map((t, li) => ({ key: `${key}:c${ci}:${li}`, text: t }));
  }
  throw new Error(`text-fit: "${text}" does not fit ${maxW}px even on two lines — shorten it`);
}

/**
 * A logo <img> sized by its ink (scripts/lib/logo.mjs logoInks: the box of its visible pixels), not by its file box:
 * the visible mark is `target` px tall whatever transparent margin the file has (enlarged at most 1.6×), and negative
 * margins make the layout see only the ink, so gaps and centring are measured from the visible mark.
 * @returns { style, boxW, boxH, inkW, inkH } (canvas px) or null without a ref
 */
export function logoBox(ctx, ref, target) {
  if (!ref) return null;
  const d = ctx.assetSize?.(ref);
  const aspect = d && d.h ? d.w / d.h : 1;
  const ink = ctx.logoInk?.(ref) ?? { x0: 0, y0: 0, x1: 1, y1: 1 };
  const inkHf = Math.max(ink.y1 - ink.y0, 1e-3);
  const boxH = Math.min(target / inkHf, target * 1.6), boxW = boxH * aspect;
  const m = [-ink.y0 * boxH, -(1 - ink.x1) * boxW, -(1 - ink.y1) * boxH, -ink.x0 * boxW].map((v) => `${r3(v)}px`).join(" ");
  return { style: `height:${r3(boxH)}px;width:${r3(boxW)}px;margin:${m}`, boxW, boxH, inkW: (ink.x1 - ink.x0) * boxW, inkH: inkHf * boxH };
}

/** Inline an SVG icon (lucide) with a given colour / size. */
export function iconSVG(ctx, ref, { size = 64, color = "#242424", stroke = 2 } = {}) {
  const raw = ctx.readText(ref);
  if (!raw) return "";
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/width="\d+"/, `width="${size}"`).replace(/height="\d+"/, `height="${size}"`)
    .replace(/stroke="currentColor"/g, `stroke="${color}"`).replace(/stroke-width="[\d.]+"/, `stroke-width="${stroke}"`);
}
