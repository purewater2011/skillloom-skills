#!/usr/bin/env node
// research.mjs <url> --out films/<slug>/research [--max-pages 6] [--locale zh-CN] — crawl a product site.
// Headless Chrome (the one HyperFrames renders with), temp profile, robots.txt respected, 1 page/s.
// Output: research.json (spec/research.schema.json), research.summary.md (short overview), copy.md (every copy
// fragment in full, plus elements, sections, images with their near copy, and brand files), screens/, brand/, images/.
// Language: --locale <bcp47> crawls the site as a browser set to that language (locale and Accept-Language); without
// it, research captures the site's own language (the start page is loaded as en-US first, and a page that declares
// another language is crawled in that one). The languages the site offers — hreflang alternates, a language switcher,
// a page that follows the browser language (a second load with a contrasting locale) — are listed in research.json
// and the summary, so a film in another language gets its own research run.
// Text: every visible text has a box. The copy collectors (headings, paragraphs, list items, buttons …) are followed
// by a sweep over all visible text nodes, so labels, badges, pills and tags become copy too (ui_label); a text that
// repeats keeps one id and lists the other places in more_lines_css. Line boxes are the visible ones only: each is
// clipped by every box that clips it (overflow, line-clamp, carousels, sr-only text), and a line less than half visible
// is not on screen. Elements: buttons, links, inputs (with their font, line height and padding), cards, and every
// other container whose edge shows (a fill that differs from what is behind it, a border, a shadow): painted.
// Brand: the accent is ranked by what the page renders (CTA buttons, links, the fold screenshot) before what its
// stylesheet merely declares, with the top three drawn to brand/accent-candidates.png; logos come from the header /
// home link and the site's icons (data: URIs decoded locally), og:image / twitter:image are social banners, never
// logos; the product name is the one independent sources agree on. Inline SVG logos are saved with the page's
// computed colours frozen in, an opaque bitmap logo the page shows with rounded corners is saved with those corners
// cut out (transparent PNG), every logo candidate is drawn as an image to measure how visible it is (a logo with its
// own plate is judged by its mark), and the top two get a white / ink silhouette for a canvas they do not read on.
// Sections are cropped to each heading's own block, so a crop never shows the top of the next section.
// Blocked / empty / blank sites → BLOCKED.md and exit code 2 (the agent must stop, never invent).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { browserPath } from "./lib/hf.mjs";
import { schemaErrors } from "./lib/schema.mjs";
import { imageSize } from "./lib/media-info.mjs";
import { parseArgs, writeJSON } from "./lib/util.mjs";
import { FREEZE_SVG, logoVisibility, maskPlan, visibilityScore } from "./lib/logo.mjs";
import { copyListMarkdown, summaryMarkdown } from "./lib/copy-list.mjs";
import {
  acceptLanguage, canBeTransparent, colorTokens, decodeDataUri, detectLanguage, foldColours, frameworkVar, hreflangLanguages, isBanner,
  langFamily, localeFor, logoBaseScore, lum, mergeLanguages, normLang, rankAccents, rankNames, registrableLabel, sniffImage, svgTextChars,
  switcherLanguages, toHex, typeFromMime, varWeight,
} from "./lib/brand.mjs";

const args = parseArgs();
const startUrl = args._[0];
if (!startUrl) { console.error("usage: research.mjs <url> --out <dir> [--max-pages 6] [--locale <bcp47, e.g. zh-CN>]"); process.exit(1); }
const OUT = args.out ?? "research";
const MAX_PAGES = Math.min(6, +(args["max-pages"] ?? 6));
const LOCALE_ARG = args.locale === undefined ? "" : normLang(args.locale === true ? "" : args.locale);
if (args.locale !== undefined && !LOCALE_ARG) { console.error("--locale needs a language tag, e.g. zh-CN, en-US, ja-JP"); process.exit(1); }
const UA_DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
const UA_MOBILE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const SEG_PX = 16000; // Chrome's screenshot height limit in device px
const MAX_PAGE_CSS = 24000;
const FOLD_CSS = 900; // the desktop viewport's height: "the first viewport"
const READS = 4.5; // a logo whose bulk reaches less contrast on a canvas gets a silhouette for it
for (const d of ["screens", "brand", "images"]) mkdirSync(join(OUT, d), { recursive: true });
const warnings = [];
const log = (...a) => console.log("  ", ...a);

function blocked(reason, detail = "") {
  writeFileSync(join(OUT, "BLOCKED.md"), `# Research blocked\n\n- URL: ${startUrl}\n- Reason: ${reason}\n${detail ? `- Detail: ${detail}\n` : ""}\nThe agent must stop and tell the user. Do not invent content. The user can provide screenshots and copy instead.\n`);
  console.error(`✗ BLOCKED: ${reason}`);
  process.exit(2);
}

// ---------- robots.txt ----------
async function robotsRules(origin) {
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { "user-agent": UA_DESKTOP }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const lines = (await res.text()).split(/\r?\n/);
    const rules = [];
    let applies = false;
    for (const raw of lines) {
      const l = raw.replace(/#.*/, "").trim();
      const m = /^(user-agent|disallow|allow)\s*:\s*(.*)$/i.exec(l);
      if (!m) continue;
      const [, k, v] = m;
      if (/user-agent/i.test(k)) applies = v === "*";
      else if (applies && v) rules.push({ allow: /allow/i.test(k) && !/disallow/i.test(k), path: v });
    }
    return rules;
  } catch { return []; }
}
const allowedBy = (rules, path) => {
  let best = null;
  for (const r of rules) if (path.startsWith(r.path.replace(/\*.*$/, "")) && (!best || r.path.length > best.path.length)) best = r;
  return !best || best.allow;
};

// ---------- page helpers ----------
/** Wait until the network has been quiet for `quiet` ms (at most `max` ms). */
async function settle(page, { max = 15000, quiet = 1500 } = {}) {
  let inflight = 0, last = Date.now();
  const on = () => { inflight++; last = Date.now(); }, off = () => { inflight = Math.max(0, inflight - 1); last = Date.now(); };
  page.on("request", on); page.on("requestfinished", off); page.on("requestfailed", off);
  const t0 = Date.now();
  while (Date.now() - t0 < max) { if (inflight === 0 && Date.now() - last > quiet) break; await page.waitForTimeout(250); }
  page.off("request", on); page.off("requestfinished", off); page.off("requestfailed", off);
}

async function dismissCookies(page) {
  for (const sel of ["button", "[role=button]", "a"]) {
    const loc = page.locator(sel).filter({ hasText: /^(accept( all)?|agree|allow all|got it|i agree|同意|接受|全部接受|我知道了)$/i });
    if (await loc.count().catch(() => 0)) { await loc.first().click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(500); return true; }
  }
  return false;
}

async function lazyScroll(page) {
  const h = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 30000));
  for (let y = 0; y < h; y += 600) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(80); }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => Promise.race([Promise.all([...document.images].map((i) => (i.complete ? null : i.decode().catch(() => null)))), new Promise((r) => setTimeout(r, 8000))]));
  await page.waitForTimeout(400);
}

async function shots(page, pid, kind, dpr, viewport) {
  const H = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
  const pageH = Math.min(H, MAX_PAGE_CSS);
  const foldPath = `screens/${pid}-${kind}-fold@${dpr}x.png`;
  await page.screenshot({ path: join(OUT, foldPath) });
  const fold = { path: foldPath, dpr, viewport_css: viewport, offset_css: [0, 0], size_px: [viewport[0] * dpr, viewport[1] * dpr] };
  const seg = Math.floor(SEG_PX / dpr);
  const full = [];
  for (let off = 0, i = 0; off < pageH; off += seg, i++) {
    const h = Math.min(seg, pageH - off);
    const path = `screens/${pid}-${kind}-full-${i}@${dpr}x.png`;
    await page.screenshot({ path: join(OUT, path), fullPage: true, clip: { x: 0, y: off, width: viewport[0], height: h } });
    full.push({ path, dpr, viewport_css: viewport, offset_css: [0, off], size_px: [viewport[0] * dpr, Math.round(h * dpr)] });
  }
  return { fold, full, height: H };
}

/** Whiteness check: decode to 32×18 grey and look at the spread. */
function blank(path) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-vf", "scale=32:18,format=gray", "-f", "rawvideo", "-"]);
  const v = [...raw];
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  return sd < 2;
}

/** The fold screenshot as rendered evidence: its accentable colours outside photos and videos (masks in CSS px). */
function screenshotColours(path, masks) {
  const W = 360, H = 225, k = W / 1440; // 4 CSS px per sample
  try {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-vf", `scale=${W}:${H}:flags=neighbor,format=rgb24`, "-f", "rawvideo", "-"]);
    return foldColours(raw, W, H, masks.map(([x, y, w, h]) => [Math.floor(x * k), Math.floor(y * k), Math.ceil(w * k), Math.ceil(h * k)]));
  } catch { return []; }
}

