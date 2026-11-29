// Storyboard validation. Two stages:
//   plan  — structure, provenance, reference syntax; never touches media files
//   build — additionally: every assetRef file exists and meets its spec
import { schemaErrors } from "./schema.mjs";
import {
  STYLE_WHITELIST, collectStrings, contentWords, hasDigit, isCJK, isStyleWord, missingNumbers, missingWords,
} from "./faithfulness.mjs";
import { estimateSeconds } from "./timing.mjs";
import { exists, resolveAsset } from "./util.mjs";
import { ffprobe, imageSize } from "./media-info.mjs";
import { assetRefs } from "./asset-refs.mjs";
import { statBars } from "./stat-bars.mjs";
import { FRAME_H, PAN_SPEED, fixRect, frameCheck, frameErrorCount, frameIssues, itemOnShot, montageFit, montageGaps, ownBlocks, researchBlocks, researchBoxes, screenshotBody, targetRect, visibleRegion, windowBox } from "./framing.mjs";
import { ignoredFields } from "./fields.mjs";
import { phraseStarts, tokenize } from "./words.mjs";
import { agentListLayout, checklistLayout } from "../../engine/components/index.mjs";
import { DECOR_OPAQUE } from "../../engine/scenes/end_card.mjs";
import { readFileSync } from "node:fs";

const CANVAS = [1920, 1080];
const NO_CHAPTER_BEFORE_FIRST_DIVIDER = new Set(["cold_open", "intro_line", "hero_word", "statement"]);
const NO_CHAPTER_AFTER_LAST_CHAPTER = new Set(["statement", "end_card"]);

/** Join phrase parts: a space between latin parts, nothing between CJK parts. */
export const joinWords = (parts) => parts.reduce((acc, w) => (acc && !(isCJK(acc.at(-1)) && isCJK(w[0])) ? `${acc} ${w}` : acc + w), "");

/** Width units: latin char = 1, CJK char = 2 (so "32 latin or 16 CJK" is one limit). */
export const textUnits = (s) => [...s].reduce((n, c) => n + (isCJK(c) ? 2 : 1), 0);

class Report {
  constructor() { this.errors = []; this.warnings = []; this.info = []; }
  error(where, msg) { this.errors.push(`${where}: ${msg}`); }
  warn(where, msg) { this.warnings.push(`${where}: ${msg}`); }
  note(where, msg) { this.info.push(`${where}: ${msg}`); }
}

/** "https://www.example.com/x" → "example.com" (null when not a URL). */
export function hostOf(url) {
  try { return new URL(url).host.replace(/^www\./, "") || null; } catch { return null; }
}

/** The product's own addresses (site hosts): facts, exempt from the cited-copy word check like the product name. */
function siteHosts(sb, R) {
  const hosts = new Set([hostOf(sb.meta?.source_url), hostOf(R?.url), hostOf(R?.final_url), ...(R?.pages ?? []).map((p) => hostOf(p.url))].filter(Boolean));
  return [...hosts];
}

/** Index research for id lookups and image sizes. */
function indexResearch(research) {
  const ids = new Map();
  const shotSizes = new Map();
  if (!research) return { ids, shotSizes, copyText: () => "", allCopy: "" };
  for (const c of research.copy ?? []) ids.set(c.id, c);
  for (const e of research.elements ?? []) ids.set(e.id, e);
  for (const i of research.images ?? []) ids.set(i.id, i);
  for (const l of research.brand?.logo_candidates ?? []) ids.set(l.id, l);
  for (const p of research.pages ?? []) {
    ids.set(p.id, p);
    for (const s of [p.desktop_fold, ...(p.desktop_full ?? [])]) if (s) shotSizes.set(s.path, { size: s.size_px, dpr: s.dpr, offset: s.offset_css, page: p.id });
    for (const s of [p.mobile_fold, ...(p.mobile_full ?? [])]) if (s) shotSizes.set(s.path, { size: s.size_px, dpr: s.dpr, offset: s.offset_css, page: p.id, mobile: true });
  }
  for (const s of research.sections ?? []) {
    ids.set(s.id, s); // sec:N — a framing target (camera.target), never a source id
    if (s.crop) shotSizes.set(s.crop.path, { size: s.crop.size_px, dpr: s.crop.dpr, offset: s.crop.offset_css, page: s.page });
  }
  const copyText = (sourceIds = []) => sourceIds.map((id) => {
    const r = ids.get(id);
    return r ? [r.text, r.alt, r.title, r.url, hostOf(r.url)].filter(Boolean).join(" ") : "";
  }).join("\n");
  const allCopy = [...(research.copy ?? []).map((c) => c.text), research.brand?.name ?? ""].join("\n");
  return { ids, shotSizes, copyText, allCopy };
}

/**
 * Enumerate every on-screen text carrier of the storyboard.
 * Each carrier: { where, strings[], source_ids?, concept?, style?, kind }
 */
