#!/usr/bin/env node
// qa.mjs <filmDir> --stage plan|layout|final [--video <mp4>] [--res 1080p|2k|4k] [--every <seconds>]
// Writes qa/report.json (+ qa/sheet-<stage>.png, qa/beat-table.md). Exit 1 when any error.
//   layout: per shot, frames at the settled moment and mid-hold — font size, safe area, contrast, text overlaps (by
//           glyph ink, not font boxes), every word rendered at its measured width with its spaces, logos visible,
//           montage images covering the frame for their whole move.
//   final:  the rendered MP4 (renders/summary.json says where it is): frames, fps, size, black / frozen spans, cuts.
//   --every N  also writes whole-film contact sheets, one frame every N seconds (qa/sheet-<stage>-every-<N>s-<k>.png,
//              20 frames per sheet), to see entrances, holds and camera moves that the per-shot sheet skips.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateStoryboard } from "./lib/validate.mjs";
import { openFilm } from "./lib/serve.mjs";
import { contactSheet } from "./lib/sheet.mjs";
import { ffprobe } from "./lib/media-info.mjs";
import { loudness } from "./lib/audio.mjs";
import { contrast } from "./lib/tokens.mjs";
import { CARDS_MIN, SUBJECT_MIN, SUBJECT_OFF, composition, edgeBandLimit, edgeBands, everyTimes, frameGaps, inkBox, logoPixels, logoVerdict, measuredMismatch, pathCrossings, textsOverlap, tokenProblems } from "./lib/qa-checks.mjs";
import { indexResearch } from "./lib/validate.mjs";
import { cutBoxes, frameCheck, frameIssues, ownBlocks, researchBlocks, researchBoxes } from "./lib/framing.mjs";
import { exists, filmPaths, parseArgs, readJSON, renderedFilm, writeJSON } from "./lib/util.mjs";
import { TYPE_MAX } from "../engine/scenes/ui_shot.mjs";
import { DECOR_VISIBLE, insideShare } from "../engine/scenes/end_card.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
const stage = args.stage ?? "final";
const report = { stage, errors: [], warnings: [], info: [], metrics: {} };
const err = (m) => report.errors.push(m), warn = (m) => report.warnings.push(m), info = (m) => report.info.push(m);
mkdirSync(P.qa, { recursive: true });

const sb = readJSON(P.storyboard);
const manifestPath = join(P.film, "manifest.json");
const manifest = exists(manifestPath) ? readJSON(manifestPath) : null;
const fps = manifest?.fps ?? 30;
const every = args.every != null ? Number(args.every) : null;
if (every != null && !(every >= 0.2 && every <= 10)) { console.error("--every takes seconds between 0.2 and 10"); process.exit(2); }

function beatTable() {
  if (!manifest) return;
  const rows = manifest.shots.map((s) => `| ${s.index} | ${s.id} | ${s.type} | ${s.start_s.toFixed(3)} | ${s.start_frame} | ${s.beat_start} | ${s.beats} |`);
  writeFileSync(join(P.qa, "beat-table.md"), `| # | shot | type | start s | start frame | beat # | beats |\n|---|---|---|---|---|---|---|\n${rows.join("\n")}\n`);
}

/** "12.0s s06 ui_shot" for a film time. */
function labelAt(t) {
  const s = manifest.shots.find((x) => t >= x.start_s - 1e-6 && t < x.end_s - 1e-6) ?? manifest.shots.at(-1);
  return `${t.toFixed(1)}s ${s.id} ${s.type}`;
}

/** Contact sheets of 20 frames (5 × 4) each: <prefix>-1.png, -2.png … (older sheets with the prefix are removed). */
function sheets(frames, prefix) {
  for (const f of readdirSync(P.qa)) if (f.startsWith(`${prefix}-`) && f.endsWith(".png")) rmSync(join(P.qa, f));
  const out = [];
  for (let i = 0; i < frames.length; i += 20) {
    const file = join(P.qa, `${prefix}-${i / 20 + 1}.png`);
    contactSheet(frames.slice(i, i + 20), file, { cols: 5, w: 384 });
    out.push(file);
  }
  info(`every ${every} s: ${frames.length} frames in ${out.length} sheet(s): ${out.map((f) => `qa/${f.split("/").pop()}`).join(", ")}`);
  report.metrics.every_sheets = out.length;
}

// ---------------------------------------------------------------- plan
if (stage === "plan") {
  const research = exists(P.researchJSON) ? readJSON(P.researchJSON) : null;
  const rep = validateStoryboard(sb, { research, stage: "plan", filmDir: P.dir, production: !!args.production });
  rep.errors.forEach(err); rep.warnings.forEach(warn); rep.info.forEach(info);
}

// ---------------------------------------------------------------- layout
// every visible text node with its range box and the font metrics needed for its glyph (ink) box
const TEXTS = `(() => {
  const out = [];
  const vis = (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") return 0; o *= +cs.opacity; } return o; };
  const g = document.createElement("canvas").getContext("2d");
  const sections = [...document.querySelectorAll("section.shot")].filter((s) => vis(s) > 0.01);
  for (const sec of sections) {
    for (const el of sec.querySelectorAll("*")) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).length;
      if (!own) continue;
      const o = vis(el);
      if (o < 0.6) continue;
      const r = document.createRange(); r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      const cs = getComputedStyle(el);
      const scale = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
      g.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      const tm = g.measureText(el.textContent.trim());
      out.push({ shot: sec.id, type: sec.className.match(/shot--(\\w+)/)?.[1], text: el.textContent.trim().slice(0, 40),
        x: b.left, y: b.top, w: b.width, h: b.height, font: parseFloat(cs.fontSize) * scale, scale, color: cs.color,
        m: { fontAscent: tm.fontBoundingBoxAscent, fontDescent: tm.fontBoundingBoxDescent, inkAscent: tm.actualBoundingBoxAscent, inkDescent: tm.actualBoundingBoxDescent },
        decor: !!el.closest("[data-qa=decor]"), chrome: !!el.closest("[data-qa=chrome]"), qaBg: el.closest("[data-qa-bg]")?.dataset.qaBg ?? null, cam: !!el.closest(".cam"), glass: !!el.closest(".glass"),
        line: el.closest(".tline")?.id ?? el.closest(".mark")?.className ?? el.closest("[data-qa-line]")?.id ?? el.id, opacity: o });
    }
  }
  return out;
})()`;