// Page side. Copy, elements (with the page header and footer), text line boxes, section blocks, images with the copy
// next to them, logo candidates (with the rounded corners the page gives them), icons, social images, name signals,
// colour evidence and language signals. No template literals or backticks below: this is one String.raw.
const EXTRACT = String.raw`(() => {
  const freezeSvg = ${FREEZE_SVG};
  const colorTokens = ${colorTokens};
  const FOLD = ${FOLD_CSS}, W = innerWidth;
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  const r1 = (n) => Math.round(n * 10) / 10;
  const CS = new Map();
  const cs = (el) => { let s = CS.get(el); if (!s) { s = getComputedStyle(el); CS.set(el, s); } return s; };
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left + scrollX, right: r.right + scrollX, w: r.width, h: r.height }; };
  const sel = (el) => { const p = []; for (let e = el; e && e.nodeType === 1 && p.length < 4; e = e.parentElement) { let s = e.tagName.toLowerCase(); if (e.id && /^[a-zA-Z][\w-]*$/.test(e.id)) { p.unshift(s + "#" + e.id); break; } const c = [...e.classList].filter((x) => /^[a-zA-Z][\w-]{1,30}$/.test(x)).slice(0, 2); if (c.length) s += "." + c.join("."); p.unshift(s); } return p.join(" > "); };
  const clean = (t) => (t || "").replace(/\s+/g, " ").trim();
  // any CSS colour (rgb, hsl, oklch, color() …) → [r, g, b, alpha 0..1] in sRGB, through a 1×1 canvas
  const cvs = document.createElement("canvas"); cvs.width = cvs.height = 1;
  const g2 = cvs.getContext("2d", { willReadFrequently: true });
  const RGBA = new Map();
  const rgba = (css) => {
    const key = String(css);
    if (RGBA.has(key)) return RGBA.get(key);
    let v = null;
    if (css && !/^(none|transparent|currentcolor|inherit|initial|unset)$/i.test(key.trim())) {
      g2.fillStyle = "rgba(1, 2, 3, 0)";
      const before = g2.fillStyle;
      g2.fillStyle = css;
      if (g2.fillStyle !== before) {
        g2.clearRect(0, 0, 1, 1);
        g2.fillRect(0, 0, 1, 1);
        const d = g2.getImageData(0, 0, 1, 1).data;
        v = [d[0], d[1], d[2], Math.round((d[3] / 255) * 100) / 100];
      }
    }
    RGBA.set(key, v);
    return v;
  };
  const alphaOf = (c) => (/^transparent$/i.test(String(c).trim()) ? 0 : (rgba(c) || [0, 0, 0, 1])[3]);

  // ---- what is visible. Boxes { l, t, r, b } in document CSS px. A box is clipped by the overflow of its containing
  // blocks (an absolutely positioned box only by its positioned ancestor's and above, a fixed one only inside a
  // transformed ancestor) and by its own clip / clip-path (sr-only patterns)
  const docEl = document.documentElement;
  const ROOT = { l: 0, t: 0, r: Math.max(docEl.scrollWidth, W), b: Math.max(docEl.scrollHeight, innerHeight) };
  const meet = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const docBox = (r) => ({ l: r.left + scrollX, t: r.top + scrollY, r: r.right + scrollX, b: r.bottom + scrollY });
  const holdsFixed = (s) => s.transform !== "none" || s.perspective !== "none" || s.filter !== "none" || (s.backdropFilter && s.backdropFilter !== "none") || /paint|layout|strict|content/.test(s.contain || "") || /transform|perspective|filter/.test(s.willChange || "") || (s.containerType && s.containerType !== "normal");
  const cbOf = (el) => {
    const pos = cs(el).position;
    if (pos === "fixed") { for (let a = el.parentElement; a; a = a.parentElement) if (holdsFixed(cs(a))) return a; return null; }
    if (pos === "absolute") { for (let a = el.parentElement; a; a = a.parentElement) { const s = cs(a); if (s.position !== "static" || holdsFixed(s)) return a; } return null; }
    return el.parentElement;
  };
  const pct = (x, d) => (/%$/.test(String(x)) ? (parseFloat(x) / 100) * d : parseFloat(x) || 0);
  const selfClip = (el, b) => {
    const s = cs(el);
    let c = null;
    const m = (s.position === "absolute" || s.position === "fixed") && /^rect\(([^)]*)\)$/.exec(s.clip || "");
    if (m) { const v = m[1].split(/[\s,]+/); const n = (x, d) => (x === "auto" ? d : parseFloat(x) || 0); c = { l: b.l + n(v[3], 0), t: b.t + n(v[0], 0), r: b.l + n(v[1], b.r - b.l), b: b.t + n(v[2], b.b - b.t) }; }
    const m2 = /^inset\(([^)]*)\)/.exec(s.clipPath || "");
    if (m2) {
      const v = m2[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
      const w = b.r - b.l, h = b.b - b.t;
      const ins = { t: pct(v[0], h), r: pct(v[1] || v[0], w), b: pct(v[2] || v[0], h), l: pct(v[3] || v[1] || v[0], w) };
      const q = { l: b.l + ins.l, t: b.t + ins.t, r: b.r - ins.r, b: b.b - ins.b };
      c = c ? meet(c, q) : q;
    }
    return c;
  };
  const OUTER = new Map(), INNER = new Map();
  const outerClip = (el) => {
    if (OUTER.has(el)) return OUTER.get(el);
    const cb = cbOf(el);
    let c = cb && cb !== docEl && cb !== document.body ? innerClip(cb) : ROOT;
    const own = selfClip(el, docBox(el.getBoundingClientRect()));
    if (own) c = meet(c, own);
    OUTER.set(el, c);
    return c;
  };
  const innerClip = (el) => {
    if (INNER.has(el)) return INNER.get(el);
    let c = outerClip(el);
    const s = cs(el);
    if (el !== docEl && el !== document.body && !/^(inline|contents)$/.test(s.display) && (s.overflowX !== "visible" || s.overflowY !== "visible")) {
      const b = docBox(el.getBoundingClientRect());
      const p = { l: b.l + (parseFloat(s.borderLeftWidth) || 0), t: b.t + (parseFloat(s.borderTopWidth) || 0), r: b.r - (parseFloat(s.borderRightWidth) || 0), b: b.b - (parseFloat(s.borderBottomWidth) || 0) };
      if (s.overflowX !== "visible") c = { l: Math.max(c.l, p.l), t: c.t, r: Math.min(c.r, p.r), b: c.b };
      if (s.overflowY !== "visible") c = { l: c.l, t: Math.max(c.t, p.t), r: c.r, b: Math.min(c.b, p.b) };
    }
    INNER.set(el, c);
    return c;
  };
  const visBox = (el) => meet(docBox(el.getBoundingClientRect()), outerClip(el));
  const OPA = new Map();
  const opa = (el) => { if (!el || el.nodeType !== 1) return 1; if (OPA.has(el)) return OPA.get(el); const v = (+cs(el).opacity) * opa(el.parentElement); OPA.set(el, v); return v; };
  // laid out (it may still be clipped away or faded out with an ancestor, e.g. a reveal-on-scroll section that the
  // full-page screenshot shows empty): what the copy collectors take, so such copy stays citable but gets no box
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return r.width > 2 && r.height > 2 && s.visibility === "visible" && s.display !== "none" && +s.opacity > 0.05; };
  // and on screen: not faded out with an ancestor, and more than 2 px of it survive the clipping
  const vis = (el) => { if (!shown(el) || opa(el) <= 0.05) return false; const b = visBox(el); return b.r - b.l > 2 && b.b - b.t > 2; };
  const rect = (el) => { const b = visBox(el); return [b.l, b.t, Math.max(0, b.r - b.l), Math.max(0, b.b - b.t)].map(r1); };
  // text in this element paints: visible, not faded out, not transparent (gradient text clipped to the glyphs and
  // outlined text do paint)
  const INK = new Map();
  const inks = (el) => {
    if (INK.has(el)) return INK.get(el);
    const s = cs(el);
    let ok = s.visibility === "visible" && opa(el) > 0.05;
    if (ok && alphaOf(s.webkitTextFillColor || s.color) === 0) {
      ok = parseFloat(s.webkitTextStrokeWidth) > 0 && alphaOf(s.webkitTextStrokeColor) > 0;
      for (let a = el; !ok && a && a.nodeType === 1; a = a.parentElement) { const t = cs(a); if (/text/.test((t.backgroundClip || "") + " " + (t.webkitBackgroundClip || "")) && (t.backgroundImage !== "none" || alphaOf(t.backgroundColor) > 0)) ok = true; }
    }
    INK.set(el, ok);
    return ok;
  };
  const SKIP_TEXT = "script, style, noscript, template, textarea, select, option, datalist, svg, math, iframe, object, canvas, video, audio";
  // the visible line boxes of text in document CSS px: Range rects of the element's text nodes (or just nodes),
  // clipped by every box that clips them, merged per line; a line less than half visible (or under 2 px wide) is not
  // on screen. font: the font size of the first visible text
  const textLines = (el, max, nodes) => {
    const rects = [];
    let font = null;
    const list = nodes ? nodes.slice() : [];
    if (!nodes) { const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(), k = 0; n && k < 400; n = tw.nextNode(), k++) list.push(n); }
    const range = document.createRange();
    for (const n of list) {
      const p = n.parentElement;
      if (!n.nodeValue.trim() || !p || !inks(p) || p.closest(SKIP_TEXT)) continue;
      const clip = innerClip(p);
      range.selectNodeContents(n);
      let any = false;
      for (const r of range.getClientRects()) {
        if (r.width <= 1 || r.height <= 3) continue;
        const b = meet(docBox(r), clip);
        if (b.b - b.t < 0.5 * r.height || b.r - b.l < 2) continue;
        rects.push([b.l, b.t, b.r, b.b]);
        any = true;
      }
      if (any && font === null) font = parseFloat(cs(p).fontSize) || null;
    }
    rects.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const out = [];
    for (const r of rects) {
      const l = out.find((o) => Math.min(o[3], r[3]) - Math.max(o[1], r[1]) > 0.5 * Math.min(o[3] - o[1], r[3] - r[1]));
      if (l) { l[0] = Math.min(l[0], r[0]); l[1] = Math.min(l[1], r[1]); l[2] = Math.max(l[2], r[2]); l[3] = Math.max(l[3], r[3]); }
      else out.push(r.slice());
    }
    return { lines: out.slice(0, max || 12).map((q) => [Math.max(0, q[0]), Math.max(0, q[1]), q[2] - q[0], q[3] - q[1]].map(r1)), font };
  };
  const hull = (ls) => { const x0 = Math.min(...ls.map((l) => l[0])), y0 = Math.min(...ls.map((l) => l[1])); return [x0, y0, Math.max(...ls.map((l) => l[0] + l[2])) - x0, Math.max(...ls.map((l) => l[1] + l[3])) - y0].map(r1); };

  // ---- copy. One item per kind and text; a text seen again keeps its id and records the other place's line boxes
  // (more_lines_css). held[i]: what item i stands for (elements, or the text node of a label that is just one text
  // node in a larger box), so a nested repeat is not counted twice
  const copy = [], seen = new Map(), byText = new Map(), elIdx = new Map(), textBoxes = [], held = [], coveredNodes = new Set();
  const dedupe = (t) => { const h = t.length / 2; return t.length % 2 === 1 && t.slice(0, Math.floor(h)) === t.slice(Math.ceil(h)) ? t.slice(0, Math.floor(h)) : t; };
  const mark = (i, el, nodes) => { if (nodes) for (const n of nodes) { held[i].push(n); coveredNodes.add(n); } else { held[i].push(el); if (!elIdx.has(el)) elIdx.set(el, i); } };
  // text line boxes for the section crops, owned by the element that holds the text
  const boxes = (el, ls, nodes) => { const own = nodes ? nodes[0].parentElement : el; for (const l of ls) textBoxes.push({ el: own, top: l[1], bottom: l[1] + l[3], left: l[0], right: l[0] + l[2] }); };
  const place = (i, el, nodes) => {
    const item = copy[i];
    const t = textLines(el, 12, nodes);
    item.selector = sel(el);
    mark(i, el, nodes);
    const font = t.font || parseFloat(cs(el).fontSize);
    if (font) item.font_px = r1(font);
    if (!t.lines.length) return;
    item.rect_css = nodes ? hull(t.lines) : rect(el);
    item.lines_css = t.lines;
    boxes(el, t.lines, nodes);
  };
  const repeat = (i, el, nodes) => {
    const what = nodes ? nodes[0] : el;
    if (held[i].some((h) => h === what || h.contains(what) || what.contains(h))) { if (nodes) coveredNodes.add(what); else if (!elIdx.has(el)) elIdx.set(el, i); return; }
    if (!copy[i].lines_css) { held[i].length = 0; place(i, el, nodes); return; } // the first had nothing on screen: this one is the box
    const t = textLines(el, 12, nodes);
    mark(i, el, nodes);
    if (!t.lines.length) return;
    copy[i].more_lines_css = (copy[i].more_lines_css || []).concat(t.lines).slice(0, 24);
    boxes(el, t.lines, nodes);
  };
  const add = (kind, text, el, nodes) => {
    text = dedupe(clean(text));
    if (!text || text.length > 600) return -1;
    const key = kind + "|" + text;
    const known = seen.has(key) ? seen.get(key) : kind === "ui_label" && byText.has(text) ? byText.get(text) : -1;
    if (known >= 0) { if (el) repeat(known, el, nodes); return known; }
    const i = copy.length;
    seen.set(key, i);
    if (!/^(title|meta)$/.test(kind) && !byText.has(text)) byText.set(text, i);
    copy.push({ kind, text });
    held.push([]);
    if (el) place(i, el, nodes);
    return i;
  };
  add("title", document.title);
  const meta = (n) => document.querySelector('meta[name="' + n + '"],meta[property="' + n + '"]')?.content;
  add("meta", meta("description")); add("meta", meta("og:title")); add("meta", meta("og:description"));
  const inNav = (el) => !!el.closest("nav,header [role=navigation]");
  for (const el of document.querySelectorAll("h1,h2,h3")) if (shown(el)) add(el.tagName.toLowerCase(), el.innerText, el);
  for (const el of document.querySelectorAll("p")) if (shown(el) && clean(el.innerText).length >= 12) add("p", el.innerText, el);
  for (const el of document.querySelectorAll("li")) if (shown(el) && !inNav(el) && clean(el.innerText).length >= 3 && clean(el.innerText).length <= 200 && !el.querySelector("li,p,h2,h3")) add("li", el.innerText, el);
  for (const el of document.querySelectorAll("button,a[role=button],a[class*=button],a[class*=btn]")) if (shown(el) && clean(el.innerText).length <= 40) add("button", el.innerText, el);
  for (const el of document.querySelectorAll("nav a, header a")) if (shown(el) && clean(el.innerText).length <= 30) add("nav", el.innerText, el);
  for (const el of document.querySelectorAll("blockquote,q,figure figcaption")) if (shown(el)) add("quote", el.innerText, el);
  let ui = 0;
  for (const el of document.querySelectorAll("span,div,td,label,small,strong")) {
    if (ui > 150 || !shown(el) || el.children.length || inNav(el)) continue;
    const t = clean(el.innerText);
    if (t.length >= 3 && t.length <= 120) { const before = copy.length; add("ui_text", t, el); if (copy.length > before) ui++; }
  }
  // short price / percentage groups split over inline pieces ("$1.6 <span>from</span>", "¥ | 0.04 | / image"): the
  // pieces alone are too short or not leaves, so the numbers would never reach the copy list
  let money = 0;
  for (const el of document.querySelectorAll("p, div, span, strong, b, dd, td, small, label")) {
    if (money >= 60) break;
    if (!el.children.length || [...el.children].some((c) => c.children.length) || !shown(el) || inNav(el)) continue;
    const t = clean(el.innerText);
    if (t.length < 2 || t.length > 40 || !/(?:US\$|[$€£¥₹₩])\s?\d|\d\s?(?:%|USD|EUR|元)|\d\s*(?:\/|per)\s*(?:mo|month|year|yr|image|user|seat|token|request)/i.test(t)) continue;
    const before = copy.length; add("ui_text", t, el); if (copy.length > before) money++;
  }
  // ---- every other visible text: labels, badges, pills, tags, small headings, short lines (ui_label). A text node
  // no recorded element holds becomes the box around it: out of inline wrappers that hold nothing else, up to the
  // first box (a pill, a badge, a heading); a run of inline text there (a sentence with a link) is one label, while
  // a text next to blocks of their own, or around copy already recorded, is a label on its own
  const wrapper = (el) => /^(inline|contents)$/.test(cs(el).display);
  const inlineLevel = (el) => /^(inline|contents)/.test(cs(el).display);
  const onlyText = (el, t) => {
    let s = "";
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (n.parentElement && n.parentElement !== el && n.parentElement.closest(SKIP_TEXT)) continue;
      s += n.nodeValue;
      if (s.length > t.length * 2 + 40) return false;
    }
    return clean(s) === t;
  };
  const mixed = (el) => {
    let k = 0;
    for (const d of el.querySelectorAll("*")) {
      if (++k > 300 || elIdx.has(d)) return true;
      if (d.namespaceURI === HTML_NS && !inlineLevel(d) && clean(d.textContent)) return true;
    }
    return false;
  };
  const covered = (n) => { if (coveredNodes.has(n)) return true; for (let a = n.parentElement; a; a = a.parentElement) if (elIdx.has(a)) return true; return false; };
  let labels = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(), k = 0; n && labels < 600 && k < 40000; n = walker.nextNode(), k++) {
    const t = clean(n.nodeValue);
    if (!t || !/[\p{L}\p{N}]/u.test(t)) continue;
    const p = n.parentElement;
    if (!p || p.namespaceURI !== HTML_NS || p.closest(SKIP_TEXT) || covered(n) || !inks(p)) continue;
    if (!textLines(p, 1, [n]).lines.length) continue; // not on screen
    let host = p;
    while (wrapper(host) && host.parentElement && host.parentElement !== document.body && onlyText(host.parentElement, t)) host = host.parentElement;
    let nodes = null, text = t;
    if (!onlyText(host, t)) {
      if (mixed(host) || clean(host.innerText).length > 600) { nodes = [n]; const tt = cs(p).textTransform; text = tt === "uppercase" ? t.toUpperCase() : tt === "lowercase" ? t.toLowerCase() : t; }
      else text = host.innerText;
    } else text = host.innerText || t;
    const before = copy.length;
    add("ui_label", text, host, nodes);
    if (copy.length > before) labels++;
  }

  // ---- page chrome: the header bar (a <header>, or a fixed / sticky bar at the top) and the footer
  const wide = (el) => el.getBoundingClientRect().width >= W * 0.6;
  let pageHeader = null;
  for (const el of document.querySelectorAll("header, [role=banner]")) {
    if (!shown(el) || !wide(el)) continue;
    const b = box(el);
    if (b.top > 150) continue;
    if (b.h > 260) { // a tall <header> that also holds the hero: its bar at the top
      const bar = [...el.querySelectorAll("nav, div")].find((n) => shown(n) && wide(n) && box(n).top <= b.top + 24 && box(n).h >= 30 && box(n).h <= 200 && n.querySelector("a"));
      if (bar) { pageHeader = bar; break; }
      continue;
    }
    pageHeader = el; break;
  }
  if (!pageHeader) {
    pageHeader = [...document.querySelectorAll("body > *, body > * > *, body > * > * > *, nav")].find((el) => {
      if (!shown(el) || !wide(el) || !el.querySelector("a")) return false;
      const b = box(el), pos = cs(el).position;
      return b.top <= 10 && b.h >= 30 && b.h <= 200 && (pos === "fixed" || pos === "sticky" || el.tagName === "NAV");
    }) || null;
  }
  const footers = [...document.querySelectorAll("footer, [role=contentinfo]")].filter((el) => shown(el) && wide(el)).sort((a, b) => box(b).bottom - box(a).bottom);
  let pageFooter = footers[0] || null;
  while (pageFooter && footers.some((f) => f !== pageFooter && f.contains(pageFooter))) pageFooter = footers.find((f) => f !== pageFooter && f.contains(pageFooter));

  // ---- elements. painted: the box's edge shows — a fill that differs from what is behind it, a visible border, a
  // shadow, a background image, or an image / video / canvas. Inputs, buttons and links carry their font size, line
  // height and padding (typed text is placed inside a field with them)
  const over = (top, under) => [0, 1, 2].map((k) => top[k] * top[3] + under[k] * (1 - top[3])).concat(1);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const SURF = new Map();
  const surface = (el) => { // the colour an element's area shows: its fill over what is behind it (white canvas at the root)
    if (!el || el.nodeType !== 1) return [255, 255, 255, 1];
    if (SURF.has(el)) return SURF.get(el);
    const f = rgba(cs(el).backgroundColor);
    const fill = f && f[3] > 0 ? f : null;
    const v = fill && fill[3] >= 0.99 ? fill : fill ? over(fill, surface(el.parentElement)) : surface(el.parentElement);
    SURF.set(el, v);
    return v;
  };
  const paints = (el) => {
    if (/^(IMG|VIDEO|CANVAS)$/.test(el.tagName)) return true;
    const s = cs(el);
    if (s.boxShadow && s.boxShadow !== "none") return true;
    if (s.backgroundImage && s.backgroundImage !== "none") return true;
    const back = surface(el.parentElement);
    const bg = rgba(s.backgroundColor);
    if (bg && bg[3] > 0.1 && dist(over(bg, back), back) > 12) return true;
    for (const x of ["Top", "Right", "Bottom", "Left"]) {
      if (!(parseFloat(s["border" + x + "Width"]) >= 1) || /^(none|hidden)$/.test(s["border" + x + "Style"])) continue;
      const c = rgba(s["border" + x + "Color"]);
      if (c && c[3] > 0.1 && dist(over(c, back), back) > 12) return true;
    }
    return false;
  };
  const metrics = (el) => {
    const s = cs(el), f = parseFloat(s.fontSize) || 16;
    const lh = s.lineHeight === "normal" ? 1.2 * f : /px$/.test(s.lineHeight) ? parseFloat(s.lineHeight) : (parseFloat(s.lineHeight) || 1.2) * f;
    return { font_px: r1(f), line_px: r1(lh), pad_css: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((v) => r1(parseFloat(v) || 0)) };
  };
  const elements = [], elEls = [];
  const pushEl = (role, el, withLines) => {
    if (elements.length >= 250 || !vis(el)) return;
    const t = withLines ? textLines(el, 12) : { lines: [] };
    const e = { role, text: clean(el.innerText || el.getAttribute("aria-label") || el.placeholder || el.alt || "").slice(0, 120), selector: sel(el), rect_css: rect(el), lines_css: t.lines.length ? t.lines : undefined };
    if (paints(el)) e.painted = true;
    if (/^(input|button|link|nav)$/.test(role)) Object.assign(e, metrics(el));
    elements.push(e); elEls.push(el);
  };
  if (pageHeader) pushEl("header", pageHeader);
  if (pageFooter) pushEl("footer", pageFooter);
  document.querySelectorAll("button,[role=button]").forEach((e) => pushEl("button", e, true));
  document.querySelectorAll("input:not([type=hidden]),textarea").forEach((e) => pushEl("input", e));
  document.querySelectorAll("nav a").forEach((e) => pushEl("nav", e, true));
  document.querySelectorAll("a").forEach((e) => { if (!e.closest("nav")) pushEl("link", e, true); });
  document.querySelectorAll("[class*=card],[class*=Card],article").forEach((e) => { const r = e.getBoundingClientRect(); if (r.width > 200 && r.height > 120) pushEl("card", e); });
  document.querySelectorAll("img,video").forEach((e) => { const r = e.getBoundingClientRect(); if (r.width > 240 && r.height > 160) pushEl(e.tagName === "VIDEO" ? "video" : "image", e); });
  // every other container that paints its edge, at least 120×60 and narrower than the page (class names do not matter:
  // utility-class sites have no "card" anywhere)
  const near = (a, b) => Math.abs(a[0] - b[0]) <= 2 && Math.abs(a[1] - b[1]) <= 2 && Math.abs(a[2] - b[2]) <= 2 && Math.abs(a[3] - b[3]) <= 2;
  let cards = 0, scanned = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (cards >= 120 || ++scanned > 30000) break;
    if (el.namespaceURI !== HTML_NS || /^(MAIN|IMG|VIDEO|CANVAS|IFRAME|PICTURE|INPUT|TEXTAREA|SELECT|BUTTON|OPTION|SCRIPT|STYLE|NOSCRIPT|TEMPLATE|BR|HR)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 60 || r.width >= W * 0.9) continue;
    if (/^(inline|contents|none)$/.test(cs(el).display) || !paints(el) || !vis(el)) continue;
    const rc = rect(el);
    if (rc[2] < 120 || rc[3] < 60) continue;
    const same = elements.find((e) => near(e.rect_css, rc));
    if (same) { same.painted = true; continue; }
    elements.push({ role: "card", text: clean(el.innerText).slice(0, 120), selector: sel(el), rect_css: rc, painted: true }); elEls.push(el);
    cards++;
  }

  // ---- sections: each visible h1/h2's own block — its highest ancestor holding no other such heading (not html,
  // body, main, nor anything holding the page header / footer); crops follow those blocks' real edges
  const H = [...document.querySelectorAll("h1, h2")].filter((h) => vis(h) && !(pageHeader && pageHeader.contains(h)) && !(pageFooter && pageFooter.contains(h)) && !h.closest("nav, dialog, [role=dialog], [aria-modal=true]"));
  const stopAt = (p) => p === document.body || p === document.documentElement || p.tagName === "MAIN" || (pageHeader && p.contains(pageHeader)) || (pageFooter && p.contains(pageFooter));
  const blocks = H.map((h) => {
    let el = h, best = null;
    while (el.parentElement && !stopAt(el.parentElement)) {
      const p = el.parentElement;
      if (H.some((o) => o !== h && p.contains(o))) break;
      if (p.getBoundingClientRect().height >= 1) best = p;
      el = p;
    }
    return { h, c: best, hb: box(h), cb: best ? box(best) : null };
  });
  const media = [...document.querySelectorAll("img, video, canvas, svg, iframe")].filter((e) => { const r = e.getBoundingClientRect(); return r.width * r.height > 2500 && shown(e) && !(e.tagName.toLowerCase() === "svg" && e.parentElement && e.parentElement.closest("svg")); }).map((e) => Object.assign({ el: e }, box(e)));
  const pageH = document.documentElement.scrollHeight;
  const footTop = pageFooter ? box(pageFooter).top : Infinity;
  const headBottom = pageHeader ? box(pageHeader).bottom : 0;
  const sections = [];
  blocks.forEach((s, i) => {
    let top, bottom;
    if (s.cb) { top = s.cb.top; bottom = s.cb.bottom; }
    else {
      // flat markup: from the heading down to the block in front of the next heading (an eyebrow label just above
      // the next heading belongs to the next section)
      top = s.hb.top - 24;
      const next = blocks.slice(i + 1).find((x) => x.hb.top > s.hb.bottom);
      let nextTop = next ? Math.min(next.hb.top, next.cb ? next.cb.top : Infinity) : s.hb.top + 900;
      if (next) for (let p = next.h.previousElementSibling; p && shown(p) && clean(p.innerText).length <= 40 && next.hb.top - box(p).top < 120; p = p.previousElementSibling) nextTop = Math.min(nextTop, box(p).top);
      bottom = nextTop - 8;
    }
    const own = (el) => (s.c ? s.c.contains(el) : el === s.h || s.h.contains(el));
    // side by side (a hero's text next to a column of cards): grow the range over what its edges would cut through
    // in the other columns — never over anything stacked above or below the block (the next section)
    const ob = s.cb || s.hb;
    const beside = (f) => f.right <= ob.left + 1 || f.left >= ob.right - 1;
    const foreign = [
      ...blocks.filter((x, j) => j !== i).map((x) => x.cb || x.hb),
      ...media.filter((m) => !own(m.el)),
      ...textBoxes.filter((t) => !own(t.el)),
    ].filter(beside);
    for (let round = 0; round < 4; round++) {
      let moved = false;
      for (const f of foreign) {
        if (f.top < top - 1 && f.bottom > top + 1 && top - f.top <= 240) { top = f.top; moved = true; }
        if (f.top < bottom - 1 && f.bottom > bottom + 1 && f.bottom - bottom <= 240) { bottom = f.bottom; moved = true; }
      }
      if (!moved) break;
    }
    // a little air around a card-like block (its border), inside the full-width band that holds it and at most half
    // the gap to the content above / below it; full-width blocks are bands themselves and keep their own edges
    let band = null;
    if (s.c && ob.right - ob.left < W * 0.9) for (let a = s.c.parentElement; a && !stopAt(a); a = a.parentElement) if (a.getBoundingClientRect().width >= W * 0.9) band = box(a); // the outermost one
    if (band) {
      const stacked = [
        ...blocks.filter((x, j) => j !== i).map((x) => x.cb || x.hb),
        ...media.filter((m) => !own(m.el)),
        ...textBoxes.filter((t) => !own(t.el)),
      ].filter((f) => !beside(f));
      top -= Math.max(0, Math.min(16, top - band.top, ...stacked.filter((f) => f.bottom <= top + 1).map((f) => (top - f.bottom) / 2)));
      bottom += Math.max(0, Math.min(16, band.bottom - bottom, ...stacked.filter((f) => f.top >= bottom - 1).map((f) => (f.top - bottom) / 2)));
    }
    if (top < headBottom && s.hb.top >= headBottom) top = headBottom; // not the nav bar
    if (s.hb.top < footTop) bottom = Math.min(bottom, footTop); // never the footer
    if (s.hb.bottom > top + 1400) top = Math.max(top, s.hb.top - 200);
    if (bottom - top > 1400) {
      // cap at 1400 px, cutting where a child block ends and no text line or image runs across
      const root = s.c || s.h.parentElement || document.body;
      const limit = top + 1400, from = Math.max(top + 300, s.hb.bottom + 40);
      const blockers = [...textBoxes.filter((t) => root.contains(t.el)), ...media.filter((m) => root.contains(m.el))];
      const ok = (y) => !blockers.some((b) => b.top < y - 1 && b.bottom > y + 1);
      let best = null, n = 0;
      for (const e of root.querySelectorAll("*")) {
        if (++n > 4000) break;
        const y = e.getBoundingClientRect().bottom + scrollY;
        if (y > from && y <= limit && (best === null || y > best) && ok(y)) best = y;
      }
      bottom = best === null ? limit : best;
    }
    top = Math.max(0, Math.ceil(top)); bottom = Math.min(Math.floor(bottom), pageH); // inside the edges: never a pixel of the neighbour
    if (bottom - top < 120) return;
    if (sections.some((o) => Math.min(o.bottom, bottom) - Math.max(o.top, top) >= 0.9 * (bottom - top))) return; // the same band again
    sections.push({ text: clean(s.h.innerText), copy: elIdx.has(s.h) ? elIdx.get(s.h) : null, top, bottom });
  });

  // ---- logo candidates: the header / home link (inline svg, img, a CSS background), then the site's icons. An img
  // the page rounds (border-radius, a clip-path circle / inset, a wrapper that clips with rounded corners) carries
  // that shape, so an opaque bitmap can be saved the way the page shows it
  const topLeft = (el) => { const r = el.getBoundingClientRect(); return r.top + scrollY <= 160 && r.left < W * 0.5; };
  const isHome = (a) => { try { const u = new URL(a.getAttribute("href"), location.href); return u.origin === location.origin && !u.hash && (u.pathname === "/" || u.pathname === location.pathname || /^\/(?:index\.html?|home)\/?$/i.test(u.pathname)); } catch (e) { return false; } };
  const homeLinks = [...document.querySelectorAll("a[href]")].filter((a) => isHome(a) && shown(a) && topLeft(a)).slice(0, 4);
  const roots = [...new Set([pageHeader, ...homeLinks].filter(Boolean))];
  if (!roots.length) roots.push(document.body); // no header: the top-left corner of the page
  const labelsOf = (el) => { const a = el.closest("a"); return [el.getAttribute("alt"), el.getAttribute("aria-label"), el.getAttribute("title"), el.tagName.toLowerCase() === "svg" ? (el.querySelector("title") || {}).textContent : null, a && a.getAttribute("aria-label"), a && a.getAttribute("title")].map(clean).filter(Boolean).slice(0, 4); };
  const radiiOf = (s, w, h) => ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"].map((k) => { const v = String(s[k] || "0").trim().split(/\s+/); return [pct(v[0], w), pct(v[1] || v[0], h)]; });
  const rounded = (rr) => rr.some(([x, y]) => x > 0.5 && y > 0.5);
  const at = (v, w, h) => { const word = { left: "0%", top: "0%", center: "50%", right: "100%", bottom: "100%" }; const p = String(v || "50% 50%").trim().split(/\s+/).map((x) => word[x] || x); return [pct(p[0] || "50%", w), pct(p[1] || "50%", h)]; };
  const clipShape = (cp, w, h) => {
    let m = /^circle\((.*?)(?:\s*at\s+(.*))?\)$/.exec(cp || "");
    if (m) {
      const [cx, cy] = at(m[2], w, h), k = (m[1] || "").trim();
      const r = !k || k === "closest-side" ? Math.min(cx, w - cx, cy, h - cy) : k === "farthest-side" ? Math.max(cx, w - cx, cy, h - cy) : pct(k, Math.hypot(w, h) / Math.SQRT2);
      return r > 0 ? { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radii: [[r, r], [r, r], [r, r], [r, r]] } : null;
    }
    m = /^ellipse\((.*?)(?:\s*at\s+(.*))?\)$/.exec(cp || "");
    if (m) {
      const [cx, cy] = at(m[2], w, h), k = (m[1] || "").trim().split(/\s+/);
      const side = (v, c, d) => (!v || v === "closest-side" ? Math.min(c, d - c) : v === "farthest-side" ? Math.max(c, d - c) : pct(v, d));
      const rx = side(k[0], cx, w), ry = side(k[1], cy, h);
      return rx > 0 && ry > 0 ? { x: cx - rx, y: cy - ry, w: 2 * rx, h: 2 * ry, radii: [[rx, ry], [rx, ry], [rx, ry], [rx, ry]] } : null;
    }
    m = /^inset\((.*)\)$/.exec(cp || "");
    if (m) {
      const parts = m[1].split(/\s+round\s+/), v = parts[0].trim().split(/\s+/);
      const t = pct(v[0], h), r = pct(v[1] || v[0], w), b = pct(v[2] || v[0], h), l = pct(v[3] || v[1] || v[0], w);
      const q = String(parts[1] || "0px").split("/")[0].trim().split(/\s+/);
      const rr = [q[0], q[1] || q[0], q[2] || q[0], q[3] || q[1] || q[0]].map((x) => pct(x, Math.min(w, h)));
      return rr.some((x) => x > 0.5) ? { x: l, y: t, w: w - l - r, h: h - t - b, radii: rr.map((x) => [x, x]) } : null;
    }
    return null;
  };
  const roundOf = (el) => {
    const s = cs(el), b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) return null;
    const fit = { w: r1(b.width), h: r1(b.height), fit: s.objectFit || "fill", pos: s.objectPosition || "50% 50%" };
    const own = radiiOf(s, b.width, b.height);
    if (rounded(own)) return Object.assign(fit, { shape: { x: 0, y: 0, w: b.width, h: b.height, radii: own } });
    const cp = clipShape(s.clipPath, b.width, b.height);
    if (cp) return Object.assign(fit, { shape: cp });
    for (let a = el.parentElement, d = 0; a && d < 3 && a !== document.body; a = a.parentElement, d++) {
      const t = cs(a), ab = a.getBoundingClientRect();
      const bl = parseFloat(t.borderLeftWidth) || 0, bt = parseFloat(t.borderTopWidth) || 0, br = parseFloat(t.borderRightWidth) || 0, bb = parseFloat(t.borderBottomWidth) || 0;
      const pb = { l: ab.left + bl, t: ab.top + bt, r: ab.right - br, b: ab.bottom - bb };
      // the wrapper's padding box must be the image's box (to 2 px) for its corners to be the image's corners
      if (Math.abs(pb.l - b.left) > 2 || Math.abs(pb.t - b.top) > 2 || Math.abs(pb.r - b.right) > 2 || Math.abs(pb.b - b.bottom) > 2) continue;
      const outer = radiiOf(t, ab.width, ab.height);
      const inner = outer.map(([x, y], i) => [Math.max(0, x - [bl, br, br, bl][i]), Math.max(0, y - [bt, bt, bb, bb][i])]);
      if ((t.overflowX !== "visible" || t.overflowY !== "visible") && rounded(inner)) return Object.assign(fit, { shape: { x: pb.l - b.left, y: pb.t - b.top, w: pb.r - pb.l, h: pb.b - pb.t, radii: inner } });
      const cp2 = clipShape(t.clipPath, ab.width, ab.height);
      if (cp2) return Object.assign(fit, { shape: Object.assign(cp2, { x: cp2.x + ab.left - b.left, y: cp2.y + ab.top - b.top }) });
    }
    return null;
  };
  const logos = [], logoEls = new Set(), pool = [];
  for (const root of roots) for (const el of root.querySelectorAll("svg, img, [class*=logo], [class*=Logo], [class*=brand], [class*=Brand]")) if (!pool.includes(el)) pool.push(el);
  for (const el of pool) {
    if (logos.length >= 4) break;
    const tag = el.tagName.toLowerCase();
    if (tag === "svg" && el.parentElement && el.parentElement.closest("svg")) continue;
    if (!topLeft(el) || !shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 16 || r.height < 12) continue;
    const inHome = homeLinks.some((a) => a.contains(el));
    if (!inHome && el.closest("button, [role=button], input, select")) continue; // menu, theme and language toggles
    if (!inHome && el.closest("a[href]") && !el.closest("[class*=logo], [class*=Logo], [class*=brand], [class*=Brand]")) continue; // a nav link's icon or chevron
    const labels = labelsOf(el);
    const origin = inHome ? "home" : "header";
    if (tag === "svg") { let svg; try { svg = freezeSvg(el); } catch (e) { svg = el.outerHTML; } logos.push({ kind: "svg", svg, w: r.width, h: r.height, origin, labels, source: "header svg" }); logoEls.add(el); }
    else if (tag === "img") { if (!el.currentSrc) continue; const round = roundOf(el); logos.push({ kind: "img", src: el.currentSrc, w: el.naturalWidth, h: el.naturalHeight, origin, labels, source: "header img", round }); logoEls.add(el); }
    else {
      const m = /url\(["']?([^"')]+)["']?\)/.exec(cs(el).backgroundImage || "");
      if (m && r.width <= 400 && r.height <= 160) { logos.push({ kind: "img", src: new URL(m[1], location.href).href, w: r.width, h: r.height, origin: "header-bg", labels: labels.length ? labels : [clean(el.innerText)].filter(Boolean), source: "header css background" }); logoEls.add(el); }
    }
  }
  const icons = [];
  for (const l of document.querySelectorAll("link[rel][href]")) {
    const rel = (l.getAttribute("rel") || "").toLowerCase().trim().replace(/\s+/g, " ");
    if (/(^|\s)(icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon)(\s|$)/.test(rel)) icons.push({ src: l.href, rel, sizes: l.getAttribute("sizes") || "", type: l.getAttribute("type") || "" });
  }
  const manifestLink = document.querySelector("link[rel~=manifest][href]");
  const metaAll = (n) => [...document.querySelectorAll('meta[name="' + n + '"],meta[property="' + n + '"]')].map((m) => m.content).filter(Boolean);
  const abs = (u) => { try { return new URL(u, location.href).href; } catch (e) { return null; } };
  const social = [];
  for (const [n, source] of [["og:image", "og:image"], ["og:image:url", "og:image"], ["og:image:secure_url", "og:image"], ["twitter:image", "twitter:image"], ["twitter:image:src", "twitter:image"]])
    for (const u of metaAll(n)) { const h = abs(u); if (h) social.push({ src: h, source }); }
  const names = {
    site_name: meta("og:site_name") || "", application_name: meta("application-name") || "", apple_title: meta("apple-mobile-web-app-title") || "",
    title: document.title, og_title: meta("og:title") || "",
    header_texts: [...homeLinks.map((a) => clean(a.innerText)), ...(pageHeader ? [...pageHeader.querySelectorAll("[class*=logo], [class*=Logo], [class*=brand], [class*=Brand]")].map((e) => clean(e.innerText)) : [])].filter((t) => t && t.length <= 40).slice(0, 6),
    logo_labels: logos.flatMap((l) => l.labels).slice(0, 6),
    footer: (((pageFooter ? pageFooter.innerText : document.body.innerText.slice(-3000)) || "").match(/(?:©|\(c\)|copyright)[^\n]{0,100}/gi) || []).slice(0, 3),
  };

  // ---- images, each with the copy next to it: the card it sits in, its caption, or the heading above it
  const bgOf = (el) => { const c = rgba(cs(el).backgroundColor); return c && c[3] > 0.5 ? c : null; };
  const cardOf = (el) => {
    for (let a = el.parentElement, d = 0; a && a !== document.body && d < 8; a = a.parentElement, d++) {
      const r = a.getBoundingClientRect();
      if (r.width > W * 0.9 && r.height > 600) return null; // a page-wide band, not a card
      let has = false;
      for (const k of elIdx.keys()) if (k !== el && a.contains(k)) { has = true; break; }
      if (!has) continue;
      const s = cs(a);
      const border = ["Top", "Right", "Bottom", "Left"].some((x) => parseFloat(s["border" + x + "Width"]) > 0 && s["border" + x + "Style"] !== "none");
      const shadow = s.boxShadow && s.boxShadow !== "none";
      const bg = bgOf(a), pbg = a.parentElement ? bgOf(a.parentElement) : null;
      const filled = bg && (!pbg || Math.abs(bg[0] - pbg[0]) + Math.abs(bg[1] - pbg[1]) + Math.abs(bg[2] - pbg[2]) > 12);
      if (border || shadow || filled || a.matches("article, li, figure, [class*=card], [class*=Card], [class*=tile], [class*=Tile]")) return a;
    }
    return null;
  };
  const headEls = [...document.querySelectorAll("h1, h2, h3, h4")].filter((h) => elIdx.has(h));
  const nearCopy = (im) => {
    const ids = [];
    const card = cardOf(im);
    if (card) for (const [el, i] of elIdx) if (card.contains(el)) ids.push(i);
    if (!ids.length) { const fig = im.closest("figure"); const cap = fig && fig.querySelector("figcaption"); if (cap && elIdx.has(cap)) ids.push(elIdx.get(cap)); }
    if (!ids.length) { const b = blocks.find((x) => x.c && x.c.contains(im)); if (b && elIdx.has(b.h)) ids.push(elIdx.get(b.h)); }
    if (!ids.length) {
      const t = box(im).top;
      let best = null, bt = -Infinity;
      for (const h of headEls) { const ht = box(h).top; if (ht <= t + 1 && t - ht < 600 && ht > bt) { best = h; bt = ht; } }
      if (best) ids.push(elIdx.get(best));
    }
    const head = (i) => /^h[1-4]$/.test(copy[i].kind);
    return [...new Set(ids)].sort((a, b) => head(b) - head(a) || a - b).slice(0, 6);
  };
  const images = [];
  for (const im of document.images) {
    if (images.length >= 40) break;
    const r = im.getBoundingClientRect();
    if (!im.currentSrc || im.naturalWidth < 48 || r.width < 24 || logoEls.has(im)) continue;
    const rc = rect(im);
    images.push({ src: im.currentSrc, w: im.naturalWidth, h: im.naturalHeight, alt: clean(im.alt).slice(0, 120), round: cs(im).borderRadius.includes("50%"), dw: r.width, dh: r.height, top: r.top + scrollY, rect: rc[2] > 0 && rc[3] > 0 ? rc : null, near: nearCopy(im) });
  }

  // ---- colour evidence: theme-color, painted buttons, link and text colours in the first viewport, :root variables
  const theme = [];
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) { const c = rgba(m.content); if (c && c[3] > 0.5) theme.push({ c, media: m.media || "" }); }
  const cta = [];
  for (const el of document.querySelectorAll("button, [role=button], a, input[type=submit], input[type=button]")) {
    if (cta.length >= 80) break;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 300 || r.width > W * 0.6 || r.height > 160 || !shown(el)) continue;
    const s = cs(el);
    const bg = rgba(s.backgroundColor);
    const solid = bg && bg[3] > 0.5 ? bg : null;
    const grads = s.backgroundImage && s.backgroundImage !== "none" ? colorTokens(s.backgroundImage).map(rgba).filter((c) => c && c[3] > 0.5) : [];
    if (!solid && !grads.length) continue; // a plain link or a ghost button paints nothing
    cta.push({ fold: r.top + scrollY < FOLD, area: Math.min(r.width * r.height, 40000), text: clean(el.innerText || el.value || el.getAttribute("aria-label") || "").slice(0, 24), bg: solid, grads });
  }
  const links = [];
  for (const a of document.querySelectorAll("a[href]")) {
    if (links.length >= 60) break;
    const r = a.getBoundingClientRect();
    if (r.top + scrollY >= FOLD || !shown(a)) continue;
    const t = clean(a.innerText);
    if (!t || t.length > 80) continue;
    const c = rgba(cs(a).color);
    if (c && c[3] > 0.5) links.push({ c, text: t.slice(0, 24) });
  }
  const text = [];
  let tn = 0;
  for (const el of document.querySelectorAll("h1, h2, h3, h4, p, span, strong, em, b, small, label, li, div")) {
    if (tn > 600) break;
    const r = el.getBoundingClientRect();
    if (r.top + scrollY >= FOLD || r.width < 2 || el.closest("a, button")) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) continue;
    tn++;
    if (!shown(el)) continue;
    const s = cs(el);
    const n = Math.min(40, clean(el.textContent).length);
    const clip = (s.backgroundClip || s.webkitBackgroundClip || "") === "text";
    const cols = clip ? colorTokens(s.backgroundImage).map(rgba) : [rgba(s.color)];
    for (const c of cols) if (c && c[3] > 0.5) text.push({ c, n });
  }
  const vars = [];
  const rcs = cs(document.documentElement);
  for (const p of rcs) {
    if (!p.startsWith("--") || vars.length >= 120) continue;
    const v = rcs.getPropertyValue(p).trim();
    if (!v || v.length > 60) continue;
    let c = null;
    if (/^(#[0-9a-f]{3,8}$|(rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\()/i.test(v)) c = rgba(v);
    else if (/^\d+(\.\d+)?(deg)?\s+\d+(\.\d+)?%\s+\d+(\.\d+)?%$/.test(v)) c = rgba("hsl(" + v + ")"); // "222 47% 11%" triplets
    if (c && c[3] > 0.5) vars.push([p, c]);
  }
  // photos, videos and large illustrations in the first viewport: their colours are not the brand's
  const masks = [];
  const pushMask = (r) => masks.push([r.left + scrollX, r.top + scrollY, r.width, r.height].map(r1));
  for (const el of document.querySelectorAll("img, video, canvas, iframe, svg, picture")) {
    const r = el.getBoundingClientRect();
    if (r.top + scrollY >= FOLD || r.bottom + scrollY <= 0 || r.width * r.height < W * FOLD * 0.01 || logoEls.has(el) || !shown(el)) continue;
    pushMask(r);
  }
  let bn = 0;
  for (const el of document.querySelectorAll("section, div, header, figure, aside")) {
    if (++bn > 3000 || masks.length > 60) break;
    const r = el.getBoundingClientRect();
    if (r.top + scrollY >= FOLD || r.width * r.height < W * FOLD * 0.05) continue;
    if (/url\(/.test(cs(el).backgroundImage || "")) pushMask(r);
  }

  // ---- language signals: hreflang alternates and anything that may be a language switcher (hidden menus included)
  const hreflang = [...document.querySelectorAll("link[rel~=alternate][hreflang][href]")].slice(0, 40).map((l) => ({ hreflang: l.getAttribute("hreflang"), href: l.href }));
  const switchers = [];
  for (const el of document.querySelectorAll("a[href], button, [role=button], [role=menuitem], [role=menuitemradio], [role=option], option, [hreflang], [lang]")) {
    if (switchers.length >= 400) break;
    if (el === docEl || el.namespaceURI !== HTML_NS) continue;
    const t = clean(el.textContent);
    const hl = el.getAttribute("hreflang") || "";
    if (t.length > 40 && !hl) continue;
    const aria = clean(el.getAttribute("aria-label") || el.getAttribute("title") || "").slice(0, 80);
    if (!t && !aria && !hl) continue;
    switchers.push({ tag: el.tagName.toLowerCase(), text: t.slice(0, 40), aria, lang: el.getAttribute("lang") || "", hreflang: hl, href: el.tagName === "A" ? el.href : "", value: el.tagName === "OPTION" ? el.value : "" });
  }

  const body = cs(document.body), root = cs(document.documentElement);
  const bodyBg = rgba(body.backgroundColor), rootBg = rgba(root.backgroundColor);
  return {
    title: document.title, lang: document.documentElement.lang || "", text_len: clean(document.body.innerText).length, text_sample: clean(document.body.innerText).slice(0, 400),
    lang_text: clean(document.body.innerText).slice(0, 6000), hreflang, switchers,
    copy, elements, images, sections, logos, icons, manifest: manifestLink ? manifestLink.href : "", social, names,
    evidence: { theme, cta, links, text, vars, masks },
    colors: { bg: bodyBg && bodyBg[3] > 0.5 ? bodyBg : rootBg && rootBg[3] > 0.5 ? rootBg : null, fg: rgba(body.color) },
    fonts: { heading: (document.querySelector("h1") ? cs(document.querySelector("h1")).fontFamily : null), body: body.fontFamily },
    nav: [...document.querySelectorAll("nav a, header a")].map((a) => ({ href: a.href, text: clean(a.innerText) })).filter((a) => a.href.startsWith("http")),
  };
})()`;

