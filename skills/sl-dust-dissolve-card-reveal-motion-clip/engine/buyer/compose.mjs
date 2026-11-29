// Effect + clip → HyperFrames project (ships with every skill). The buyer's film is rendered from the very parts the
// marketplace preview is baked from (engine/core/emit.mjs emitParts): the same stylesheet, stage markup and paused Web
// Animations, which HyperFrames' WAAPI adapter seeks frame by frame exactly as the platform recorder seeks the preview.
// Only two things differ: the presenter is one 30 fps <video> in the rectangle the preview's reels are cut from, and
// fonts and images are files in the project instead of data URIs.
//
// The project (written to `outDir`, recreated on every call):
//   index.html        root <div id="rv-stage" data-composition-id … data-no-timeline> holding the four layer kinds
//   assets/           fonts, images and the presenter video, copied from the skill and the clip folder
//   hyperframes.json
//   compose.json      what was built: canvas, sections and hold frames, presenter rectangle, source files
import { copyFileSync, existsSync, linkSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { emitParts, videoParts } from "../core/emit.mjs";
import { canvasFor } from "../core/formats.mjs";
import { placePresenter } from "../core/place.mjs";
import { createScene, esc } from "../core/scene.mjs";
import { textTools } from "../core/textfit.mjs";
import { FPS, num } from "../core/timing.mjs";
import { probeVideo } from "./media.mjs";

export const COMPOSITION_ID = "rv-clip";

export async function loadEffect(skillDir) {
  const file = join(skillDir, "effect", "index.mjs");
  if (!existsSync(file)) throw new Error(`${skillDir} is not a video skill folder (no effect/index.mjs)`);
  const { meta, build } = await import(pathToFileURL(file).href);
  if (!meta || typeof build !== "function") throw new Error(`${file} must export meta and build()`);
  return { meta, build };
}

/** Hard link when the file system allows it (presenter videos can be large), else copy. */
function linkOrCopy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  try {
    linkSync(from, to);
  } catch {
    copyFileSync(from, to);
  }
}

/**
 * The presenter timing and framing a clip.json asks for (shared with the preview bake): in-point into the footage,
 * start on the clip's timeline, face anchor and zoom, loop. Throws on values out of range.
 */
export function presenterTiming(cp, { anchor } = {}) {
  const t = { in: Number(cp?.in ?? 0), start: Number(cp?.start ?? 0), loop: !!cp?.loop, scale: Number(cp?.scale ?? 1), anchor: cp?.anchor ?? anchor ?? null };
  if (!(t.in >= 0)) throw new Error(`presenter.in ${cp?.in}: seconds into the footage, ≥ 0`);
  if (!(t.start >= 0)) throw new Error(`presenter.start ${cp?.start}: seconds on the clip's timeline, ≥ 0`);
  if (!(t.scale >= 1 && t.scale <= 1.5)) throw new Error(`presenter.scale ${cp?.scale}: 1 (cover) to 1.5`);
  if (t.anchor && !(t.anchor.x >= 0 && t.anchor.x <= 1 && t.anchor.y >= 0 && t.anchor.y <= 1)) throw new Error(`presenter.anchor ${JSON.stringify(t.anchor)}: {x, y} as fractions of the footage frame`);
  return t;
}

/** Media record for a presenter or footage video (what build() and the emitters see). */
function videoMedia(file, timing, role) {
  const m = probeVideo(file);
  return { kind: "video", role, file, fps: m.fps, srcW: m.width, srcH: m.height, duration: m.duration, frames: m.frames, hasAlpha: m.hasAlpha, ...timing };
}

/**
 * How many seconds of footage, from the in-point, the clip can show: the effect is built once with stand-in media of
 * the footage's size, and the latest frame any presenter or footage layer is on screen decides. Lets run.mjs cut out
 * only that much (background removal is the slow step).
 */