// every word of every measured line: planned x / width (written at build time) vs the width the page renders it at
const TOKENS = `(() => {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;left:-20000px;top:0;white-space:pre;visibility:hidden";
  document.body.appendChild(probe);
  const out = [];
  for (const line of document.querySelectorAll(".tline")) {
    const tokens = [...line.querySelectorAll(":scope > .tok")].map((t) => {
      if (t.tagName === "IMG") return { text: "[image]", left: parseFloat(t.style.left), planned: null, rendered: null, space: null };
      const cs = getComputedStyle(t);
      // longhands only: the computed "font" shorthand is empty whenever a longhand has no shorthand form
      for (const p of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariantLigatures", "fontVariantCaps", "fontVariantNumeric", "fontVariantEastAsian",
        "fontFeatureSettings", "fontVariationSettings", "fontKerning", "fontOpticalSizing", "letterSpacing", "wordSpacing", "textRendering", "textTransform", "textSpacingTrim"]) probe.style[p] = cs[p];
      probe.textContent = t.textContent;
      return { text: t.textContent, left: parseFloat(t.style.left), planned: t.dataset.w != null ? +t.dataset.w : null, rendered: probe.getBoundingClientRect().width, space: t.dataset.sp != null ? +t.dataset.sp : null };
    });
    out.push({ shot: line.closest("section.shot")?.id, line: line.id, tokens });
  }
  probe.remove();
  return out;
})()`;

// everything whose text was measured at build time (data-measured="<size>/<weight>") with the font it renders in
const MEASURED = `(() => [...document.querySelectorAll("[data-measured]")].map((e) => {
  const cs = getComputedStyle(e);
  const [size, weight] = e.dataset.measured.split("/").map(Number);
  const toks = [...e.querySelectorAll(":scope > .tok, :scope > .ch, :scope > .ov-ch")];
  const text = (e.classList.contains("tline") ? toks.map((t) => t.textContent).join(" ") : toks.length ? toks.map((t) => t.textContent).join("") : e.textContent).trim();
  return { shot: e.closest("section.shot")?.id, text: text.slice(0, 40), size, weight, rsize: parseFloat(cs.fontSize), rweight: +cs.fontWeight };
}))()`;

const LOGO_SELECTOR = { cold_open: (id) => `#${id}-logo`, end_card: (id) => `#${id}-logo`, intro_line: (id) => `#${id} .tline .tok-img` };

function parseRGB(s) { const m = s.match(/[\d.]+/g).map(Number); return { rgb: m.slice(0, 3), a: m[3] ?? 1 }; }
const hex = (rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const rgbOf = (pngOrBuffer) => execFileSync("ffmpeg", ["-v", "error", "-i", typeof pngOrBuffer === "string" ? pngOrBuffer : "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 26, ...(typeof pngOrBuffer === "string" ? {} : { input: pngOrBuffer }) });

/** Logos (cold open, intro line, end card): the picture with and without them must differ, with contrast. */
async function checkLogos(film, s, t, rawA) {
  const sel = LOGO_SELECTOR[s.type]?.(s.id);
  if (!sel) return;
  const boxes = await film.page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }), sel);
  if (!boxes.length) return;
  await film.page.evaluate((q) => document.querySelectorAll(q).forEach((e) => { e.dataset.qaVis = e.style.visibility; e.style.visibility = "hidden"; }), sel);
  const rawB = rgbOf(await film.page.screenshot());
  await film.page.evaluate((q) => document.querySelectorAll(q).forEach((e) => { e.style.visibility = e.dataset.qaVis; delete e.dataset.qaVis; }), sel);
  for (const box of boxes) {
    const r = logoPixels(rawA, rawB, box, { contrastOf: contrast });
    (report.metrics.logos ??= []).push({ shot: s.id, covered: +r.covered.toFixed(3), contrast: r.contrast && +r.contrast.toFixed(2), part: r.part && +r.part.toFixed(2), height: r.inkH });
    const v = logoVerdict(r);
    if (v) (v.level === "error" ? err : warn)(`${s.id}@${t.toFixed(2)}s logo [${[box.x, box.y, box.w, box.h].map((n) => n.toFixed(0))}]: ${v.why}`);
  }
}

/** The frame [0, 0, 1920, 1080] in a screenshot's own px, given where the screenshot <img> is drawn on screen. */
const viewOnImage = (r, [W, H]) => [(-r.x * W) / r.w, (-r.y * H) / r.h, (1920 * W) / r.w, (1080 * H) / r.h];
const sb2 = sb;
const shotOfImage = (ref) => (ref?.startsWith("research:") ? ix.shotSizes.get(ref.slice(9)) : null);
const cutText = (cuts) => [...new Map(cuts.filter((c) => c.line).map((c) => [c.text, c])).values()];
const quote = (c) => `"${c.text.slice(0, 32)}${c.text.length > 32 ? "…" : ""}" (${c.edges.join("/")})`;

/** Montage: every image covers the frame from just after its cut to just before the next, and keeps whole lines. */
async function checkMontage(film, s) {
  const cuts = [s.start_frame, ...s.internal_cut_frames, s.end_frame];
  const items = sb2.shots.find((x) => x.id === s.id)?.items ?? [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const info = shotOfImage(items[i]?.image);
    const boxes = info ? researchBoxes(ix, info) : [];
    for (const f of [cuts[i] + 1, cuts[i + 1] - 1]) {
      await film.seek(f / fps);
      const r = await film.page.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, `#${s.id}-im${i}`);
      if (!r) continue;
      const gaps = frameGaps(r);
      const [side, px] = Object.entries(gaps).sort((a, b) => b[1] - a[1])[0];
      if (px > 1) err(`${s.id}@${(f / fps).toFixed(2)}s montage item ${i}: the image leaves ${px.toFixed(0)} px uncovered on the ${side} of the frame`);
      // a vertical pan scrolls through lines (top / bottom cuts are the scroll); a cut at the left or right edge is not
      if (boxes.length) {
        const sideCuts = cutText(cutBoxes(viewOnImage(r, info.size), boxes, info.size, { min: (2 * info.size[0]) / r.w }).map((c) => ({ ...c, edges: c.edges.filter((e) => e === "left" || e === "right") })).filter((c) => c.edges.length));
        if (sideCuts.length) err(`${s.id}@${(f / fps).toFixed(2)}s montage item ${i}: the frame cuts text at its side: ${sideCuts.slice(0, 3).map(quote).join(", ")}${sideCuts.length > 3 ? ` and ${sideCuts.length - 3} more` : ""}`);
      }
    }
  }
}