// ---------- crawl ----------
const origin = new URL(startUrl).origin;
const rules = await robotsRules(origin);
if (!allowedBy(rules, new URL(startUrl).pathname)) blocked("robots.txt disallows this page");

const profile = mkdtempSync(join(tmpdir(), "lf-research-"));
const browser = await chromium.launch({ executablePath: browserPath(), headless: true });
const localeOptions = (loc) => ({ locale: loc, extraHTTPHeaders: { "Accept-Language": acceptLanguage(loc) } });
let desktop = null, mobile = null;
const pages = [], copy = [], elements = [], sections = [], images = [];
let brandInfo = null, finalUrl = startUrl, foldEvidence = [];
const queue = [startUrl];
const visited = new Set();
const pageKey = (u) => { try { const x = new URL(u); return x.origin + (x.pathname.replace(/\/+$/, "") || "/"); } catch { return u; } };
let imgN = 0;
let helper = null; // a blank page for decoding images, measuring logos and drawing their masks and silhouettes
const helperPage = async () => (helper ??= await desktop.newPage());
let lastLoad = 0;
/** One page load per second (probes included). */
async function polite() {
  const wait = lastLoad + 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastLoad = Date.now();
}

/**
 * The start page as a browser set to `loc` sees it (its own context, so nothing it stores carries over): { lang, text },
 * or null (with a warning) when it does not load.
 */