export async function presenterWindow({ skillDir, clip, aspect, srcW, srcH, fps = 30 }) {
  const { meta, build } = await loadEffect(resolve(skillDir));
  aspect ??= clip.aspect ?? (srcH > srcW && meta.aspects?.includes("9:16") ? "9:16" : (meta.aspects?.[0] ?? "16:9"));
  const pal = meta.palettes?.[clip.palette ?? meta.defaultPalette] ?? Object.values(meta.palettes ?? {})[0] ?? {};
  const duration = clip.duration ?? meta.duration;
  const timing = presenterTiming(clip.presenter);
  const stand = (role) => ({ kind: "video", role, file: "", fps, srcW, srcH, duration: duration + 1, frames: null, hasAlpha: role === "presenter", ...timing, anchor: timing.anchor ?? { x: 0.5, y: 0.33 } });
  const s = createScene({ aspect, duration });
  build(s, { aspect, canvas: canvasFor(aspect), palette: pal, paletteName: clip.palette ?? meta.defaultPalette, copy: clip.copy ?? {}, timing: clip.timing ?? {}, media: { presenter: stand("presenter"), footage: stand("footage"), assets: ["plate"] }, esc, skillDir: resolve(skillDir), text: textTools(resolve(skillDir)), place: placePresenter });
  const model = s.compile();
  const ends = model.layers.filter((l) => l.presenter?.visible).map((l) => l.presenter.visible.to - (l.presenter.media?.start ?? 0));
  return { aspect, seconds: ends.length ? Math.max(...ends) : 0, start: timing.start, in: timing.in };
}

/** The default aspect for footage: landscape 16:9, portrait 9:16 (when the effect lays it out). */
export function aspectForFootage(file, aspects = ["16:9", "9:16"]) {
  const m = probeVideo(file);
  const want = m.height > m.width ? "9:16" : "16:9";
  return aspects.includes(want) ? want : aspects[0];
}

/**
 * @param {object} o
 * @param {string} o.skillDir   the skill folder (effect/, assets/)
 * @param {object} o.clip       parsed clip.json
 * @param {string} o.baseDir    folder the clip's relative paths are resolved from (the project folder)
 * @param {string} o.outDir     HyperFrames project to write
 * @param {string} [o.aspect]   overrides clip.aspect (default: clip.aspect, else by the footage's orientation)
 * @param {string} [o.palette]  overrides clip.palette
 * @param {string} [o.video]    transparent presenter video (overrides clip.presenter.video)
 * @param {string} [o.footage]  the footage it was cut out of, frame-locked to it (overrides clip.presenter.footage)
 * @param {string} [o.plate]    background plate image (overrides clip.presenter.plate)
 * @param {object} [o.timing]   overrides of presenterTiming (in, start, anchor…), e.g. after a cut-out of a range
 */