/**
 * ui_shot on a screenshot: the frame QA sees is judged exactly as validate judges a camera key (scripts/lib/framing.mjs
 * frameCheck, same tolerances): no text line or drawn box (card, field, button, image) cut at the frame edge, no strip
 * of background beside the screenshot; for a `target` key also how much of the frame other sections take and where
 * the target sits. Each problem is reported once per camera hold.
 */
const uiSeen = new Set();
async function checkUiFrame(film, s, t) {
  const shot = sb2.shots.find((x) => x.id === s.id);
  if (shot?.source?.kind !== "screenshot") return;
  const info = shotOfImage(shot.source.image);
  const g = await film.page.evaluate((id) => {
    const img = document.querySelector(`#${id}-camp .win > img`), win = document.querySelector(`#${id}-camp .win`);
    if (!img || !win) return null;
    const a = img.getBoundingClientRect(), b = win.getBoundingClientRect();
    return { img: { x: a.x, y: a.y, w: a.width, h: a.height, nw: img.naturalWidth, nh: img.naturalHeight }, win: { x: b.x, y: b.y, w: b.width, h: b.height } };
  }, s.id);
  if (!g || g.img.w < 1) return;
  const size = info?.size ?? [g.img.nw, g.img.nh];
  const view = viewOnImage(g.img, size);
  const k = size[0] / g.img.w; // screenshot px per frame px
  const win = [(g.win.x - g.img.x) * k, (g.win.y - g.img.y) * k, (g.win.x + g.win.w - g.img.x) * k, (g.win.y + g.win.h - g.img.y) * k];
  const hold = (s.holds ?? []).find((h) => t >= h.from - 1e-3 && t <= h.to + 1e-3) ?? null;
  const subject = hold?.subject ?? null;
  const blocks = info && subject ? researchBlocks(ix, info) : [];
  const c = frameCheck(view, { size, boxes: info ? researchBoxes(ix, info) : [], win, blocks, subject, own: subject ? ownBlocks(blocks, hold.items ?? subject, hold.target ?? []) : [] });
  const ids = hold?.target ?? [];
  const crop = ids.length === 1 && /^sec:/.test(ids[0]) && !/-sec\d+@/.test(shot.source.image) ? ix.ids.get(ids[0])?.crop?.path : null;
  const { errors, warnings } = frameIssues(c, { crop });
  const once = (list, add, hint) => {
    for (const m of list) {
      const key = `${s.id}|${hold?.key ?? "-"}|${m}`;
      if (uiSeen.has(key)) continue;
      uiSeen.add(key);
      add(`${s.id}@${t.toFixed(2)}s: ${m}${hint}`);
    }
  };
  once(errors, err, ` — ${hold?.target ? "frame a larger group of items (camera target)" : "use camera target (it frames whole lines and boxes) or move the rect"}`);
  once(warnings, warn, "");
  report.metrics.ui_cut_checks = (report.metrics.ui_cut_checks ?? 0) + 1;
}

// text drawn over a screenshot (typed text, badges): its visible glyphs, the box it must stay in, and the frame
const OVERLAY_TEXT = (id) => `(() => {
  const out = [];
  for (const el of document.querySelectorAll("#${id} [data-qa-in]")) {
    const parts = el.querySelectorAll(".ov-ch").length ? [...el.querySelectorAll(".ov-ch")] : [el];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of parts) {
      let o = 1;
      for (let e = p; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") { o = 0; break; } o *= +cs.opacity; }
      if (o < 0.5) continue;
      const r = document.createRange(); r.selectNodeContents(p);
      const b = r.getBoundingClientRect();
      if (b.width < 0.5) continue;
      x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom);
    }
    if (x1 < x0) continue;
    const ref = el.dataset.qaIn === "frame" ? null : document.getElementById(el.dataset.qaIn);
    const f = ref ? ref.getBoundingClientRect() : null;
    out.push({ text: el.textContent.trim().slice(0, 32), kind: ref ? "typed text" : "badge", box: [x0, y0, x1, y1], field: f ? [f.left, f.top, f.right, f.bottom] : null });
  }
  return out;
})()`;

/** Typed text stays inside its field and the frame; a badge inside the frame (both scale with the camera). */
const ovSeen = new Set();
async function checkOverlayText(film, s, t) {
  const err1 = (m) => { const k = `${s.id}|${m.replace(/^\S+@[\d.]+s: /, "").replace(/ \d+ px /, " ")}`; if (!ovSeen.has(k)) { ovSeen.add(k); err(m); } };
  for (const o of await film.page.evaluate(OVERLAY_TEXT(s.id))) {
    const [x0, y0, x1, y1] = o.box, tol = 1.5;
    if (o.field) {
      const [fx0, fy0, fx1, fy1] = o.field;
      const over = { left: fx0 - x0, top: fy0 - y0, right: x1 - fx1, bottom: y1 - fy1 };
      const worst = Object.entries(over).sort((a, b) => b[1] - a[1])[0];
      if (worst[1] > tol) err1(`${s.id}@${t.toFixed(2)}s: the ${o.kind} "${o.text}" runs ${Math.round(worst[1])} px out of its field (${worst[0]}): typed text is set at most ${TYPE_MAX}× the field's own font size and must fit the field — shorten it`);
    }
    const out = { left: -x0, top: -y0, right: x1 - 1920, bottom: y1 - 1080 };
    const worst = Object.entries(out).sort((a, b) => b[1] - a[1])[0];
    if (worst[1] > tol) err1(`${s.id}@${t.toFixed(2)}s: the ${o.kind} "${o.text}" runs ${Math.round(worst[1])} px past the frame edge (${worst[0]}) — frame the field with room around it`);
  }
}