async function probe(loc) {
  await polite();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA_DESKTOP, ...localeOptions(loc) });
  try {
    const page = await ctx.newPage();
    await page.goto(startUrl, { waitUntil: "load", timeout: 30000 });
    await settle(page, { max: 6000, quiet: 1000 }); // a site picks its language when it starts, not after its analytics
    return await page.evaluate(() => ({ lang: document.documentElement.lang || "", text: (document.body ? document.body.innerText : "").replace(/\s+/g, " ").trim().slice(0, 6000) }));
  } catch (e) {
    warnings.push(`the start page did not load for a browser set to ${loc} (${String(e.message ?? e).split("\n")[0].slice(0, 120)}): whether the site follows the browser language is unknown`);
    return null;
  } finally { await ctx.close().catch(() => {}); }
}

/** Bytes of an image URL: data: URIs are decoded here (never fetched), http(s) through the browser context. */
async function fetchAsset(url) {
  if (/^data:/i.test(url)) {
    const d = decodeDataUri(url);
    return d && d.buf.length >= 16 ? { buf: d.buf, type: sniffImage(d.buf) ?? typeFromMime(d.mime) } : null;
  }
  if (!/^https?:/i.test(url)) return null;
  try {
    const res = await desktop.request.get(url, { timeout: 15000 });
    if (!res.ok()) return null;
    const buf = await res.body();
    if (buf.length < 16 || buf.length > 15e6) return null;
    return { buf, type: sniffImage(buf) ?? typeFromMime(res.headers()["content-type"]) };
  } catch { return null; }
}