export function textCarriers(sb) {
  const out = [];
  const textObj = (where, t) => t && out.push({ where, kind: "text", strings: [t.text], source_ids: t.source_ids, style: !!t.style_word, accent: t.accent, text: t.text });
  textObj("brand.tagline", sb.brand?.tagline);
  out.push({ where: "brand.wordmark", kind: "name", strings: [sb.brand?.wordmark ?? ""] });
  // chapter words are display labels (the divider list): no cited-copy word check, but never a number
  for (const ch of sb.chapters ?? []) out.push({ where: `chapter ${ch.id}.word`, kind: "label", strings: [ch.word] });
  for (const w of sb.divider_list ?? []) if (!(sb.chapters ?? []).some((c) => c.word === w)) out.push({ where: `divider_list "${w}"`, kind: "listword", strings: [w] });
  for (const s of sb.shots ?? []) {
    const at = `shot ${s.id}`;
    if (s.type === "cold_open" && s.name) out.push({ where: `${at}.name`, kind: "name", strings: [s.name] });
    if (s.line) textObj(`${at}.line`, s.line);
    if (s.then) textObj(`${at}.then`, s.then);
    if (s.title) textObj(`${at}.title`, s.title);
    (s.lines ?? []).forEach((l, i) => textObj(`${at}.lines[${i}]`, l));
    if (s.type === "hero_word") out.push({ where: `${at}.word`, kind: "hero", strings: [s.word], source_ids: s.then?.source_ids, style: !!s.then?.style_word });
    const cards = [...(s.cards ?? []), ...(s.swaps ?? []).flatMap((w) => w.cards)];
    cards.forEach((c, i) => out.push({ where: `${at}.card[${i}]`, kind: "card", strings: [c.label, c.text, c.value, ...(c.bars ?? []).flatMap((b) => [b.label, b.value])].filter(Boolean), source_ids: c.source_ids, concept: c.concept }));
    if (s.type === "pill_burst") out.push({ where: `${at}.steps`, kind: "pill", strings: s.steps, source_ids: s.source_ids });
    if (s.source?.kind === "rebuilt") out.push({ where: `${at}.source.data`, kind: "rebuilt", strings: collectStrings(s.source.data), source_ids: s.source.source_ids, concept: s.source.concept });
    (s.overlays ?? []).forEach((o, i) => o.text && out.push({ where: `${at}.overlays[${i}]`, kind: "overlay", strings: [o.text], source_ids: o.source_ids, concept: o.concept }));
    if (s.type === "omt") out.push({ where: `${at}.words`, kind: "omt", strings: [joinWords(s.words ?? ["One", "More Thing"])] });
  }
  return out;
}

function checkProvenance(sb, R, ix, rep) {
  const product = sb.meta.product;
  const crossLang = R && R.language && !sameLang(R.language, sb.meta.language);
  if (crossLang) {
    // the site may offer the film's language: then research it in that language (its copy, screenshots and ids)
    const offered = (R.languages ?? []).find((l) => l.code && sameLang(l.code, sb.meta.language));
    rep.warn("language", `storyboard ${sb.meta.language} vs site ${R.language}: content-word check skipped, numbers still checked${offered ? ` — the site offers ${offered.code}${offered.via ? ` (${offered.via})` : ""}: re-run research with --locale ${sb.meta.language} into the film's research folder so copy, screenshots and ids are in the film's language` : " — every line must still say only what the cited copy says, translated"}`);
  }
  const hosts = siteHosts(sb, R);
  const exempt = [product, sb.brand?.wordmark ?? "", ...hosts, ...STYLE_WHITELIST.map((w) => w.replace("{product}", product))];
  // the site's own address is a fact: drop it (with any scheme / www. / path) before checking words and numbers
  const hostRe = hosts.length ? new RegExp(`(?:https?://)?(?:www\\.)?(?:${hosts.map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:/[^\\s]*)?`, "gi") : null;
  const withoutHosts = (t) => (hostRe ? t.replace(hostRe, " ") : t);
  for (const c of textCarriers(sb)) {
    if (c.kind === "name" && [product, R?.brand?.name].includes(c.strings[0])) continue; // the product's own name
    if (c.kind === "label") {
      for (const s of c.strings) if (hasDigit(s)) rep.error(c.where, `"${s}" is a chapter label: no numbers (numbers belong in cited lines)`);
      continue;
    }
    if (c.kind === "name" || c.kind === "listword") {
      for (const s of c.strings) for (const n of missingNumbers(s, ix.allCopy)) rep.error(c.where, `number "${n}" not found anywhere in research copy`);
      continue;
    }
    if (c.kind === "omt") {
      if (!isStyleWord(c.strings[0], product)) rep.error(c.where, `"${c.strings[0]}" must be a style phrase (One More Thing / 还有一件事)`);
      continue;
    }
    if (c.style) {
      for (const s of c.strings) if (!isStyleWord(s, product)) rep.error(c.where, `style_word text "${s}" is not in the whitelist`);
      continue;
    }
    if (c.concept) {
      for (const s of c.strings) if (hasDigit(s)) rep.error(c.where, `concept text may not contain numbers: "${s}"`);
      continue;
    }
    if (!c.source_ids?.length) {
      rep.error(c.where, "on-screen text needs source_ids (or concept: true for illustrative UI text)");
      continue;
    }
    const src = ix.copyText(c.source_ids);
    for (const raw of c.strings) {
      const s = withoutHosts(raw);
      for (const n of missingNumbers(s, src)) rep.error(c.where, `number "${n}" not found verbatim in ${c.source_ids.join(", ")}`);
      if (!crossLang && R) {
        const miss = missingWords(s, src, { lang: sb.meta.language, exempt });
        if (miss.length) rep.warn(c.where, `words not in cited copy: ${miss.join(", ")}`);
      }
    }
  }
}

const sameLang = (a, b) => a.split("-")[0].toLowerCase() === b.split("-")[0].toLowerCase();

function checkRefs(sb, ix, R, rep) {
  const chapterIds = new Set((sb.chapters ?? []).map((c) => c.id));
  const visit = (where, ids) => {
    for (const id of ids ?? []) if (R && !ix.ids.has(id)) rep.error(where, `${id} not found in research.json`);
  };
  visit("brand.tagline", sb.brand?.tagline?.source_ids);
  for (const ch of sb.chapters ?? []) visit(`chapter ${ch.id}`, ch.source_ids);
  for (const c of textCarriers(sb)) visit(c.where, c.source_ids);
  for (const s of sb.shots ?? []) {
    if (s.chapter && !chapterIds.has(s.chapter)) rep.error(`shot ${s.id}`, `unknown chapter "${s.chapter}"`);
    for (const k of s.cursor ?? []) if (/^(el|copy|sec):/.test(k.target ?? "")) visit(`shot ${s.id}.cursor`, [k.target]);
    for (const o of s.overlays ?? []) if (/^(el|copy|sec):/.test(o.target ?? "")) visit(`shot ${s.id}.overlays`, [o.target]);
    for (const k of s.camera ?? []) if (k.target) visit(`shot ${s.id}.camera`, [k.target].flat());
  }
  const ids = new Set();
  for (const s of sb.shots ?? []) {
    if (ids.has(s.id)) rep.error(`shot ${s.id}`, "duplicate shot id");
    ids.add(s.id);
  }
}