// end card decor: the corners of each tile's drawn part (object-fit: contain), as the browser places them (rotation included)
const DECOR_QUADS = (id) => `(() => [...document.querySelectorAll("#${id} [data-qa=decor]")].map((d) => {
  const f = d.querySelector(".decor-f");
  if (!f || +getComputedStyle(f).opacity < 0.5) return null;
  const size = d.offsetWidth, a = +d.dataset.aspect || 1;
  const cw = a >= 1 ? size : size * a, ch = a >= 1 ? size / a : size;
  const pts = [[(size - cw) / 2, (size - ch) / 2], [(size + cw) / 2, (size - ch) / 2], [(size + cw) / 2, (size + ch) / 2], [(size - cw) / 2, (size + ch) / 2]].map(([x, y]) => {
    const p = document.createElement("div");
    p.style.cssText = "position:absolute;width:0;height:0;left:" + x + "px;top:" + y + "px";
    f.appendChild(p);
    const r = p.getBoundingClientRect();
    p.remove();
    return [r.left, r.top];
  });
  return { id: d.id, quad: pts };
}).filter(Boolean))()`;

/** Every decor element shows at least DECOR_VISIBLE of itself inside the frame (a corner peeking in reads as a fragment). */
async function checkDecor(film, s, t) {
  for (const d of await film.page.evaluate(DECOR_QUADS(s.id))) {
    const share = insideShare(d.quad);
    (report.metrics.decor ??= []).push({ shot: s.id, decor: d.id, visible: +share.toFixed(3) });
    if (share < DECOR_VISIBLE) err(`${s.id}@${t.toFixed(2)}s: decor ${d.id} shows only ${Math.round(share * 100)}% of itself inside the frame (needs ≥ ${DECOR_VISIBLE * 100}%)`);
  }
}

// everything with a minimum rendered size (data-min-px: the end card's tagline and address must read on a phone)
const MIN_PX = (id) => `(() => [...document.querySelectorAll("#${id} [data-min-px]")].map((e) => {
  const scale = e.offsetHeight ? e.getBoundingClientRect().height / e.offsetHeight : 1;
  return { text: e.textContent.trim().slice(0, 40), min: +e.dataset.minPx, px: parseFloat(getComputedStyle(e).fontSize) * scale };
}))()`;

// centred lines (data-cx): where their ink sits — the first and last glyph's own side bearings measured in the page font
const CENTRED = (id) => `(() => {
  const g = document.createElement("canvas").getContext("2d");
  const vis = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.5) return false; } return true; };
  return [...document.querySelectorAll("#${id} .tline[data-cx]")].filter(vis).map((l) => {
    const toks = [...l.querySelectorAll(":scope > .tok")].filter((t) => t.tagName !== "IMG");
    if (!toks.length) return null;
    const first = toks[0], last = toks.at(-1);
    const r0 = first.getBoundingClientRect(), r1 = last.getBoundingClientRect();
    const cs = getComputedStyle(l), scale = l.offsetHeight ? l.getBoundingClientRect().height / l.offsetHeight : 1;
    g.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
    const a = [...first.textContent][0], z = [...last.textContent.trimEnd()].at(-1);
    const mL = g.measureText(a), mR = g.measureText(z);
    const inkL = r0.left - mL.actualBoundingBoxLeft * scale, inkR = r1.right - (mR.width - mR.actualBoundingBoxRight) * scale;
    return { text: l.textContent.trim().slice(0, 32), cx: +l.dataset.cx, centre: (inkL + inkR) / 2, em: parseFloat(cs.fontSize) * scale };
  }).filter(Boolean);
})()`;

// hand-drawn annotations: sample points along every path of the shot
const ANNOTS = (id) => `(() => [...document.querySelectorAll("#${id} .annot path[data-kind]")].map((p) => {
  const n = 160, L = p.getTotalLength(), pts = [];
  for (let i = 0; i <= n; i++) { const q = p.getPointAtLength((L * i) / n); pts.push([q.x, q.y]); }
  return { kind: p.dataset.kind, target: p.dataset.target, points: pts };
}))()`;

/** Annotations never run through letters: a circle crosses no glyph at all, a strike / squiggle none but its target's. */
async function checkAnnotations(film, s, t, texts) {
  const paths = await film.page.evaluate(ANNOTS(s.id));
  if (!paths.length) return;
  const words = texts.filter((x) => x.shot === s.id && !x.decor && x.line).map((x) => ({ text: x.text, box: inkBox(x, x.m, x.scale) }));
  for (const p of paths) {
    const bare = (w) => w.replace(/[.,!?;:，。！？；：]+$/, "");
    // the target's own words (a strike crosses them, a squiggle may touch their descenders)
    const own = (w) => p.kind !== "circle" && bare(w.text) && p.target.includes(bare(w.text));
    const crossed = pathCrossings(p.points, words).filter((w) => !own(w));
    if (crossed.length) err(`${s.id}@${t.toFixed(2)}s: the ${p.kind} on "${p.target}" runs through ${[...new Set(crossed.map((w) => `"${w.text}"`))].join(", ")}`);
  }
}

/**
 * Composition of a shot's subject: cards on a plate (title + glass cards) and rebuilt UI (the component's contents)
 * must not be cut by the frame, should fill a fair share of the safe area and sit near the centre.
 */
const SUBJECT = (id, type) => `(() => {
  const vis = (el) => { let o = 1; for (let e = el; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden") return 0; o *= +cs.opacity; } return o; };
  // what overflow:hidden ancestors let through (an ellipsised preview's text range runs on past its clip)
  const clip = (el, r) => {
    let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    // (only clips inside the shot: the shot and the stage clip at the frame, and the frame is what we test against)
    for (let e = el; e && e !== document.body && !e.classList.contains("shot"); e = e.parentElement) {
      if (getComputedStyle(e).overflow === "visible") continue;
      const c = e.getBoundingClientRect();
      x0 = Math.max(x0, c.left); y0 = Math.max(y0, c.top); x1 = Math.min(x1, c.right); y1 = Math.min(y1, c.bottom);
    }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  };
  const rect = (r, what, text, el) => ({ x: r.x, y: r.y, w: r.width, h: r.height, what, text, part: el.closest(".pc-body, .glass") ? "body" : el.closest(".tline") ? "title" : "ui" });
  const sec = document.getElementById("${id}");
  if (!sec) return [];
  const root = "${type}" === "plate_cards" ? sec : sec.querySelector(".cmp");
  if (!root) return [];
  const out = [];
  for (const e of root.querySelectorAll("*")) {
    if (vis(e) < 0.3 || (e.closest("svg") && e.tagName.toLowerCase() !== "svg")) continue;
    if ("${type}" === "plate_cards" && !e.closest(".tline, .pc-body, .glass")) continue; // the plate is the background
    // text: the box of the words themselves, not of their (often full-width) block
    const cs = getComputedStyle(e);
    const bg = cs.backgroundColor, painted = (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") || cs.boxShadow !== "none" || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor !== "rgba(0, 0, 0, 0)");
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      const r = document.createRange(); r.selectNodeContents(e);
      const b = clip(e, r.getBoundingClientRect());
      if (b.width > 2 && b.height > 2) out.push(rect(b, e.textContent.trim().slice(0, 30), true, e));
    }
    // shapes: images, icons, and boxes that paint something (cards, tiles, input fields …)
    if (painted || /^(IMG|svg)$/i.test(e.tagName)) { const b = clip(e.parentElement, e.getBoundingClientRect()); if (b.width > 4 && b.height > 4) out.push(rect(b, e.tagName.toLowerCase(), false, e)); }
  }
  return out;
})()`;