/** ico / bmp / avif (and gif for logos) → png through the browser, at most 1024 px on the long side, alpha kept. */
async function toPng(buf, type) {
  const mime = { ico: "image/x-icon", bmp: "image/bmp", avif: "image/avif", gif: "image/gif" }[type] ?? "application/octet-stream";
  const page = await helperPage();
  const out = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    try { await img.decode(); } catch { return null; }
    const k = Math.min(1, 1024 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 0) * k)), h = Math.max(1, Math.round((img.naturalHeight || 0) * k));
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let transparent = false;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { transparent = true; break; }
    return { b64: c.toDataURL("image/png").split(",")[1], transparent };
  }, `data:${mime};base64,${buf.toString("base64")}`).catch(() => null);
  return out ? { buf: Buffer.from(out.b64, "base64"), type: "png", transparent: out.transparent } : null;
}

/** Write an image under `base` (no extension) in a format the film can show; returns { rel, type, w, h, transparent }. */
async function saveImage(asset, base, { gifToPng = false } = {}) {
  let a = asset;
  if (!a?.type) return null;
  if (["ico", "bmp", "avif"].includes(a.type) || (gifToPng && a.type === "gif")) a = await toPng(a.buf, a.type);
  if (!a || !["png", "jpg", "webp", "svg", "gif"].includes(a.type)) return null;
  const tmp = join(OUT, `${base}.tmp`);
  writeFileSync(tmp, a.buf);
  let s;
  try { s = imageSize(tmp); } catch { rmSync(tmp, { force: true }); return null; }
  const rel = `${base}.${a.type}`;
  renameSync(tmp, join(OUT, rel));
  const transparent = a.transparent ?? canBeTransparent(a.buf, a.type);
  return { rel, type: a.type, w: Math.round(s.w), h: Math.round(s.h), transparent, buf: a.buf };
}