function checkAccents(sb, rep) {
  const check = (where, t) => {
    for (const a of t?.accent ?? []) if (!t.text.includes(a)) rep.error(where, `accent "${a}" is not a substring of "${t.text}"`);
  };
  check("brand.tagline", sb.brand?.tagline);
  for (const s of sb.shots ?? []) {
    const at = `shot ${s.id}`;
    for (const k of ["line", "then", "title"]) check(`${at}.${k}`, s[k]);
    (s.lines ?? []).forEach((l, i) => check(`${at}.lines[${i}]`, l));
    const full = (s.lines ?? []).map((l) => l.text).join("\n");
    for (const a of s.annotations ?? []) {
      if (!full.includes(a.target)) { rep.error(`${at}.annotations`, `target "${a.target}" not found in the lines`); continue; }
      // a loop needs room on both sides: a space or the line's edge (the stroke would run through the next letters)
      if (a.kind !== "circle") continue;
      const l = s.lines.find((x) => x.text.includes(a.target));
      const st = l.text.indexOf(a.target), en = st + a.target.length;
      const spaced = (i) => i < 0 || i >= l.text.length || /\s/.test(l.text[i]);
      if (!spaced(st - 1) || !spaced(en)) {
        const word = l.text.slice(l.text.lastIndexOf(" ", st - 1) + 1, (l.text.indexOf(" ", en) + 1 || l.text.length + 1) - 1);
        rep.error(`${at}.annotations`, `circle target "${a.target}" needs a space (or the line's edge) on both sides, or the loop runs through the letters next to it — ${isCJK(a.target) ? "CJK lines have no spaces: use squiggle, or circle a whole line" : `circle the whole word "${word}"`}`);
      }
    }
    if (s.inline_image_after && !full.includes(s.inline_image_after)) rep.error(`${at}.inline_image_after`, `"${s.inline_image_after}" not found in the lines`);
    if (s.type === "hero_word" && !s.then.text.startsWith(s.word)) rep.error(`${at}.word`, `"${s.then.text}" must start with the hero word "${s.word}"`);
  }
}

function checkStructure(sb, rep, { production }) {
  const shots = sb.shots ?? [];
  const chapters = sb.chapters ?? [];
  if (shots[0]?.type !== "cold_open") rep.error("structure", "first shot must be cold_open");
  if (shots.at(-1)?.type !== "end_card") rep.error("structure", "last shot must be end_card");
  shots.forEach((s, i) => {
    if (i > 0 && s.type === "cold_open") rep.error(`shot ${s.id}`, "cold_open only as the first shot");
    if (s.type === "cold_open" && s.beats != null) rep.warn(`shot ${s.id}`, "cold_open beats are ignored (it ends on the first beat >= 1.6 s)");
  });
  // chapters: contiguous, divider first, in order
  const order = [];
  const firstDivider = shots.findIndex((s) => s.type === "divider");
  let lastChapterShot = -1;
  shots.forEach((s, i) => { if (s.chapter) lastChapterShot = i; });
  shots.forEach((s, i) => {
    if (s.chapter) {
      if (order.at(-1) !== s.chapter) {
        if (order.includes(s.chapter)) rep.error(`shot ${s.id}`, `chapter "${s.chapter}" is not contiguous`);
        order.push(s.chapter);
        if (s.type !== "divider") rep.error(`shot ${s.id}`, `first shot of chapter "${s.chapter}" must be its divider`);
      } else if (s.type === "divider") rep.error(`shot ${s.id}`, `chapter "${s.chapter}" has more than one divider`);
    } else {
      const ok = s.type === "omt"
        || (NO_CHAPTER_BEFORE_FIRST_DIVIDER.has(s.type) && (firstDivider < 0 || i < firstDivider))
        || (NO_CHAPTER_AFTER_LAST_CHAPTER.has(s.type) && i > lastChapterShot);
      if (!ok) rep.error(`shot ${s.id}`, `${s.type} must belong to a chapter here`);
      if (s.type === "divider") rep.error(`shot ${s.id}`, "divider needs a chapter");
    }
  });
  const expected = chapters.map((c) => c.id);
  if (order.join() !== expected.join()) rep.error("structure", `chapter order ${order.join(",")} ≠ chapters ${expected.join(",")} (every chapter needs exactly one divider, in order)`);
  // surprise / omt : omt ⇒ surprise chapter exists and omt sits right before its divider
  const surprise = chapters.filter((c) => c.is_surprise);
  const omts = shots.map((s, i) => [s, i]).filter(([s]) => s.type === "omt");
  if (surprise.length > 1) rep.error("chapters", "at most one is_surprise chapter");
  if (surprise.length && chapters.at(-1) !== surprise[0]) rep.error("chapters", "the is_surprise chapter must be last");
  if (omts.length && !surprise.length) rep.error("structure", "omt requires an is_surprise chapter");
  if (surprise.length && omts.length !== 1) rep.error("structure", `an is_surprise chapter requires exactly one omt (found ${omts.length})`);
  if (surprise.length && omts.length === 1) {
    const [, i] = omts[0];
    const next = shots[i + 1];
    if (!(next?.type === "divider" && next.chapter === surprise[0].id)) rep.error(`shot ${omts[0][0].id}`, `omt must sit immediately before the divider of surprise chapter "${surprise[0].id}"`);
  }
  if (sb.divider_list) for (const c of chapters) if (!sb.divider_list.includes(c.word)) rep.error("divider_list", `chapter word "${c.word}" missing from divider_list`);
  if (production) {
    const regular = chapters.length - surprise.length;
    if (regular < 3 || regular > 5) rep.error("chapters", `production films need 3–5 regular chapters (found ${regular})`);
  }
}