// one-column cards (list, checklist): how much of the card's inner width its rows use
const CARD_FILL = (id) => `(() => [...document.querySelectorAll("#${id} .pc-body .glass")].map((c) => {
  if (+getComputedStyle(c).opacity < 0.3) return null;
  const box = c.getBoundingClientRect();
  let x0 = Infinity, x1 = -Infinity;
  for (const e of c.querySelectorAll(".gl-row > *")) {
    const r = e.getBoundingClientRect();
    if (r.width < 1) continue;
    let w = r;
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.querySelector("div")) { const g = document.createRange(); g.selectNodeContents(e); w = g.getBoundingClientRect(); }
    x0 = Math.min(x0, w.left); x1 = Math.max(x1, w.right);
  }
  const scale = c.offsetWidth ? box.width / c.offsetWidth : 1;
  return x1 > x0 ? { card: [box.left, box.right], content: [x0, x1], pad: 48 * scale } : null;
}).filter(Boolean))()`;
/** A one-column card's rows should use most of its width: short rows on a wide card leave half of it empty. */
const CARD_FILL_MIN = 0.7;
/** A one-column card (list, checklist) under its title should fill at least this share of the area's height. */
const CARDS_MIN_HEIGHT = 0.5;

async function checkComposition(film, s, t) {
  const shot = sb2.shots.find((x) => x.id === s.id);
  const rebuilt = s.type === "ui_shot" && shot?.source?.kind === "rebuilt";
  if (s.type !== "plate_cards" && !rebuilt) return;
  const boxes = await film.page.evaluate(SUBJECT(s.id, s.type));
  if (!boxes.length) return;
  const at = `${s.id}@${t.toFixed(2)}s`;
  if (s.type === "plate_cards") {
    // cards under a title: they should fill the area between the title and the bottom safe edge, not float in it
    const title = boxes.filter((b) => b.part === "title"), body = boxes.filter((b) => b.part === "body");
    const top = (title.length ? Math.max(...title.map((b) => b.y + b.h)) : 96) + 40;
    const area = { x: 96, y: top, w: 1728, h: 1080 - 96 - top };
    const c = composition(body.map((b) => ({ ...b, y: b.y - area.y + 96, x: b.x })), { W: 1920, H: area.h + 192, safe: 96 });
    (report.metrics.composition ??= []).push({ shot: s.id, share: +c.share.toFixed(3), off: [+c.offX.toFixed(3), +c.offY.toFixed(3)] });
    const cutText = c.cut.filter((b) => b.text);
    if (cutText.length) err(`${at}: the frame edge cuts text in half: ${[...new Set(cutText.map((b) => `"${b.what}"`))].slice(0, 3).join(", ")}`);
    // a list or checklist card is as narrow as its rows: it fills the area when it fills its height
    const oneColumn = ["list", "checklist"].includes(shot.layout);
    const hShare = c.union ? c.union[3] / area.h : 0;
    if (oneColumn ? hShare < CARDS_MIN_HEIGHT : c.share < CARDS_MIN) warn(`${at}: the cards fill only ${Math.round((oneColumn ? hShare : c.share) * 100)}% of the area under the title (${oneColumn ? "of its height, " : ""}< ${(oneColumn ? CARDS_MIN_HEIGHT : CARDS_MIN) * 100}%): they float small on the plate`);
    if (["list", "checklist"].includes(shot.layout)) for (const f of await film.page.evaluate(CARD_FILL(s.id))) {
      const inner = f.card[1] - f.card[0] - 2 * f.pad, used = (f.content[1] - f.content[0]) / Math.max(1, inner);
      (report.metrics.card_fill ??= []).push({ shot: s.id, used: +used.toFixed(3) });
      if (used < CARD_FILL_MIN) warn(`${at}: the card's rows use only ${Math.round(used * 100)}% of its width (< ${CARD_FILL_MIN * 100}%): the rest of the card is empty`);
    }
    if (c.offY > SUBJECT_OFF.y) warn(`${at}: the cards sit ${c.union && c.union[1] + c.union[3] / 2 < (area.h + 192) / 2 ? "high" : "low"} in the area under the title, leaving ${Math.round(c.offY * 200)}% of it empty on one side`);
    return;
  }
  const c = composition(boxes);
  (report.metrics.composition ??= []).push({ shot: s.id, share: +c.share.toFixed(3), off: [+c.offX.toFixed(3), +c.offY.toFixed(3)] });
  // a push-in may leave panels and other parts outside the frame; cutting a line of text in half is the defect
  const cutText = c.cut.filter((b) => b.text && b.x + b.w > 2 && b.x < 1918 && b.y + b.h > 2 && b.y < 1078);
  if (cutText.length) err(`${at}: the frame edge cuts text in half: ${[...new Set(cutText.map((b) => `"${b.what}"`))].slice(0, 3).join(", ")} — frame all of it (camera rect) or less of it`);
  if (c.share < SUBJECT_MIN) warn(`${at}: the subject fills only ${Math.round(c.share * 100)}% of the safe area (< ${SUBJECT_MIN * 100}%): it floats small in the frame — push the camera in, or use a layout that fills the frame`);
  if (c.offX > SUBJECT_OFF.x || c.offY > SUBJECT_OFF.y) warn(`${at}: the subject sits off-centre (${Math.round(c.offX * 100)}% / ${Math.round(c.offY * 100)}% of the frame from the centre) — frame it centred`);
}