const MIME = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const dataUrl = (file) => `data:${MIME[extname(file).slice(1).toLowerCase()] ?? "image/png"};base64,${readFileSync(file).toString("base64")}`;

/**
 * An opaque raster logo the page shows with rounded corners (round: from EXTRACT), cut the same way and saved as a PNG
 * with alpha, anti-aliased. null when the file has transparency of its own or nothing of it would show.
 */
async function roundLogo(file, round) {
  const page = await helperPage();
  const src = dataUrl(file);
  const info = await page.evaluate(async (s) => {
    const img = new Image();
    img.src = s;
    try { await img.decode(); } catch { return null; }
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return null;
    const k = Math.min(1, 512 / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return { w, h, opaque: false };
    return { w, h, opaque: true };
  }, src).catch(() => null);
  if (!info?.opaque) return null;
  const plan = maskPlan({ box: [round.w, round.h], natural: [info.w, info.h], fit: round.fit, position: round.pos, shape: round.shape });
  if (!plan) return null;
  const b64 = await page.evaluate(async ([s, p]) => {
    const img = new Image();
    img.src = s;
    try { await img.decode(); } catch { return null; }
    const c = document.createElement("canvas");
    c.width = p.out[0]; c.height = p.out[1];
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, p.crop[0], p.crop[1], p.crop[2], p.crop[3], 0, 0, p.out[0], p.out[1]);
    g.globalCompositeOperation = "destination-in";
    g.beginPath();
    g.roundRect(p.rect[0], p.rect[1], p.rect[2], p.rect[3], p.radii.map(([x, y]) => ({ x, y })));
    g.fill();
    return c.toDataURL("image/png").split(",")[1];
  }, [src, plan]).catch(() => null);
  return b64 ? { buf: Buffer.from(b64, "base64"), w: plan.out[0], h: plan.out[1] } : null;
}