function checkBeatsAndText(sb, rep) {
  const lim = (where, text, max, label) => { if (textUnits(text) > max) rep.error(where, `"${text}" too long for ${label} (${textUnits(text)} > ${max} units; CJK counts 2) — split the line or pick a shorter word`); };
  for (const s of sb.shots ?? []) {
    const at = `shot ${s.id}`;
    const b = s.beats;
    const range = (lo, hi) => { if (b < lo || b > hi) rep.error(at, `${s.type} must be ${lo}–${hi} beats (has ${b})`); };
    if (s.type === "divider") range(3, 4);
    if (s.type === "statement") range(1, 8);
    if (s.type === "hero_word") range(4, 6);
    if (s.type === "omt") range(4, 8);
    // one rule everywhere (story-grammar, scene-catalog, schema): 12–48 beats as written; with music the build may
    // nudge it −3…+7 onto a phrase (never below 12) and prints the change
    if (s.type === "end_card") range(12, 48);
    if (s.type === "plate_cards") {
      const cards = [...(s.cards ?? []), ...(s.swaps ?? []).flatMap((w) => w.cards)];
      cards.forEach((c, i) => {
        if (!c.bars) return;
        if (s.layout !== "stat") { rep.error(`${at}.card[${i}].bars`, `bars only apply to layout "stat"`); return; }
        const r = statBars(c);
        if (!r.bars.length) rep.error(`${at}.card[${i}].bars`, `bars need numbers in one unit so their lengths can be proportional: ${r.reason} (drop bars to show the card without them)`);
      });
      if (s.layout === "stat" && s.cards[0] && !s.cards[0].bars) {
        const r = statBars(s.cards[0]);
        rep.note(`${at}.card[0]`, r.bars.length ? `stat bars read from text: ${r.bars.map((b) => `${b.label} ${b.value}`).join(" / ")} (lengths proportional)` : `no stat bars (${r.reason}); add card.bars with comparable values to draw some`);
      }
    }
    if (s.type === "montage") {
      const sum = s.items.reduce((x, it) => x + it.beats, 0);
      if (sum !== b) rep.error(at, `montage item beats sum ${sum} ≠ shot beats ${b}`);
    }
    if (s.type === "statement") s.lines.forEach((l, i) => lim(`${at}.lines[${i}]`, l.text, 32, "a statement line"));
    if (["broll_caption", "device_on_plate"].includes(s.type)) s.lines.forEach((l, i) => lim(`${at}.lines[${i}]`, l.text, 18, "a caption line"));
  }
  for (const c of sb.chapters ?? []) if (textUnits(c.word) > 12 || (isCJK(c.word) && [...c.word].length > 4)) rep.error(`chapter ${c.id}`, `divider word "${c.word}" too long (≤ 12 latin / 4 CJK)`);
}

function checkRhythm(sb, rep) {
  const shots = sb.shots ?? [];
  for (let i = 1; i < shots.length; i++) {
    if (shots[i].type === shots[i - 1].type && shots[i].type !== "divider") rep.warn(`shot ${shots[i].id}`, `two ${shots[i].type} shots in a row`);
  }
  if (!shots.some((s) => s.type === "ui_shot")) rep.warn("rhythm", "no ui_shot in the film");
  const broll = shots.filter((s) => s.type === "broll_caption").length;
  if (broll > 4) rep.warn("rhythm", `${broll} b-roll shots (> 4, expensive)`);
}

function checkDuration(sb, rep, { production, beatsInfo }) {
  const bpm = beatsInfo?.bpm ?? (sb.music.source === "none" ? sb.music.virtual_bpm ?? 120 : sb.music.bpm_hint ?? 120);
  const est = estimateSeconds(sb.shots, bpm);
  const target = sb.meta.target_seconds;
  if (Math.abs(est - target) > target * 0.1) rep.error("duration", `estimated ${est.toFixed(1)} s at ${bpm.toFixed(1)} BPM vs target ${target} s (> 10%)`);
  // Delivery range: 45–90 s (the default film is 80 s). Up to 120 s only when the user explicitly asked for a
  // longer film and the storyboard says so with meta.long_form (the validator then needs --max-seconds 120).
  const max = sb.meta.long_form ? 120 : 90;
  if (production && (est < 45 || est > max)) rep.error("duration", `production films must be 45–${max} s (estimated ${est.toFixed(1)} s)${max === 90 ? "; longer only on explicit request with meta.long_form: true (≤ 120 s)" : ""}`);
  if (sb.meta.long_form && est <= 90) rep.warn("duration", "meta.long_form is set but the film is ≤ 90 s: drop it");
  rep.note("duration", `estimated ${est.toFixed(1)} s at ${bpm.toFixed(1)} BPM`);
}

export { assetRefs };

function checkMediaPlan(sb, rep, filmDir) {
  const outs = new Map((sb.media ?? []).map((m) => [m.out, m]));
  for (const { where, ref } of assetRefs(sb)) {
    if (!ref.startsWith("media:") || outs.has(ref)) continue;
    if (where === "music.path" && sb.music.source === "user") continue; // user-provided track
    if (exists(resolveAsset(ref, filmDir)?.path)) { rep.note(where, `${ref} is user-provided (no media job)`); continue; }
    rep.error(where, `${ref} has no matching media[].out (add a media job, or provide the file)`);
  }
  if (sb.music?.source === "generated") {
    const jobs = (sb.media ?? []).filter((m) => m.kind === "music");
    if (jobs.length !== 1) rep.error("music", `source=generated needs exactly one media job of kind "music" (found ${jobs.length})`);
    else if (sb.music.path && sb.music.path !== jobs[0].out) rep.error("music.path", `must equal the music job's out ${jobs[0].out}`);
  }
  // reference images of media jobs (b-roll image-to-video chain): another job's out, an existing file, or a URL
  for (const j of sb.media ?? []) {
    for (const ref of [j.params?.image, ...(j.params?.images ?? [])].filter(Boolean)) {
      const at = `media ${j.id}`;
      if (typeof ref !== "string" || !/^(https?:\/\/|(research|media|builtin|user):.+)/.test(ref)) { rep.error(at, `params.image ${JSON.stringify(ref)} is not an assetRef or URL`); continue; }
      if (ref === j.out) { rep.error(at, "params.image points at the job's own output"); continue; }
      if (/^https?:/.test(ref) || outs.has(ref) || exists(resolveAsset(ref, filmDir)?.path)) continue;
      if (ref.startsWith("media:")) rep.error(at, `params.image ${ref} has no matching media[].out and no file`);
      else rep.warn(at, `params.image ${ref} not found yet`);
    }
  }
}