let ix = indexResearch(null);
async function layoutStage() {
  if (!manifest) { err("film/manifest.json missing — run build first"); return; }
  ix = indexResearch(exists(P.researchJSON) ? readJSON(P.researchJSON) : null);
  const film = await openFilm(P.film);
  const shotsDir = join(P.qa, "frames");
  mkdirSync(shotsDir, { recursive: true });
  const sheet = [];
  let samples = 0;
  try {
    // words vs the plan: static positions, checked once for the whole film
    let lines = 0;
    for (const l of await film.page.evaluate(TOKENS)) {
      lines++;
      for (const msg of tokenProblems(l.tokens)) err(`${l.shot} ${l.line}: ${msg}`);
    }
    report.metrics.text_lines_checked = lines;
    const measured = await film.page.evaluate(MEASURED);
    for (const m of measured) { const why = measuredMismatch(m); if (why) err(`${m.shot} "${m.text}": ${why}`); }
    report.metrics.measured_texts_checked = measured.length;
    for (const s of manifest.shots) {
      const end = s.end_s - 0.2;
      const t1 = Math.min(Math.max(s.settled_at + 0.05, s.start_s + 0.1), end);
      const times = [t1, Math.min(end, (t1 + end) / 2)];
      for (const [k, t] of times.entries()) {
        await film.seek(t);
        const png = join(shotsDir, `${String(s.index).padStart(2, "0")}-${s.id}-${k}.png`);
        await film.page.screenshot({ path: png });
        if (k === 0) sheet.push({ src: png, label: `${s.index} ${s.id} ${s.type} ${s.start_s.toFixed(2)}s` });
        const texts = await film.page.evaluate(TEXTS);
        const raw = rgbOf(png);
        const px = (x, y) => { const xi = Math.min(1919, Math.max(0, Math.round(x))), yi = Math.min(1079, Math.max(0, Math.round(y))); const o = (yi * 1920 + xi) * 3; return [raw[o], raw[o + 1], raw[o + 2]]; };
        samples++;
        const own = texts.filter((x) => x.shot === s.id);
        for (const tx of own) {
          if (tx.decor) continue;
          const where = `${s.id}@${t.toFixed(2)}s "${tx.text}"`;
          // window chrome (the browser frame's address field) scales with its screenshot like the screenshot's own
          // text and carries no message: exempt from the 28px rule
          if (tx.font < 27.5 && !tx.chrome) (tx.cam ? warn : err)(`${where}: rendered font ${tx.font.toFixed(1)}px < 28px`);
          if (tx.cam) continue;
          const safe = 96 - 1;
          if (tx.x < safe || tx.y < safe || tx.x + tx.w > 1920 - safe || tx.y + tx.h > 1080 - safe) err(`${where}: outside the 96px safe area [${tx.x.toFixed(0)},${tx.y.toFixed(0)},${tx.w.toFixed(0)},${tx.h.toFixed(0)}]`);
          // contrast: text colour vs median of 8 samples just outside the text box
          const pts = [[tx.x - 6, tx.y + tx.h / 2], [tx.x + tx.w + 6, tx.y + tx.h / 2], [tx.x + tx.w / 2, tx.y - 6], [tx.x + tx.w / 2, tx.y + tx.h + 6],
            [tx.x - 6, tx.y - 6], [tx.x + tx.w + 6, tx.y - 6], [tx.x - 6, tx.y + tx.h + 6], [tx.x + tx.w + 6, tx.y + tx.h + 6]].map(([x, y]) => px(x, y));
          const med = tx.qaBg ? [1, 3, 5].map((i) => parseInt(tx.qaBg.slice(i, i + 2), 16)) : [0, 1, 2].map((c) => pts.map((p) => p[c]).sort((a, b) => a - b)[4]);
          const { rgb, a } = parseRGB(tx.color);
          const fg = rgb.map((v, i) => v * a + med[i] * (1 - a));
          const cr = contrast(hex(fg), hex(med));
          const need = tx.font >= 48 ? 3 : 4.5;
          if (cr < need) {
            const onMedia = ["plate_title", "plate_cards", "broll_caption", "device_on_plate"].includes(tx.type);
            (onMedia ? warn : err)(`${where}: contrast ${cr.toFixed(2)} < ${need}`);
          }
        }
        // overlaps between different lines, by the glyphs' ink boxes (font ascent/descent margins do not count)
        const solid = own.filter((x) => !x.decor && !x.cam).map((x) => ({ ...x, ink: inkBox(x, x.m, x.scale) }));
        for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
          const A = solid[i], B = solid[j];
          if (A.line && A.line === B.line) continue;
          if (textsOverlap(A, B)) err(`${s.id}@${t.toFixed(2)}s: text "${A.text}" overlaps "${B.text}"`);
        }
        if (k === 0) await checkLogos(film, s, t, raw);
        if (k === 0 && (s.type === "end_card" || s.type === "pill_burst")) await checkDecor(film, s, t);
        // the phone's camera sits in its status bar, never over the screenshot (the page header and product name)
        if (s.type === "device_on_plate") {
          const d = await film.page.evaluate((id) => { const a = document.querySelector(`#${id} [data-qa=device-camera]`), b = document.querySelector(`#${id} [data-qa=device-content]`); if (!a || !b) return null; const r = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return { cam: [r.left, r.top, r.right, r.bottom], content: [q.left, q.top, q.right, q.bottom] }; }, s.id);
          if (d && d.cam[3] > d.content[1] + 0.5 && d.cam[1] < d.content[3] && d.cam[2] > d.content[0] && d.cam[0] < d.content[2]) err(`${s.id}@${t.toFixed(2)}s: the phone's camera covers the screenshot (it must sit in the status bar above it)`);
        }
        // a centred line sits centred on what it draws (a full-width "，" at its end leaves half its box empty)
        if (k === 0) for (const c of await film.page.evaluate(CENTRED(s.id))) {
          const off = c.centre - c.cx;
          if (Math.abs(off) > 0.12 * c.em) warn(`${s.id}@${t.toFixed(2)}s "${c.text}": the line's ink sits ${Math.abs(off).toFixed(0)} px (${(Math.abs(off) / c.em).toFixed(2)} em) ${off < 0 ? "left" : "right"} of the centre`);
        }
        if (k === 0) for (const m of await film.page.evaluate(MIN_PX(s.id))) if (m.px < m.min - 0.05) err(`${s.id}@${t.toFixed(2)}s "${m.text}": rendered at ${m.px.toFixed(1)}px, the minimum here is ${m.min}px`);
        if (s.type === "statement") await checkAnnotations(film, s, t, texts);
        if (s.type === "ui_shot") { await checkUiFrame(film, s, t); await checkOverlayText(film, s, t); }
        if (k === 0) await checkComposition(film, s, t);
      }
      if (s.type === "montage") await checkMontage(film, s);
      // every camera hold of a screenshot shot is judged once it has settled (the per-shot samples above may miss one)
      for (const h of s.holds ?? []) {
        const th = Math.min(h.to - 0.02, h.from + 0.1);
        if (h.to - h.from < 0.25 || times.some((x) => Math.abs(x - th) < 0.15)) continue;
        await film.seek(th);
        await checkUiFrame(film, s, th);
      }
      // typed text and badges once everything is on screen (the shot's last moment)
      if (s.type === "ui_shot" && (sb2.shots.find((x) => x.id === s.id)?.overlays ?? []).length) {
        await film.seek(end);
        await checkOverlayText(film, s, end);
      }
    }
    if (film.consoleErrors.length) film.consoleErrors.slice(0, 5).forEach((e) => err(`console: ${e}`));
    if (every) {
      const dir = join(P.qa, "frames-every");
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const frames = [];
      for (const [i, t] of everyTimes(manifest.total_seconds, every).entries()) {
        await film.seek(t);
        const png = join(dir, `${String(i).padStart(4, "0")}.png`);
        await film.page.screenshot({ path: png });
        frames.push({ src: png, label: labelAt(t) });
      }
      sheets(frames, `sheet-layout-every-${every}s`);
      rmSync(dir, { recursive: true, force: true }); // the sheets are the deliverable; full-size frames would add ~25 MB
    }
  } finally { await film.close(); }
  contactSheet(sheet, join(P.qa, "sheet-layout.png"));
  report.metrics.layout_samples = samples;
  info(`contact sheet: qa/sheet-layout.png (${sheet.length} shots)`);
}