/** The logo in one colour with its own alpha (a white or ink silhouette), `long` px on its long side, as PNG bytes. */
async function silhouette(file, colour, long = 512) {
  const page = await helperPage();
  let aspect = [1, 1];
  try { const s = imageSize(file); if (s.w > 0 && s.h > 0) aspect = [s.w, s.h]; } catch { /* the browser knows */ }
  const b64 = await page.evaluate(async ([s, colour, long, aspect]) => {
    const img = new Image();
    img.src = s;
    try { await img.decode(); } catch { return null; }
    const w = img.naturalWidth || aspect[0], h = img.naturalHeight || aspect[1];
    const k = long / Math.max(w, h);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = colour;
    g.fillRect(0, 0, c.width, c.height);
    return c.toDataURL("image/png").split(",")[1];
  }, [dataUrl(file), colour, long, aspect]).catch(() => null);
  return b64 ? Buffer.from(b64, "base64") : null;
}

try {
  // ---------- language: a --locale, or the site's own (a start page that declares another language is crawled in it)
  let locale = LOCALE_ARG ? localeFor(LOCALE_ARG) : "en-US";
  let probeEn = null;
  if (!LOCALE_ARG) {
    probeEn = await probe("en-US");
    const own = probeEn ? detectLanguage(probeEn.lang, probeEn.text) : "en";
    if (langFamily(own) !== "en") { locale = localeFor(own) || "en-US"; log(`the site is in ${own}: crawling as ${locale}`); }
  }
  desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, userAgent: UA_DESKTOP, ...localeOptions(locale) });
  mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, userAgent: UA_MOBILE, isMobile: true, hasTouch: true, ...localeOptions(locale) });

  while (queue.length && pages.length < MAX_PAGES) {
    const url = queue.shift();
    if (visited.has(pageKey(url))) continue;
    visited.add(pageKey(url));
    if (!allowedBy(rules, new URL(url).pathname)) { warnings.push(`robots.txt: skipped ${url}`); continue; }
    await polite(); // 1 page per second
    const pid = `p${pages.length}`;
    const pageId = `page:${pages.length}`;
    log(`page ${pageId}: ${url}`);
    const page = await desktop.newPage();
    let resp;
    try { resp = await page.goto(url, { waitUntil: "load", timeout: 30000 }); } catch (e) { if (!pages.length) blocked("page failed to load", e.message); warnings.push(`load failed: ${url}`); await page.close(); continue; }
    if (!pages.length && resp && resp.status() >= 400) blocked(`HTTP ${resp.status()}`);
    await settle(page);
    // a link that redirects (on the server or in the page's router) to a page already crawled is the same page
    const landed = pageKey(page.url());
    if (pages.length && landed !== pageKey(url) && visited.has(landed)) { await page.close(); continue; }
    visited.add(landed);
    if (!pages.length) await dismissCookies(page);
    await lazyScroll(page);
    const d = await page.evaluate(EXTRACT);
    if (!pages.length) {
      finalUrl = page.url();
      if (/just a moment|attention required|access denied|verify you are human|captcha|cf-chl/i.test(`${d.title} ${d.text_sample}`)) blocked("anti-bot challenge page", d.title);
      if (d.text_len < 200) blocked(`only ${d.text_len} characters of text on the page`);
    }
    const desk = await shots(page, pid, "desktop", 2, [1440, 900]);
    if (!pages.length && blank(join(OUT, desk.fold.path))) blocked("the first screenshot is blank");
    if (!pages.length) foldEvidence = screenshotColours(join(OUT, desk.fold.path), d.evidence.masks);
    const copyBase = copy.length;
    // sections: each heading's own block (see EXTRACT), at most 1400 css px
    for (const s of d.sections) {
      if (sections.length >= 24) break;
      const top = s.top, bottom = Math.min(s.bottom, desk.height, MAX_PAGE_CSS);
      if (bottom - top < 120) continue;
      const path = `screens/${pid}-sec${sections.length}@2x.png`;
      await page.screenshot({ path: join(OUT, path), fullPage: true, clip: { x: 0, y: top, width: 1440, height: bottom - top } });
      sections.push({ id: `sec:${sections.length}`, page: pageId, ...(s.copy != null ? { heading_copy: `copy:${copyBase + s.copy}` } : {}), rect_css: [0, top, 1440, bottom - top], crop: { path, dpr: 2, viewport_css: [1440, 900], offset_css: [0, top], size_px: [2880, Math.round((bottom - top) * 2)] } });
    }
    await page.close();
    // mobile
    const mp = await mobile.newPage();
    await mp.goto(url, { waitUntil: "load", timeout: 30000 }).catch(() => {});
    await settle(mp);
    await lazyScroll(mp);
    const mob = await shots(mp, pid, "mobile", 3, [390, 844]);
    await mp.close();
    pages.push({ id: pageId, url, title: d.title, page_height_css: desk.height, mobile_page_height_css: mob.height, desktop_fold: desk.fold, desktop_full: desk.full, mobile_fold: mob.fold, mobile_full: mob.full });
    for (const c of d.copy) {
      copy.push({
        id: `copy:${copy.length}`, page: pageId, kind: c.kind, text: c.text, ...(/\d/.test(c.text) ? { has_number: true } : {}), ...(c.selector ? { selector: c.selector } : {}),
        ...(c.rect_css ? { rect_css: c.rect_css } : {}), ...(c.lines_css ? { lines_css: c.lines_css } : {}), ...(c.more_lines_css?.length ? { more_lines_css: c.more_lines_css } : {}),
        ...(c.font_px > 0 ? { font_px: c.font_px } : {}),
      });
    }
    for (const e of d.elements) {
      elements.push({
        id: `el:${elements.length}`, page: pageId, role: e.role, text: e.text, selector: e.selector, rect_css: e.rect_css, rect_css_mobile: null,
        ...(e.lines_css ? { lines_css: e.lines_css } : {}), ...(e.painted ? { painted: true } : {}),
        ...(e.font_px > 0 ? { font_px: e.font_px, line_px: e.line_px, pad_css: e.pad_css } : {}),
      });
    }
    for (const im of d.images) {
      if (images.length >= 40) break;
      const saved = await saveImage(await fetchAsset(im.src), `images/img${imgN}`);
      if (!saved) continue;
      const { rel, w, h, transparent, type } = saved;
      const kind = im.round && im.dw < 160 ? "avatar" : w <= 128 && h <= 128 ? "icon" : transparent ? "illustration" : w / h > 1.5 && w > 900 ? "screenshot" : type === "jpg" ? "photo" : "other";
      images.push({ id: `img:${imgN++}`, page: pageId, path: rel, w, h, ...(im.alt ? { alt: im.alt } : {}), kind, transparent, ...(im.rect ? { rect_css: im.rect } : {}), near_copy: im.near.map((k) => `copy:${copyBase + k}`) });
    }
    if (!brandInfo) brandInfo = d;
    // sub-pages from the navigation: same origin, product-ish first
    if (pages.length === 1) {
      const pri = /feature|product|platform|solution|pricing|about|how|use-case|customers|integrations|ai/i;
      const links = d.nav.filter((a) => { try { const u = new URL(a.href); return u.origin === origin && !visited.has(pageKey(a.href)) && !u.hash && !/login|signin|signup|sign-up|careers|legal|privacy|terms|blog\/./i.test(u.pathname); } catch { return false; } });
      const uniq = [...new Map(links.map((a) => [pageKey(a.href), a])).values()];
      uniq.sort((a, b) => (pri.test(b.href + b.text) ? 1 : 0) - (pri.test(a.href + a.text) ? 1 : 0));
      for (const a of uniq.slice(0, MAX_PAGES - 1)) queue.push(new URL(a.href).origin + new URL(a.href).pathname);
    }
  }

  // ---------- languages: the one captured, and the others the site offers ----------
  const language = detectLanguage(brandInfo.lang, brandInfo.lang_text);
  // a site that follows the browser language renders another one for a contrasting browser
  const contrast = langFamily(language).startsWith("zh") ? "en-US" : "zh-CN";
  const other = contrast === "en-US" && probeEn ? probeEn : await probe(contrast);
  const otherLanguage = other ? detectLanguage(other.lang, other.text) : "";
  const languages = mergeLanguages(language, [
    ...(otherLanguage && langFamily(otherLanguage) !== langFamily(language) ? [{ code: otherLanguage, via: "browser" }] : []),
    ...hreflangLanguages(brandInfo.hreflang).map((l) => ({ ...l, via: "hreflang" })),
    ...switcherLanguages(brandInfo.switchers, finalUrl).map((l) => ({ ...l, via: "switcher" })),
  ]);
  log(`language: ${language} (browser locale ${locale}; as ${contrast}: ${otherLanguage || "not loaded"})${languages.length > 1 ? `; the site also offers ${languages.slice(1).map((l) => `${l.code} (${l.via})`).join(", ")}` : ""}`);

  // ---------- product name ----------
  const host = new URL(finalUrl).hostname;
  const named = rankNames(brandInfo.names, registrableLabel(host));
  const name = (named.name || host.replace(/^www\./, "")).slice(0, 60);

  // ---------- logos (header / home link, icons, manifest) and social banners ----------
  const logoQueue = [];
  for (const l of brandInfo.logos) logoQueue.push({ ...l });
  const size = (s) => Math.max(0, ...String(s || "").split(/\s+/).map((x) => (x === "any" ? 1024 : +x.split(/x/i)[0] || 0)));
  const iconOrigin = (rel) => (/apple-touch-icon/.test(rel) ? "apple-touch-icon" : /mask-icon/.test(rel) ? "mask-icon" : "icon");
  const icons = [...new Map(brandInfo.icons.map((i) => [i.src, i])).values()]
    .sort((a, b) => ["apple-touch-icon", "mask-icon", "icon"].indexOf(iconOrigin(a.rel)) - ["apple-touch-icon", "mask-icon", "icon"].indexOf(iconOrigin(b.rel)) || size(b.sizes) - size(a.sizes));
  for (const i of icons.slice(0, 4)) logoQueue.push({ kind: "img", src: i.src, origin: iconOrigin(i.rel), labels: [], source: i.rel.replace(/^shortcut /, "") });
  if (brandInfo.manifest) {
    try {
      let man;
      if (/^data:/i.test(brandInfo.manifest)) man = JSON.parse(decodeDataUri(brandInfo.manifest)?.buf.toString("utf8") ?? "{}");
      else { const res = await desktop.request.get(brandInfo.manifest, { timeout: 8000 }); if (res.ok()) man = JSON.parse((await res.body()).toString("utf8")); }
      const list = (Array.isArray(man?.icons) ? man.icons : []).filter((i) => i && i.src)
        .sort((a, b) => (/maskable|monochrome/.test(a.purpose ?? "") - /maskable|monochrome/.test(b.purpose ?? "")) || size(b.sizes) - size(a.sizes));
      for (const i of list.slice(0, 2)) logoQueue.push({ kind: "img", src: new URL(i.src, brandInfo.manifest).href, origin: "manifest", labels: [], source: "manifest icon" });
    } catch { warnings.push("the web app manifest could not be read"); }
  }
  const logos = [], social = [];
  const hashes = new Map(); // content hash → logo or social entry
  const bySrc = new Map(); // URL (or data: URI) → the entry it became, or null when it gave nothing usable
  let li = 0, si = 0;
  const withXmlns = (svg) => (svg.includes("xmlns") ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'));
  // the same file declared twice (the header logo is also the favicon): one candidate with both sources, scored as the
  // better of the two places
  const merge = (dup, l) => {
    if (!dup.sources.includes(l.source)) dup.sources.push(l.source);
    if (dup.n == null) return; // a banner
    dup.labels.push(...l.labels);
    if (logoBaseScore({ ...dup, origin: l.origin }, name) > logoBaseScore(dup, name)) dup.origin = l.origin;
  };
  for (const l of logoQueue) {
    if (l.src && bySrc.has(l.src)) { const e = bySrc.get(l.src); if (e) merge(e, l); continue; }
    if (l.src) bySrc.set(l.src, null);
    const asset = l.kind === "svg" ? { buf: Buffer.from(withXmlns(l.svg)), type: "svg" } : await fetchAsset(l.src);
    if (!asset?.type) continue;
    const hash = createHash("sha1").update(asset.buf).digest("hex");
    const dup = hashes.get(hash);
    if (l.src) bySrc.set(l.src, dup ?? null);
    if (dup) { merge(dup, l); continue; }
    let saved = await saveImage(asset, `brand/logo${li}`, { gifToPng: true });
    if (!saved) continue;
    const textChars = saved.type === "svg" ? svgTextChars(saved.buf.toString("utf8")) : 0;
    if (isBanner({ w: saved.w, h: saved.h, kind: saved.type, textChars })) { // a banner in a logo's place
      const rel = `brand/social${si++}.${saved.type}`;
      renameSync(join(OUT, saved.rel), join(OUT, rel));
      const entry = { path: rel, w: saved.w, h: saved.h, sources: [l.source] };
      social.push(entry); hashes.set(hash, entry);
      if (l.src) bySrc.set(l.src, entry);
      continue;
    }
    // an opaque bitmap the page shows with rounded corners: saved with those corners cut out
    let mask = null;
    if (l.round && saved.type !== "svg") {
      const cut = await roundLogo(join(OUT, saved.rel), l.round);
      if (cut) {
        const rel = `brand/logo${li}.png`;
        if (saved.rel !== rel) rmSync(join(OUT, saved.rel), { force: true });
        writeFileSync(join(OUT, rel), cut.buf);
        saved = { ...saved, rel, type: "png", w: cut.w, h: cut.h, transparent: true, buf: cut.buf };
        mask = "rounded";
      }
    }
    const entry = { n: li++, path: saved.rel, kind: saved.type, origin: l.origin, sources: [l.source], labels: [...l.labels], w: saved.w, h: saved.h, ...(mask ? { mask } : {}) };
    logos.push(entry); hashes.set(hash, entry);
    if (l.src) bySrc.set(l.src, entry);
  }
  for (const s of brandInfo.social) {
    if (bySrc.has(s.src)) { const e = bySrc.get(s.src); if (e && e.n == null && !e.sources.includes(s.source)) e.sources.push(s.source); continue; } // a declared icon stays a logo
    bySrc.set(s.src, null);
    const asset = await fetchAsset(s.src);
    if (!asset?.type) { warnings.push(`${s.source} ${s.src.slice(0, 80)} could not be downloaded`); continue; }
    const hash = createHash("sha1").update(asset.buf).digest("hex");
    const dup = hashes.get(hash);
    if (dup) { if (dup.n == null && !dup.sources.includes(s.source)) dup.sources.push(s.source); bySrc.set(s.src, dup); continue; } // same file as a banner already kept, or as a declared logo
    const saved = await saveImage(asset, `brand/social${si}`);
    if (!saved) continue;
    si++;
    const entry = { path: saved.rel, w: saved.w, h: saved.h, sources: [s.source] };
    social.push(entry); hashes.set(hash, entry); bySrc.set(s.src, entry);
  }
  // draw every candidate exactly as the film will (an <img>) and rank invisible or low-contrast files last
  const vpage = await helperPage();
  const logoCandidates = [];
  for (const l of logos) {
    const alt = l.labels.find(Boolean);
    const base = Math.min(1, logoBaseScore(l, name) + 0.02 * (l.sources.length - 1));
    const c = { id: `img:logo${l.n}`, path: l.path, kind: l.kind, source: l.sources.join(" + "), score: +base.toFixed(2), w: l.w, h: l.h, ...(alt ? { alt: alt.slice(0, 120) } : {}), ...(l.mask ? { mask: l.mask } : {}) };
    try { c.visibility = await logoVisibility(vpage, join(OUT, l.path)); } catch { /* unmeasured */ }
    if (c.visibility) {
      c.score = +visibilityScore(c.score, c.visibility).toFixed(2);
      if (c.visibility.opaque < 0.02) warnings.push(`${c.path} draws nothing as an image (${(c.visibility.opaque * 100).toFixed(1)}% visible): do not use it`);
    }
    logoCandidates.push(c);
  }
  logoCandidates.sort((a, b) => b.score - a.score);
  const usable = logoCandidates.filter((l) => !l.visibility || l.visibility.opaque >= 0.02);
  if (!usable.length) warnings.push("no usable logo found: ask the user for a transparent PNG or SVG (user:/absolute/path/logo.png)");
  // the top two: a white silhouette for the dark canvas, an ink one for the light canvas, where the logo itself does
  // not read (a logo with its own plate reads on its plate; an opaque bitmap has no shape of its own to keep)
  for (const c of usable.slice(0, 2)) {
    const v = c.visibility;
    if (!v || v.plate || v.opaque > 0.9) continue;
    const n = /logo(\d+)\.\w+$/.exec(c.path)?.[1] ?? c.id.replace(/^img:logo/, "");
    for (const [canvas, contrast, colour] of [["dark", v.on_dark, "#FFFFFF"], ["light", v.on_light, "#1C1C24"]]) {
      if (contrast >= READS) continue;
      const buf = await silhouette(join(OUT, c.path), colour);
      if (!buf) continue;
      const rel = `brand/logo${n}-on-${canvas}.png`;
      writeFileSync(join(OUT, rel), buf);
      let visibility = null;
      try { visibility = await logoVisibility(vpage, join(OUT, rel)); } catch { /* unmeasured */ }
      (c.variants ??= []).push({ path: rel, for: canvas, kind: "silhouette", ...(visibility ? { visibility } : {}) });
    }
  }
  const socialImages = social.map((s) => ({ path: s.path, w: s.w, h: s.h, source: s.sources.join(" + ") }));

  // ---------- accent: rendered evidence first ----------
  const ev = [];
  const E = brandInfo.evidence;
  for (const t of E.theme) ev.push({ rgb: t.c, kind: "theme", weight: /dark/.test(t.media) ? 0.5 : 1 });
  E.cta.forEach((b, ref) => {
    const cols = [...(b.bg ? [b.bg] : []), ...b.grads];
    for (const c of cols) ev.push({ rgb: c, kind: b.fold ? "cta" : "button", weight: b.area / cols.length, label: b.text ? `"${b.text}"` : "", ref });
  });
  for (const l of E.links) ev.push({ rgb: l.c, kind: "link", weight: 1, label: l.text });
  for (const t of E.text) ev.push({ rgb: t.c, kind: "text", weight: t.n });
  for (const [v, c] of E.vars) if (!frameworkVar(v)) ev.push({ rgb: c, kind: "var", weight: varWeight(v), label: v });
  for (const s of foldEvidence) ev.push({ rgb: s.rgb, kind: "screenshot", weight: s.share, share: s.share });
  const ranked = rankAccents(ev);
  const accent = ranked[0]?.hex ?? (() => { warnings.push("no saturated brand colour found; accent defaulted to #4484F4 — ask the user for the brand colour"); return "#4484F4"; })();
  let swatches = null;
  if (ranked.length) {
    swatches = "brand/accent-candidates.png";
    const sp = await desktop.newPage();
    await sp.setViewportSize({ width: 1200, height: 300 });
    const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const ink = (hex) => (lum([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]) > 0.55 ? "#111" : "#fff");
    const cells = ranked.slice(0, 3).map((c, i) => `<div class="c"><div class="sw" style="background:${c.hex};color:${ink(c.hex)}"><b>${i + 1}</b><span>${c.hex}</span></div><div class="src">${esc(c.sources.join(" · "))}</div></div>`).join("");
    await sp.setContent(`<!doctype html><html><head><style>body{margin:0;width:1200px;height:300px;background:#fff;font:15px/1.35 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#222}.row{display:flex;gap:16px;padding:16px;height:268px;box-sizing:content-box}.c{flex:0 0 378px;display:flex;flex-direction:column;min-width:0}.sw{height:196px;border-radius:12px;display:flex;align-items:flex-end;justify-content:space-between;padding:14px 18px;box-sizing:border-box;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}.sw b{font-size:30px}.sw span{font:600 28px/1 ui-monospace,Menlo,monospace}.src{margin-top:10px;height:56px;overflow:hidden;color:#555}</style></head><body><div class="row">${cells}</div></body></html>`);
    await sp.screenshot({ path: join(OUT, swatches), scale: "css" });
    await sp.close();
  }
  const bg = brandInfo.colors.bg, fg = brandInfo.colors.fg;
  const background = bg ? toHex(bg) : "#FFFFFF";
  const research = {
    version: 1, url: startUrl, final_url: finalUrl, fetched_at: new Date().toISOString(), language, locale, languages,
    pages,
    brand: {
      name, name_candidates: named.candidates, name_check: named.check || !named.name,
      logo_candidates: logoCandidates, social_images: socialImages,
      colors: {
        accent, accent_candidates: ranked.slice(0, 12).map(({ hex, where, count, score, sources }) => ({ hex, where, count, score, sources })),
        accent_check: true, ...(swatches ? { swatches } : {}),
        background, text: fg && fg[3] > 0.5 ? toHex(fg) : "#111111", scheme: lum(bg ?? [255, 255, 255]) < 0.4 ? "dark" : "light",
      },
      fonts: { heading: brandInfo.fonts.heading ?? "", body: brandInfo.fonts.body ?? "" },
    },
    copy, elements, images, sections, warnings,
  };
  const errs = schemaErrors("research", research);
  if (errs.length) { console.error(errs.slice(0, 10).join("\n")); throw new Error("research.json does not match spec/research.schema.json"); }
  writeJSON(join(OUT, "research.json"), research);
  writeFileSync(join(OUT, "research.summary.md"), summaryMarkdown(research));
  writeFileSync(join(OUT, "copy.md"), copyListMarkdown(research));
  const labelCount = copy.filter((c) => c.kind === "ui_label").length, painted = elements.filter((e) => e.painted).length;
  console.log(`✓ research: ${pages.length} page(s), ${copy.length} copy (${labelCount} labels), ${elements.length} elements (${painted} painted), ${images.length} images, ${sections.length} sections · ${language} · ${name}${research.brand.name_check ? " (name: check)" : ""} · accent ${accent} · ${logoCandidates.length} logo candidate(s) → ${OUT}`);
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
