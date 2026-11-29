// Text fit, decided once and the same way at every stage. Every scene that sets text says, per measured line, how
// much width it has (`fit.maxWidth`, canvas px) and how far the line may shrink (`fit.minScale` × its normal size;
// lines of one `fit.group` share one size). Lines are measured with the real fonts in Chrome; a group that is too
// wide shrinks just enough, and when even the smallest size does not fit, that is an error — at validate --stage
// plan already, not only when qa --stage layout sees text leave the frame.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { measure } from "./text-fit.mjs";
import { FONT_SOURCES } from "./fonts.mjs";
import { ENGINE, resolveAsset } from "./util.mjs";
import { imageSize } from "./media-info.mjs";
import { palette } from "./tokens.mjs";
import { logoInks } from "./logo.mjs";
import { indexResearch, textUnits } from "./validate.mjs";

const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Sizes for the fit groups of `items` given their widths at the normal size.
 * @param items  measurement items ({ key, size, fit? })
 * @param widths Map key → width (px) at item.size
 * @returns { sizes: Map key → new size (only lines that shrink), problems: [{ item, width, need, size, minSize }] }
 */
export function fitSizes(items, widths) {
  const groups = new Map();
  for (const it of items) if (it.fit) {
    const g = it.fit.group ?? it.key;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(it);
  }
  const sizes = new Map(), problems = [];
  for (const list of groups.values()) {
    let scale = 1, worst = null;
    for (const it of list) {
      const w = widths.get(it.key);
      if (w > it.fit.maxWidth + 0.5 && it.fit.maxWidth / w < scale) { scale = it.fit.maxWidth / w; worst = it; }
    }
    if (scale >= 1) continue;
    const minScale = Math.max(...list.map((it) => it.fit.minScale ?? 1));
    if (scale < minScale - 1e-9) {
      const w = widths.get(worst.key);
      problems.push({ item: worst, width: w, need: w * minScale, size: worst.size, minSize: r2(worst.size * minScale) });
      continue;
    }
    for (const it of list) sizes.set(it.key, Math.floor(it.size * scale * 4) / 4); // quarter px, never above the fit
  }
  return { sizes, problems };
}

/** One problem → message: where, how wide, how much room, roughly how many characters fit. */
export function fitMessage({ item, width, need, minSize }) {
  const text = item.fit.text ?? item.tokens.map((t) => t.text).join("");
  const room = item.fit.maxWidth;
  const units = Math.max(1, textUnits(text));
  const fits = Math.max(1, Math.floor((units * room) / need));
  const smallest = item.fit.minScale != null && item.fit.minScale < 1 ? ` — even at the smallest size (${minSize}px) it needs ${Math.round(need)}px` : "";
  return `${item.fit.where ?? item.key}: "${text}" is ${Math.round(width)}px wide at ${item.size}px${smallest}; ${Math.round(room)}px available — shorten it (about ${fits} characters fit${units !== [...text].length ? ", CJK counting 2" : ""})`;
}

/**
 * Measure with fitting: everything at its normal size, then each group that is too wide again at the size that fits.
 * @returns { M: Map key → measurement (size = the size to render), problems[], shrunk: [{ item, from, to }] }
 */
export async function measureFitted(items, fontFiles) {
  const M = await measure(items, fontFiles);
  const { sizes, problems } = fitSizes(items, new Map(items.map((it) => [it.key, M.get(it.key).width])));
  const shrunk = [];
  let todo = items.filter((it) => sizes.has(it.key)).map((it) => ({ ...it, size: sizes.get(it.key) }));
  // widths scale with the font size almost exactly; re-measure and take another 1% where rounding left a line too wide
  for (let round = 0; todo.length && round < 4; round++) {
    const again = await measure(todo, fontFiles);
    const over = [];
    for (const it of todo) {
      const m = again.get(it.key);
      M.set(it.key, m);
      if (m.width > it.fit.maxWidth + 0.5) over.push({ ...it, size: Math.floor(it.size * 0.99 * 4) / 4 });
    }
    todo = over;
  }
  for (const it of items) if (sizes.has(it.key)) shrunk.push({ item: it, from: it.size, to: M.get(it.key).size });
  return { M, problems, shrunk };
}