function rectInside(rect, [W, H]) {
  const [x, y, w, h] = rect;
  return x >= -0.5 && y >= -0.5 && x + w <= W + 0.5 && y + h <= H + 0.5;
}

/** "\"Text…\" (bottom), …" for cut text lines (at most three named). */
const describeCuts = (lines) => lines.slice(0, 3).map((c) => `"${c.text.slice(0, 32)}${c.text.length > 32 ? "…" : ""}" (${c.edges.join("/")})`).join(", ") + (lines.length > 3 ? ` and ${lines.length - 3} more` : "");

function checkBounds(sb, ix, rep, filmDir, stage) {
  for (const s of sb.shots ?? []) {
    if (s.type !== "ui_shot") continue;
    const at = `shot ${s.id}`;
    let size = CANVAS;
    let shotInfo = null;
    if (s.source.kind === "screenshot") {
      const rel = s.source.image.replace(/^research:/, "");
      shotInfo = ix.shotSizes.get(rel);
      if (shotInfo) size = shotInfo.size;
      else if (stage === "build") {
        const r = resolveAsset(s.source.image, filmDir);
        if (exists(r?.path)) { const d = imageSize(r.path); size = [d.w, d.h]; }
      } else continue;
    }
    // every camera key is a frame the camera rests on: judged like QA judges the rendered frame (scripts/lib/framing.mjs)
    // — no text line or drawn box (card, field, button, image) cut at its edges, no strip of background beside the
    // screenshot, not too much of the page's other sections
    const frame = s.source.frame ?? "window";
    const env = shotInfo ? { size, boxes: researchBoxes(ix, shotInfo), win: windowBox(size, frame, shotInfo.dpr ?? 1) } : { size, boxes: [], win: s.source.kind === "screenshot" ? windowBox(size, frame, 1) : null };
    const blocks = shotInfo ? researchBlocks(ix, shotInfo) : [];
    for (const k of s.camera ?? []) {
      if (k.target) {
        if (s.source.kind !== "screenshot") { rep.error(`${at}.camera`, "target only works on screenshot sources (rebuilt UI: write rect in canvas px)"); continue; }
        if (!shotInfo) { rep.error(`${at}.camera`, `target needs ${s.source.image} to be a research screenshot (listed in research.json)`); continue; }
        const ids = [k.target].flat();
        const t = targetRect(ix, k.target, { ...shotInfo, frame }, { pad: k.pad ?? 24 });
        for (const e of t.errors) rep.error(`${at}.camera`, `target ${e}`);
        if (!t.rect || t.errors.length) continue;
        rep.note(`${at}.camera`, `target ${ids.join("+")} → rect [${t.rect}]`);
        const c = frameCheck(visibleRegion(t.rect), { ...env, blocks, subject: t.subject, own: ownBlocks(blocks, t.items, ids) });
        const crop = ids.length === 1 && /^sec:/.test(ids[0]) && !/-sec\d+@/.test(s.source.image) ? ix.ids.get(ids[0])?.crop?.path : null;
        const { errors, warnings } = frameIssues(c, { crop });
        if (c.lines.length) rep.error(`${at}.camera`, `target ${ids.join("+")}: no framing nearby keeps whole lines at the frame edge — it cuts ${describeCuts(c.lines)}; frame a larger group of items or a different region`);
        for (const e of errors.slice(c.lines.length ? 1 : 0)) rep.error(`${at}.camera`, `target ${ids.join("+")}: ${e}`);
        for (const w of warnings) rep.warn(`${at}.camera`, `target ${ids.join("+")}: ${w}`);
        continue;
      }
      if (!rectInside(k.rect, size)) { rep.error(`${at}.camera`, `rect [${k.rect}] outside ${size[0]}×${size[1]}`); continue; }
      if (s.source.kind !== "screenshot") continue;
      const c = frameCheck(visibleRegion(k.rect), env);
      if (!frameErrorCount(c)) continue;
      const fix = fixRect(k.rect, env, [k.rect[0], k.rect[1], k.rect[0] + k.rect[2], k.rect[1] + k.rect[3]]);
      const fixed = !frameErrorCount(fix.check);
      const hint = fixed ? `e.g. rect [${fix.rect}] keeps whole lines and boxes, the screenshot filling the frame or floating whole (or use target)` : "move or resize it so the frame edges fall between lines and boxes (or use target)";
      const { errors } = frameIssues(c);
      if (c.lines.length) rep.error(`${at}.camera`, `rect [${k.rect}] cuts text at the frame edge (the frame shows 1.2× the rect): ${describeCuts(c.lines)} — ${hint}`);
      for (const e of errors.slice(c.lines.length ? 1 : 0)) rep.error(`${at}.camera`, `rect [${k.rect}]: ${e} — ${hint}`);
    }
    for (const o of s.overlays ?? []) if (o.rect && !rectInside(o.rect, size)) rep.error(`${at}.overlays`, `rect [${o.rect}] outside ${size[0]}×${size[1]}`);
    for (const c of s.cursor ?? []) {
      if (c.target?.startsWith("rect:")) {
        const r = c.target.slice(5).split(",").map(Number);
        if (r.length !== 4 || r.some(Number.isNaN)) rep.error(`${at}.cursor`, `bad target ${c.target}`);
        else if (!rectInside(r, size)) rep.error(`${at}.cursor`, `target ${c.target} outside ${size[0]}×${size[1]}`);
      }
      if (/^(el|copy|sec):/.test(c.target ?? "") && s.source.kind !== "screenshot") rep.error(`${at}.cursor`, `${c.target.split(":")[0]}:N targets only work on screenshot sources`);
    }
    for (const o of s.overlays ?? []) if (/^(el|copy|sec):/.test(o.target ?? "") && s.source.kind !== "screenshot") rep.error(`${at}.overlays`, `${o.target.split(":")[0]}:N targets only work on screenshot sources`);
    // research targets of cursor and overlays: on this screenshot's page and inside it, like camera targets
    if (shotInfo) {
      for (const [list, what] of [[s.cursor ?? [], "cursor"], [s.overlays ?? [], "overlays"]]) {
        for (const k of list) if (/^(el|copy|sec):/.test(k.target ?? "") && ix.ids.has(k.target)) { const why = itemOnShot(ix, k.target, shotInfo); if (why) rep.error(`${at}.${what}`, `target ${why}`); }
      }
    }
  }
}