export async function compose({ skillDir, clip, baseDir, outDir, aspect, palette, video, footage, plate, timing: timingOver, lang = "en" }) {
  skillDir = resolve(skillDir);
  const { meta, build } = await loadEffect(skillDir);
  const cp = clip.presenter ?? null;
  const videoFile = video ? resolve(video) : cp?.video ? resolve(baseDir, cp.video) : null;
  const footageFile = footage ? resolve(footage) : cp?.footage ? resolve(baseDir, cp.footage) : null;
  aspect ??= clip.aspect ?? (videoFile && existsSync(videoFile) ? aspectForFootage(videoFile, meta.aspects ?? ["16:9"]) : (meta.aspects?.[0] ?? "16:9"));
  if (meta.aspects && !meta.aspects.includes(aspect)) throw new Error(`this effect lays out ${meta.aspects.join(", ")}, not ${aspect}`);
  const paletteName = palette ?? clip.palette ?? meta.defaultPalette;
  const pal = meta.palettes?.[paletteName];
  if (!pal) throw new Error(`no palette "${paletteName}" (choose one of ${Object.keys(meta.palettes ?? {}).join(", ")})`);
  const duration = clip.duration ?? meta.duration;
  const canvas = canvasFor(aspect);
  const warnings = [];

  // ---- media: effect assets, clip assets, presenter video, the footage under it, plate
  const assets = {};
  for (const [name, file] of Object.entries(meta.assets ?? {})) assets[name] = join(skillDir, file);
  for (const [name, file] of Object.entries(clip.assets ?? {})) assets[name] = resolve(baseDir, file);
  let presenter = null;
  let footageMedia = null;
  if (!videoFile && cp?.synthetic) throw new Error("clip.json presenter.synthetic is a preview-only stand-in: give the renderer a presenter video (presenter.video in clip.json, or --matte <file>)");
  if (!videoFile && cp?.frames) throw new Error("clip.json presenter.frames is preview-only: give the renderer the presenter video (presenter.video in clip.json, or --matte <file>)");
  if (videoFile) {
    if (!existsSync(videoFile)) throw new Error(`presenter video not found: ${videoFile}`);
    const timing = { ...presenterTiming(cp), ...(timingOver ?? {}) };
    presenter = videoMedia(videoFile, timing, "presenter");
    if (!presenter.hasAlpha) throw new Error(`the presenter video ${basename(videoFile)} has no transparency: the presenter must be cut out (a transparent WebM or MOV, for example from hyperframes remove-background)`);
    if (timing.in >= presenter.duration) throw new Error(`presenter.in ${timing.in} s is past the end of the ${presenter.duration.toFixed(2)} s presenter video`);
    if (footageFile) {
      if (!existsSync(footageFile)) throw new Error(`footage not found: ${footageFile}`);
      footageMedia = videoMedia(footageFile, timing, "footage");
      if (footageMedia.hasAlpha) throw new Error(`the footage ${basename(footageFile)} is transparent: give the original footage the presenter was cut out of`);
      const mismatch = [
        footageMedia.srcW !== presenter.srcW || footageMedia.srcH !== presenter.srcH ? `size ${footageMedia.srcW}×${footageMedia.srcH} vs ${presenter.srcW}×${presenter.srcH}` : null,
        Math.abs(footageMedia.fps - presenter.fps) > 0.01 ? `${footageMedia.fps} vs ${presenter.fps} fps` : null,
        Math.abs(footageMedia.duration - presenter.duration) > 1.5 / presenter.fps ? `${footageMedia.duration.toFixed(3)} vs ${presenter.duration.toFixed(3)} s` : null,
      ].filter(Boolean);
      if (mismatch.length) throw new Error(`the footage and the presenter cut-out are not the same frames (${mismatch.join(", ")}): cut the presenter out with engine/matte.mjs, which writes both`);
    }
    const plateFile = plate ? resolve(plate) : cp?.plate ? resolve(baseDir, cp.plate) : null;
    if (plateFile) {
      if (!existsSync(plateFile)) throw new Error(`plate not found: ${plateFile}`);
      assets.plate = plateFile;
    }
  } else if (footageFile) throw new Error("clip.json presenter.footage needs the presenter cut out of it (presenter.video)");

  // ---- scene: the effect describes the clip exactly as for the preview
  const s = createScene({ aspect, duration });
  build(s, { aspect, canvas, palette: pal, paletteName, copy: clip.copy ?? {}, timing: clip.timing ?? {}, media: { presenter, footage: footageMedia, assets: Object.keys(assets) }, esc, skillDir, text: textTools(skillDir), place: placePresenter });
  const model = s.compile();
  warnings.push(...model.warnings);
  // footage length: it only has to last while a sequence layer can be on screen
  for (const l of model.layers.filter((x) => x.presenter?.media && x.presenter.visible && !x.presenter.media.loop)) {
    const m = l.presenter.media;
    const need = m.in + (l.presenter.visible.to - m.start);
    if (m.duration + 1e-3 < need)
      warnings.push(`the ${m.role ?? "presenter"} video runs ${m.duration.toFixed(2)} s; from the in-point ${num(m.in)} s the clip shows it until ${num(l.presenter.visible.to)} s, so its last frame holds for the final ${(need - m.duration).toFixed(2)} s`);
  }

  // ---- project files
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "assets"), { recursive: true });
  const placed = new Map();
  const files = [];
  const put = (abs, rel, role) => {
    if (placed.has(abs)) return placed.get(abs);
    linkOrCopy(abs, join(outDir, rel));
    placed.set(abs, rel);
    files.push({ role, rel, from: abs, bytes: statSync(abs).size });
    return rel;
  };
  const resolveAsset = (name) => (assets[name] ? put(assets[name], `assets/${name}${extname(assets[name]).toLowerCase()}`, `asset:${name}`) : null);
  const resolveFont = (f) => put(join(skillDir, f.file), `assets/fonts/${basename(f.file)}`, `font:${f.family}`);
  const sequences = model.layers.filter((l) => l.presenter);
  const presenterFor = (layer) => {
    const m = layer.presenter.media;
    if (!m || m.kind !== "video") throw new Error(`${layer.id}: the renderer needs a ${layer.presenter.opaque ? "footage" : "presenter"} video`);
    const url = put(m.file, `assets/${layer.id}${extname(m.file).toLowerCase()}`, `${layer.presenter.opaque ? "footage" : "presenter"}:${layer.id}`);
    return videoParts(layer, { url, srcW: m.srcW, srcH: m.srcH, start: m.start, in: m.in, loop: m.loop, track: sequences.indexOf(layer) }, model);
  };
  const p = emitParts(model, { resolveAsset, resolveFont, presenter: presenterFor, fit: false, plainText: !!meta.preview?.subsetFonts });
  const { w: W, h: H } = model.canvas;
  const title = meta.title ?? meta.id ?? "clip";
  const html = `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${W}, height=${H}">
<title>${esc(title)}</title>
<style>
${p.headCss}
</style>
<style id="rv-assets">
${p.assetCss}
</style>
</head>
<body>
<div id="rv-stage" data-composition-id="${COMPOSITION_ID}" data-start="0" data-duration="${num(model.duration)}" data-width="${W}" data-height="${H}" data-fps="${FPS}" data-no-timeline data-aspect="${model.aspect}">
${p.stageHtml}
</div>
<script>
${p.script}
</script>
</body>
</html>
`;
  const external = [...html.matchAll(/\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\/[^"'\s>]+/gi), ...html.matchAll(/url\(\s*["']?(?:https?:)?\/\/[^"')]+/gi)].map((m) => m[0]);
  if (external.length) throw new Error(`the composition references the network: ${external.slice(0, 3).join(", ")}`);
  writeFileSync(join(outDir, "index.html"), html);
  writeFileSync(join(outDir, "hyperframes.json"), `${JSON.stringify({ name: title, entry: "index.html" }, null, 2)}\n`);

  const report = {
    effect: meta.id ?? basename(skillDir),
    aspect: model.aspect,
    palette: paletteName,
    canvas: model.canvas,
    duration: model.duration,
    fps: model.fps,
    sections: model.sections,
    uniform: model.uniform,
    presenters: Object.fromEntries(
      sequences.map((l) => {
        const m = l.presenter.media;
        return [
          l.id,
          {
            role: l.presenter.opaque ? "footage" : "presenter",
            place: l.presenter.place,
            box: p.presenters[l.id].box,
            visible: l.presenter.visible,
            video: m ? { file: m.file, fps: m.fps, size: [m.srcW, m.srcH], duration: m.duration, in: m.in, start: m.start, loop: m.loop, anchor: m.anchor ?? null, scale: m.scale ?? 1 } : null,
          },
        ];
      }),
    ),
    layers: model.layers.map((l) => ({ id: l.id, kind: l.kind, ...(l.presenter ? { sequence: l.presenter.opaque ? "footage" : "presenter" } : {}) })),
    occlusion: meta.occlusion ?? null,
    tracks: p.trackCount,
    files,
    warnings,
    advice: model.advice ?? [],
  };
  writeFileSync(join(outDir, "compose.json"), `${JSON.stringify(report, null, 2)}\n`);
  return { ...report, outDir, index: join(outDir, "index.html"), meta };
}