/** Composite checks a scene may add once its lines are fitted (a row of several measured parts, a pill …). */
function sceneProblems(scene, shot, ctx) {
  return scene.fitProblems?.(shot, ctx) ?? [];
}

/**
 * Scene modules for the shot types of a storyboard.
 * @returns { [type]: module }
 */
export async function loadScenes(sb) {
  const scenes = {};
  for (const t of new Set((sb.shots ?? []).map((s) => s.type))) {
    const f = join(ENGINE, "scenes", `${t}.mjs`);
    if (existsSync(f)) scenes[t] = await import(pathToFileURL(f).href);
  }
  return scenes;
}

/**
 * Image refs measured like logos (ink box, opaque share, contrast) → their files that exist: the brand logo, cold open
 * logos, and the end card's decor (an opaque decor file is a picture, laid out whole and reported by validate).
 */
export function logoFiles(sb, filmDir) {
  const refs = [sb.brand?.logo, ...(sb.shots ?? []).filter((s) => s.type === "cold_open" && s.logo).map((s) => s.logo),
    ...(sb.shots ?? []).filter((s) => s.type === "end_card").flatMap((s) => s.decor ?? [])].filter(Boolean);
  const out = new Map();
  for (const ref of refs) { const p = resolveAsset(ref, filmDir)?.path; if (p && existsSync(p)) out.set(ref, p); }
  return out;
}

/**
 * validate's text check: every line the film will set, measured with the bundled fonts exactly like the build does,
 * plus the logo files measured as the scenes size them (ink box, contrast). Needs no media: an inline image that
 * does not exist yet counts as a square.
 * @returns { errors: string[], info: string[], logos: Map ref → { x0, y0, x1, y1, opaque, on_light, on_dark } }
 */
export async function checkTextFit(sb, { research = null, filmDir = "." } = {}) {
  const scenes = await loadScenes(sb);
  const assetPath = (ref) => { const r = ref ? resolveAsset(ref, filmDir) : null; return r?.path && existsSync(r.path) ? r.path : null; };
  const files = logoFiles(sb, filmDir);
  const inks = await logoInks([...files.values()]);
  const logos = new Map([...files].filter(([, f]) => inks.has(f)).map(([ref, f]) => [ref, inks.get(f)]));
  const ctx = {
    logoInk: (ref) => logos.get(ref) ?? null,
    sb, research, ix: indexResearch(research), pal: palette(sb), lang: sb.meta.language, filmDir, fps: sb.meta.fps ?? 30,
    asset: (ref) => (assetPath(ref) ? pathToFileURL(assetPath(ref)).href : null),
    assetSize: (ref) => { const p = assetPath(ref); if (!p) return null; try { return imageSize(p); } catch { return null; } },
    readText: () => null, M: new Map(),
  };
  const items = [];
  for (const s of sb.shots ?? []) items.push(...(scenes[s.type]?.measures?.(s, ctx) ?? []));
  const fonts = Object.values(FONT_SOURCES).map((f) => ({ family: f.family, path: f.file }));
  const { M, problems, shrunk } = items.length ? await measureFitted(items, fonts) : { M: new Map(), problems: [], shrunk: [] };
  ctx.M = M;
  const errors = problems.map(fitMessage);
  for (const s of sb.shots ?? []) if (scenes[s.type]) errors.push(...sceneProblems(scenes[s.type], s, ctx));
  const info = shrunk.filter((x, i, all) => all.findIndex((y) => (y.item.fit.group ?? y.item.key) === (x.item.fit.group ?? x.item.key)) === i)
    .map(({ item, from, to }) => `${item.fit.where ?? item.key}: set at ${to}px instead of ${from}px so it fits the frame`);
  return { errors, info, logos };
}