// ---------------------------------------------------------------- final
function finalStage() {
  if (!manifest) { err("film/manifest.json missing — run build first"); return; }
  const video = args.video ?? renderedFilm(P, sb.meta.product, args.res ?? "1080p");
  if (!existsSync(video)) { err(`${video} not found — run render.mjs first (or pass --video)`); return; }
  info(`video: ${video}`);
  const meta = ffprobe(video);
  const want = manifest.total_frames;
  const frames = meta.video.frames ?? Math.round(meta.duration * fps);
  report.metrics.frames = frames; report.metrics.planned_frames = want;
  if (Math.abs(frames - want) > 1) err(`duration ${frames} frames vs planned ${want} (> 1 frame)`);
  if (meta.video.fps !== "30/1") err(`fps ${meta.video.fps} ≠ 30`);
  const res = { "1080p": [1920, 1080], "2k": [2560, 1440], "4k": [3840, 2160] }[args.res ?? "1080p"];
  if (meta.video.width !== res[0] || meta.video.height !== res[1]) err(`resolution ${meta.video.width}×${meta.video.height} ≠ ${res.join("×")}`);
  if (meta.video.pix_fmt !== "yuv420p") err(`pix_fmt ${meta.video.pix_fmt} ≠ yuv420p`);
  if (sb.music.source !== "none" && !meta.audio) err("music expected but the MP4 has no audio stream");

  // black frames (pure black only), skipping dark-by-design cold_open / divider
  const darkSpans = manifest.shots.filter((s) => ["cold_open", "divider"].includes(s.type)).map((s) => [s.start_s, s.end_s]);
  const bd = spawnSync("ffmpeg", ["-hide_banner", "-i", video, "-vf", "blackdetect=d=0.2:pic_th=0.98:pix_th=0.02", "-an", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr;
  const blacks = [...bd.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]])
    .filter(([a, b]) => !darkSpans.some(([x, y]) => a >= x - 0.05 && b <= y + 0.05));
  blacks.forEach(([a, b]) => err(`black segment ${a.toFixed(2)}–${b.toFixed(2)} s`));

  // freezes ≥ 3 s outside the end card
  const fz = spawnSync("ffmpeg", ["-hide_banner", "-i", video, "-vf", "freezedetect=n=0.0005:d=3", "-an", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr;
  const endCard = manifest.shots.at(-1);
  // a freeze still running when the video ends has a start and no end
  const freezes = [];
  for (const m of fz.matchAll(/freeze_(start|end): ([\d.]+)/g)) {
    if (m[1] === "start") freezes.push([+m[2], meta.duration]);
    else if (freezes.length) freezes.at(-1)[1] = +m[2];
  }
  freezes.filter(([a]) => a < endCard.start_s - 0.05).forEach(([a, b]) => warn(`frozen ${a.toFixed(2)}–${b.toFixed(2)} s`));
  // the end card keeps a slow push-in after it lands; a still end card for seconds reads as a frozen film
  freezes.filter(([a, b]) => a >= endCard.start_s - 0.05 && b - a >= 4).forEach(([a, b]) => warn(`end card frozen ${a.toFixed(2)}–${b.toFixed(2)} s (${(b - a).toFixed(1)} s without motion)`));

  // hard cuts vs the planned cut frames
  const sc = spawnSync("ffmpeg", ["-hide_banner", "-i", video, "-vf", "select='gt(scene,0.3)',showinfo", "-an", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 }).stderr;
  const detected = [...sc.matchAll(/pts_time:([\d.]+)/g)].map((m) => Math.round(+m[1] * fps));
  const planned = manifest.cuts;
  const near = (f, list) => list.some((g) => Math.abs(g - f) <= 1);
  const matched = detected.filter((f) => near(f, planned));
  const recalled = planned.filter((f) => near(f, detected));
  const exact = detected.filter((f) => planned.includes(f));
  report.metrics.cuts = { detected: detected.length, planned: planned.length, detected_on_plan: matched.length, precision: detected.length ? matched.length / detected.length : 1, recall: planned.length ? recalled.length / planned.length : 1, exact_frame: exact.length, unplanned: detected.filter((f) => !near(f, planned)), missed: planned.filter((f) => !near(f, detected)) };
  if (report.metrics.cuts.precision < 0.95) err(`only ${(report.metrics.cuts.precision * 100).toFixed(1)}% of detected cuts are within 1 frame of a planned cut (need ≥ 95%)`);
  // second detector for low-contrast cuts (porcelain → porcelain): per-frame mean abs difference on
  // a 160×90 grey proxy; a planned cut counts as confirmed when its frame difference is a clear spike.
  const gray = execFileSync("ffmpeg", ["-v", "error", "-i", video, "-vf", "scale=160:90,format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  const n = Math.floor(gray.length / 14400);
  const d = new Float64Array(n);
  for (let f = 1; f < n; f++) { let acc = 0; for (let i = 0; i < 14400; i++) acc += Math.abs(gray[f * 14400 + i] - gray[(f - 1) * 14400 + i]); d[f] = acc / 14400; }
  // edge bands: a browser that gives HyperFrames a smaller page than the frame (a full Chrome keeping room for a window
  // frame, lib/hf.mjs renderViewport) leaves a strip of pure black along an edge, cutting through whatever runs there.
  // On the 160×90 proxy: the outermost row / column is pure black while the one ~10% further in carries content. A
  // dark plate or a vignette fades to near-black instead, so it does not count.
  const bands = edgeBands(gray, n);
  for (const [edge, cut] of Object.entries(bands)) {
    report.metrics[`edge_band_${edge}`] = cut;
    if (cut >= edgeBandLimit(n)) err(`a pure-black band runs along the ${edge} edge in ${cut} frames, cutting off the picture: the browser gave HyperFrames a smaller page than the frame — run the skill folder's scripts/doctor.mjs ("render page 1920×1080") and render again`);
  }
  const spike = (f) => f > 0 && f < n && d[f] > 0.3 && d[f] >= 1.8 * Math.max(d[f - 1] ?? 0, d[f + 1] ?? 0, 0.05);
  const confirmed = planned.filter((f) => spike(f));
  report.metrics.cuts.confirmed_by_frame_diff = confirmed.length;
  report.metrics.cuts.recall_combined = planned.length ? planned.filter((f) => near(f, detected) || spike(f)).length / planned.length : 1;
  // boundaries that should be visible (large change across the cut): each must be confirmed by the scene detector or
  // by a frame-difference spike on its planned frame. The scene detector alone misses light-to-light cuts (a known
  // blind spot), so its own recall is reported, not judged.
  const shouldDetect = planned.filter((f) => f < n && d[f] >= 8);
  const rec = shouldDetect.length ? shouldDetect.filter((f) => near(f, detected)).length / shouldDetect.length : 1;
  const unconfirmed = shouldDetect.filter((f) => !near(f, detected) && !spike(f));
  const recC = shouldDetect.length ? 1 - unconfirmed.length / shouldDetect.length : 1;
  report.metrics.cuts.should_detect = shouldDetect.length;
  report.metrics.cuts.recall_detectable = rec;
  report.metrics.cuts.recall_detectable_combined = recC;
  if (recC < 0.9) warn(`only ${(recC * 100).toFixed(1)}% of clearly visible planned cuts were confirmed (want ≥ 90%); unconfirmed cut frames: ${unconfirmed.join(", ")} — check them in a --every sheet (SKILL.md troubleshooting: "planned cuts")`);
  else if (rec < 0.9) info(`scene detector found ${(rec * 100).toFixed(1)}% of the clearly visible cuts; the others (light-to-light cuts it cannot see) are confirmed by frame-difference spikes`);
  const still = planned.filter((f) => !near(f, detected) && !spike(f));
  if (still.length) info(`planned cuts without a visible spike (near-identical frames across the cut): ${still.join(", ")}`);
  if (report.metrics.cuts.missed.length) info(`planned cuts not detected by scene>0.3 (similar frames across the cut): ${report.metrics.cuts.missed.join(", ")}`);

  // phrase end + beat alignment of the plan itself
  if (!manifest.virtual_grid && exists(P.beats)) {
    const b = readJSON(P.beats);
    report.metrics.end_on_phrase = ((manifest.end_beat - (b.downbeat_phase ?? 0)) % 8 + 8) % 8 === 0;
    if (!report.metrics.end_on_phrase) warn(`film end (beat #${manifest.end_beat}) is not on an 8-beat phrase boundary`);
    const lag = manifest.shots.slice(1).map((s) => s.start_frame - b.beats[s.beat_start] * fps);
    report.metrics.cut_lag_frames = { min: Math.min(...lag), max: Math.max(...lag) };
    if (Math.min(...lag) < -1e-6 || Math.max(...lag) > 1 + 1e-6) err(`planned cuts not 0–1 frame after their beats: ${JSON.stringify(report.metrics.cut_lag_frames)}`);
  }
  if (sb.music.source !== "none") {
    const l = loudness(video);
    report.metrics.loudness = l;
    if (l.lufs == null || Math.abs(l.lufs + 16) > 1) err(`integrated loudness ${l.lufs} LUFS (want −16 ± 1)`);
    if (l.true_peak != null && l.true_peak > -1.0) err(`true peak ${l.true_peak} dBTP > −1.0`);
  } else info("no music: loudness check skipped");

  const sheet = manifest.shots.map((s) => ({ src: { video, t: Math.min(s.end_s - 0.1, Math.max(s.settled_at + 0.05, s.start_s + 0.1)) }, label: `${s.index} ${s.id} ${s.type} ${s.start_s.toFixed(2)}s` }));
  contactSheet(sheet, join(P.qa, "sheet-final.png"));
  info("contact sheet: qa/sheet-final.png");
  if (every) sheets(everyTimes(Math.min(meta.duration, manifest.total_seconds), every).map((t) => ({ src: { video, t }, label: labelAt(t) })), `sheet-final-every-${every}s`);
}

if (stage === "layout") await layoutStage();
if (stage === "final") finalStage();
beatTable();
report.ok = report.errors.length === 0;
writeJSON(join(P.qa, `report-${stage}.json`), report);
writeJSON(join(P.qa, "report.json"), report);
for (const e of report.errors.slice(0, 40)) console.log(`  error  ${e}`);
for (const w of report.warnings.slice(0, 40)) console.log(`  warn   ${w}`);
for (const i of report.info) console.log(`  info   ${i}`);
if (Object.keys(report.metrics).length) console.log(`  metrics ${JSON.stringify(report.metrics)}`);
console.log(`${report.ok ? "✓" : "✗"} qa --stage ${stage}: ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
process.exit(report.ok ? 0 : 1);