// research files live in these folders (research.mjs / brief.mjs); anything else under research/ is the user's own
const RESEARCH_DIRS = /^(screens|images|brand|assets)\//;
const LUCIDE = "https://lucide.dev/icons";

/** Plan stage: reference syntax and the usual mix-ups (research:img/ for research:images/, a bare icon name …). */
function checkAssetRefs(sb, ix, R, rep) {
  const known = new Set([...ix.shotSizes.keys(), ...(R?.images ?? []).map((i) => i.path), ...(R?.brand?.logo_candidates ?? []).map((l) => l.path)]);
  for (const { where, ref, use } of assetRefs(sb)) {
    if (!/^(research|media|builtin|user):.+/.test(ref)) {
      const hint = use === "icon" ? `use builtin:icon/<lucide icon name> (e.g. builtin:icon/${ref.replace(/^.*[/:]/, "") || "bot"}; names: ${LUCIDE}) or an image ref such as research:images/img3.png`
        : "use research:<path under research/>, media:<path under media/>, builtin:… or user:<absolute path>";
      rep.error(where, `"${ref}" is not an asset reference — ${hint}`);
      continue;
    }
    if (/^builtin:(icons|lucide|lucide-icons?)\//.test(ref) || /^builtin:icon\/.*[^a-z0-9-]/.test(ref)) rep.error(where, `"${ref}": icons are builtin:icon/<lucide icon name>, lower-case with dashes (${LUCIDE})`);
    if (ref.startsWith("builtin:icon/") && ["plate", "broll", "screenshot", "screen", "music"].includes(use)) rep.error(where, `"${ref}" is an icon; a ${use} needs an image or clip`);
    if (ref.startsWith("research:") && R) {
      const rel = ref.slice(9);
      if (/^img\//.test(rel)) rep.error(where, `"${ref}": research images are in research/images/ — research:${rel.replace(/^img\//, "images/")}`);
      else if (!known.has(rel) && !RESEARCH_DIRS.test(rel)) rep.warn(where, `"${ref}" is not listed in research.json (research files: screens/…, images/imgN.*, brand/logoN.*)`);
    }
  }
}

/**
 * An SVG whose colours come from page CSS (var(--x) with no fallback) draws nothing as an <img>: transparent logo,
 * invisible icon. var(--x, #c00) carries its own colour and is fine.
 */
export function svgColourProblem(text) {
  const m = /\b(fill|stroke|stop-color|color)\s*[:=]\s*["']?\s*var\(\s*(--[\w-]+)\s*\)/i.exec(text);
  if (m) return `its ${m[1]} is var(${m[2]}), a CSS variable of the web page it came from — as an image it renders with no colour (usually fully transparent)`;
  return null;
}

function checkFiles(sb, rep, filmDir, { beatsInfo, R }) {
  const period = 60 / (beatsInfo?.bpm ?? sb.music.virtual_bpm ?? sb.music.bpm_hint ?? 120);
  const visibility = new Map((R?.brand?.logo_candidates ?? []).map((l) => [`research:${l.path}`, l.visibility]));
  for (const { where, ref, use } of assetRefs(sb)) {
    const r = resolveAsset(ref, filmDir);
    if (exists(r?.path)) {
      try {
        if (/\.svg$/i.test(r.path) && ["logo", "icon", "image", "screenshot", "character"].includes(use)) {
          const why = svgColourProblem(readFileSync(r.path, "utf8"));
          if (why) rep.error(where, `${ref}: ${why}. Re-run research (it now freezes the page's colours into saved logos) or pick another file`);
        }
        const v = visibility.get(ref);
        if (use === "logo" && v && v.opaque < 0.02) rep.error(where, `${ref} draws almost nothing as an image (${(v.opaque * 100).toFixed(1)}% of its box is visible, measured by research) — pick a visible logo candidate`);
        if (use === "plate") {
          const d = imageSize(r.path);
          if (d.w < 1920 || d.h < 1080) rep.warn(where, `plate ${ref} is ${d.w}×${d.h} (< 1920×1080)`);
        }
        if (use === "broll") {
          const shot = sb.shots.find((s) => s.clip === ref && `shot ${s.id}` === where);
          const info = ffprobe(r.path);
          if (shot && shot.beats * period > info.duration + 1e-3) rep.error(where, `b-roll ${ref} is ${info.duration.toFixed(2)} s, shot needs ${(shot.beats * period).toFixed(2)} s`);
        }
      } catch (e) { rep.error(where, `cannot read ${ref}: ${e.message}`); }
      continue;
    }
    if (use === "plate") rep.note(where, `plate ${ref} not generated — build uses the offline fallback (brand gradient)`);
    else if (use === "broll") rep.error(where, `b-roll ${ref} missing — generate it, or replace this broll_caption with montage / ui_shot`);
    else if (use === "character") rep.warn(where, `${ref} missing — build will use an icon tile`);
    else if (ref.startsWith("builtin:icon/")) rep.error(where, `${ref}: no lucide icon of that name (names: ${LUCIDE})`);
    else rep.error(where, `${ref} not found (${r?.path ?? "bad ref"})`);
  }
  // montage: every item must cover the frame for its whole move — needs a readable size; check the geometry the
  // engine will use (a frame edge left uncovered shows the white card behind the image)
  for (const s of sb.shots ?? []) {
    if (s.type !== "montage") continue;
    s.items.forEach((it, i) => {
      const r = resolveAsset(it.image, filmDir);
      if (!exists(r?.path)) return; // reported above
      let dim;
      try { dim = imageSize(r.path); } catch { rep.error(`shot ${s.id}.items[${i}]`, `${it.image}: cannot read its size — montage needs a PNG, JPEG, WebP, GIF or SVG with a size`); return; }
      const gaps = montageGaps(montageFit(dim, it.camera ?? "push_in", { seconds: it.beats * period }));
      const worst = Math.max(...gaps.flatMap((g) => Object.values(g)));
      if (worst > 0.5) rep.error(`shot ${s.id}.items[${i}]`, `${it.image} (${dim.w}×${dim.h}) with camera ${it.camera ?? "push_in"} leaves ${worst.toFixed(0)} px of the frame uncovered`);
    });
  }
}

/**
 * Montage pans at both stages (research knows its screenshots' sizes; other images are read once they exist): a pan
 * over a tall page is capped at PAN_SPEED and shows a window of it; a pan_right keeps a research screenshot's text in
 * frame, which may shorten the move or turn it into a slow push. Both are reported, so the film never surprises.
 */
function checkMontagePans(sb, ix, rep, filmDir, { beatsInfo }) {
  const period = 60 / (beatsInfo?.bpm ?? sb.music.virtual_bpm ?? sb.music.bpm_hint ?? 120);
  for (const s of sb.shots ?? []) {
    if (s.type !== "montage") continue;
    s.items.forEach((it, i) => {
      const cam = it.camera ?? "push_in";
      if (cam !== "pan_down" && cam !== "pan_right") return;
      const info = it.image.startsWith("research:") ? ix.shotSizes.get(it.image.slice(9)) : null;
      let dim = info ? { w: info.size[0], h: info.size[1] } : null;
      if (!dim) { const r = resolveAsset(it.image, filmDir); if (exists(r?.path)) { try { dim = imageSize(r.path); } catch { /* reported at build */ } } }
      if (!dim) return;
      const sec = it.beats * period;
      const fit = montageFit(dim, cam, { seconds: sec, body: cam === "pan_right" && info ? screenshotBody(ix, info) : null });
      const at = `shot ${s.id}.items[${i}]`;
      if (cam === "pan_down" && fit.limitedBy === "speed") {
        const shown = FRAME_H - fit.to; // rows of the scaled image the pan shows
        rep.warn(at, `pan_down over ${it.image} (${Math.round(fit.h)} px tall as shown) in ${sec.toFixed(1)} s would scroll ${Math.round((fit.h - FRAME_H) / sec)} px/s; it is capped at ${PAN_SPEED} px/s and shows the top ${Math.round(shown)} px (${Math.round((100 * shown) / fit.h)}%) — crop the part you want (a section screenshot) or give the item more beats`);
      }
      if (cam === "pan_right" && fit.camera === "push_slow") rep.warn(at, `pan_right on ${it.image} has no room to move without cutting ${fit.limitedBy === "content" ? "the text at the image's edges" : "the image's edges"}: it becomes a slow push (use push_in for text-heavy images)`);
      else if (cam === "pan_right" && fit.limitedBy) rep.note(at, `pan_right on ${it.image} travels ${Math.round(-fit.to)} px (${fit.limitedBy === "content" ? "the text stays in frame" : "content edges unknown: kept short so text near the edges stays in"})`);
    });
  }
}

// ---------------------------------------------------------------- currencies in the cited copy
const CURRENCIES = [
  ["$", /\$|\bUSD\b|\bdollars?\b/i], ["€", /€|\bEUR\b|\beuros?\b/i], ["£", /£|\bGBP\b|\bpounds? sterling\b/i],
  ["¥", /[¥￥]|\bCNY\b|\bRMB\b|\bJPY\b|\byuan\b|人民币|元/i], ["₹", /₹|\bINR\b/], ["₩", /₩|\bKRW\b/],
];
/**
 * A site can contradict itself (one price in $, another in ¥, while a line says "Prices are shown in USD"). That cannot
 * be judged automatically, but mixing currencies in the copy the film cites always deserves a look.
 */
function checkCurrencies(sb, ix, rep) {
  const ids = [...new Set(textCarriers(sb).flatMap((c) => c.source_ids ?? []))];
  const seen = new Map();
  for (const id of ids) {
    const text = ix.copyText([id]);
    for (const [cur, re] of CURRENCIES) if (re.test(text)) { if (!seen.has(cur)) seen.set(cur, []); seen.get(cur).push(id); }
  }
  if (seen.size > 1) rep.note("copy", `the cited copy mixes currencies: ${[...seen].map(([c, list]) => `${c} (${list.slice(0, 4).join(", ")}${list.length > 4 ? " …" : ""})`).join(", ")} — check that the lines you show agree, and tell the user if the site contradicts itself`);
}

// ---------------------------------------------------------------- logos where they are shown
/**
 * Logo contrast where it is shown: below LOGO.error even in its most visible fifth is an error, its bulk below
 * LOGO.warn a warning; a visible mark under LOGO.minPx tall is a warning.
 */
export const LOGO = { error: 3, warn: 4.5, minPx: 56 };
/** Where the film shows a logo: { where, ref, bg: "dark"|"light", px: the height its ink gets, inkSized } */
export function logoPlacements(sb) {
  const out = [];
  for (const s of sb.shots ?? []) {
    if (s.type === "cold_open" && (s.logo ?? sb.brand?.logo)) out.push({ where: `shot ${s.id}`, ref: s.logo ?? sb.brand.logo, bg: "dark", px: 64, inkSized: true });
    if (s.type === "intro_line" && s.with_logo !== false && sb.brand?.logo) out.push({ where: `shot ${s.id}`, ref: sb.brand.logo, bg: s.background === "dark" ? "dark" : "light", px: 108, inkSized: false });
    if (s.type === "end_card" && sb.brand?.logo) out.push({ where: `shot ${s.id}`, ref: sb.brand.logo, bg: "light", px: 72, inkSized: true });
  }
  return out;
}
/**
 * Logo contrast and size where each logo is shown, before anything is rendered. `facts` (validate measures the files:
 * ink box + contrast) wins; research's own measurement (visibility on light / dark) covers research logos otherwise.
 */
function checkLogos(sb, R, rep, facts) {
  const fromResearch = new Map((R?.brand?.logo_candidates ?? []).map((l) => [`research:${l.path}`, l.visibility]).filter(([, v]) => v));
  for (const p of logoPlacements(sb)) {
    const f = facts?.get(p.ref) ?? fromResearch.get(p.ref);
    if (!f) continue;
    // bulk = the logo's median pixel; part = what its most visible fifth reaches (a glowing badge on black reads)
    const c = p.bg === "dark" ? f.on_dark : f.on_light;
    const part = (p.bg === "dark" ? f.part_dark : f.part_light) ?? c;
    const what = `logo ${p.ref} on the ${p.bg} background`;
    if (f.opaque != null && f.opaque < 0.02) { rep.error(p.where, `${what}: the file draws almost nothing (${(f.opaque * 100).toFixed(1)}% visible)`); continue; }
    const fix = p.bg === "dark" ? "use a light or coloured version for the cold open (shot.logo), or another candidate" : "use a darker or coloured version, or another candidate";
    if (part < LOGO.error) rep.error(p.where, `${what} has contrast ${part.toFixed(2)} even in its most visible part (needs ≥ ${LOGO.error}): ${fix}`);
    else if (c < LOGO.warn) rep.warn(p.where, `${what} has contrast ${c.toFixed(2)} (< ${LOGO.warn}, hard to see${part > c + 0.5 ? `; its most visible part ${part.toFixed(2)}` : ""}): ${fix}`);
    if (f.y1 != null) {
      const inkH = f.y1 - f.y0;
      const px = p.inkSized ? Math.min(p.px, p.px * 1.6 * inkH) : p.px * inkH;
      if (px < LOGO.minPx) rep.warn(p.where, `${what}: its visible mark is only ${Math.round(px)}px tall (the file is mostly empty margin) — crop the file to the mark or pick another candidate`);
    }
  }
}

/** End card decor: an opaque picture (a screenshot, a photo) is not a sticker — it is laid out flat and whole, and said. */
function checkDecor(sb, rep, facts) {
  for (const s of sb.shots ?? []) {
    if (s.type !== "end_card") continue;
    (s.decor ?? []).forEach((ref, i) => {
      const f = facts?.get(ref);
      if (f && f.opaque >= DECOR_OPAQUE) rep.warn(`shot ${s.id}.decor[${i}]`, `${ref} is an opaque picture (${Math.round(f.opaque * 100)}% of its box drawn: a screenshot or photo): decor is meant for transparent stickers or illustrations that float around the card — this one is laid out unrotated and whole in a corner; use a transparent cut-out, or leave it out`);
    });
  }
}

// ---------------------------------------------------------------- icon_statement focus
function checkIconFocus(sb, rep) {
  for (const s of sb.shots ?? []) {
    if (s.type !== "icon_statement") continue;
    const at = `shot ${s.id}.focus_index`, n = s.icons.length;
    const phrases = phraseStarts(tokenize(s.line.text, sb.meta.language)).length;
    const f = s.focus_index;
    if (typeof f === "number") {
      if (f >= n) rep.error(at, `${f} but the shot has ${n} icon(s) (0-based)`);
      else if (n > 1 && phrases === n) rep.warn(at, `pins icon ${f} for the whole shot while the line reads ${phrases} phrases, one per icon — leave focus_index out to let the focus follow the phrases (or give one index per phrase)`);
    } else if (Array.isArray(f)) {
      if (f.length !== phrases) rep.error(at, `${f.length} entries, but the line has ${phrases} phrase(s) (split at . , ; : ! ? ·) — one icon index per phrase`);
      f.forEach((x, i) => { if (x >= n) rep.error(`${at}[${i}]`, `${x} but the shot has ${n} icon(s) (0-based)`); });
    }
  }
}

/**
 * @param sb storyboard object
 * @param opts { research, stage: "plan"|"build", production, filmDir, beatsInfo }
 */
export function validateStoryboard(sb, opts = {}) {
  const { research = null, stage = "plan", production = false, filmDir = ".", beatsInfo = null } = opts;
  const rep = new Report();
  for (const e of schemaErrors("storyboard", sb)) rep.error("schema", e);
  if (rep.errors.length) return rep; // later rules assume the contract holds
  if (!research) rep.warn("research", "no research.json: source_ids cannot be resolved");
  const ix = indexResearch(research);
  checkRefs(sb, ix, research, rep);
  checkProvenance(sb, research, ix, rep);
  checkAccents(sb, rep);
  checkStructure(sb, rep, { production });
  checkBeatsAndText(sb, rep);
  checkRhythm(sb, rep);
  checkDuration(sb, rep, { production, beatsInfo });
  checkMediaPlan(sb, rep, filmDir);
  checkAssetRefs(sb, ix, research, rep);
  checkBounds(sb, ix, rep, filmDir, stage);
  if (stage === "build") checkFiles(sb, rep, filmDir, { beatsInfo, R: research });
  checkMontagePans(sb, ix, rep, filmDir, { beatsInfo });
  // rebuilt lists are laid out from their data: print their rects so camera, cursor and highlight can aim at them
  for (const s of sb.shots ?? []) {
    const layout = s.type === "ui_shot" && s.source?.kind === "rebuilt" && { agent_list: agentListLayout, checklist: checklistLayout }[s.source.component];
    if (!layout) continue;
    const L = layout(s.source.data ?? {});
    rep.note(`shot ${s.id}.source`, `${s.source.component} rects (canvas px): block [${L.block}]${L.title ? `, title [${L.title}]` : ""}${L.rows.map((r, i) => `, row ${i} [${r}]`).join("")}`);
  }
  checkLogos(sb, research, rep, opts.logos);
  checkDecor(sb, rep, opts.logos);
  checkIconFocus(sb, rep);
  if (research) checkCurrencies(sb, ix, rep);
  for (const { where, field, why } of ignoredFields(sb)) rep.warn(where, `${field} is set but not used ${why}`);
  return rep;
}

export { indexResearch, contentWords };
