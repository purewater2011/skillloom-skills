#!/usr/bin/env node
// build.mjs <filmDir> — compile storyboard.json into a HyperFrames project at <filmDir>/film/.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { validateStoryboard, indexResearch } from "./lib/validate.mjs";
import { planTimeline, virtualGrid, applyBeatOffset, beatTime, phraseAlignOn, FPS, frameToSeconds } from "./lib/timing.mjs";
import { palette } from "./lib/tokens.mjs";
import { subsetFonts } from "./lib/fonts.mjs";
import { fitMessage, logoFiles, measureFitted } from "./lib/fit.mjs";
import { logoInks } from "./lib/logo.mjs";
import { imageSize, ffprobe } from "./lib/media-info.mjs";
import { preprocessMusic } from "./lib/audio.mjs";
import { ENGINE, ROOT, canonicalJSON, exists, filmPaths, parseArgs, readJSON, resolveAsset, sha256, sha256File, writeJSON } from "./lib/util.mjs";
import { Anim, sizeFor } from "../engine/scenes/_kit.mjs";
import { statBars } from "./lib/stat-bars.mjs";
import { HF_VERSION } from "./lib/hf.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
const log = (...a) => console.log("  ", ...a);

const sb = readJSON(P.storyboard);
const research = exists(P.researchJSON) ? readJSON(P.researchJSON) : null;
const fps = sb.meta.fps ?? FPS;

// ---------- 1. beat grid ----------
let grid;
if (sb.music.source === "none") {
  grid = { beats: virtualGrid(sb.music.virtual_bpm ?? 120, 4096), downbeat_phase: 0, bpm: sb.music.virtual_bpm ?? 120, virtual: true };
} else {
  if (!exists(P.beats)) { console.error(`✗ ${P.beats} missing: run node scripts/beats.mjs ${P.dir}`); process.exit(1); }
  const b = readJSON(P.beats);
  grid = { ...b, beats: applyBeatOffset(b.beats, sb.music.beat_offset ?? 0), music_duration: b.duration };
}

// ---------- 2. validate (build stage) ----------
// logos are sized by their ink (the box of their visible pixels) and checked for contrast where they are shown
const logoPaths = logoFiles(sb, P.dir);
const inks = await logoInks([...logoPaths.values()]);
const logoFacts = new Map([...logoPaths].filter(([, f]) => inks.has(f)).map(([ref, f]) => [ref, inks.get(f)]));
const rep = validateStoryboard(sb, { research, stage: "build", filmDir: P.dir, beatsInfo: grid.virtual ? null : grid, production: !!args.production, logos: logoFacts });
for (const w of rep.warnings) log(`warn  ${w}`);
if (rep.errors.length) { for (const e of rep.errors) console.error(`  error ${e}`); console.error(`✗ validate --stage build failed (${rep.errors.length} errors)`); process.exit(1); }

const alignPhrase = phraseAlignOn(sb.music);
const plan = planTimeline(sb.shots, grid, { fps, alignPhrase });
for (const w of plan.warnings) log(`warn  ${w}`);
const totalSeconds = frameToSeconds(plan.totalFrames, fps);
log(`timeline: ${sb.shots.length} shots, ${plan.totalFrames} frames (${totalSeconds.toFixed(3)} s)`);
// every automatic change of a duration is printed, so nothing changes length silently
for (const line of timingAdjustments(sb, plan, grid, { alignPhrase })) log(`adjust ${line}`);
for (const s of sb.shots) {
  if (s.type !== "plate_cards" || s.layout !== "stat") continue;
  const r = statBars(s.cards[0]);
  log(r.bars.length ? `stat ${s.id}: ${r.bars.length} bars proportional to ${r.bars.map((b) => `${b.label} ${b.value}`).join(" / ")} (from ${r.from === "bars" ? "card.bars" : "card.text"})` : `stat ${s.id}: no bars — ${r.reason}`);
}

// ---------- 3. project dir + assets ----------
const FILM = P.film;
rmSync(join(FILM, "assets"), { recursive: true, force: true });
mkdirSync(join(FILM, "assets/fonts"), { recursive: true });
mkdirSync(join(FILM, "vendor"), { recursive: true });
copyFileSync(join(ROOT, "node_modules/gsap/dist/gsap.min.js"), join(FILM, "vendor/gsap.min.js"));
copyFileSync(join(ENGINE, "runtime.js"), join(FILM, "runtime.js"));
copyFileSync(join(ENGINE, "base.css"), join(FILM, "base.css"));

const assetCache = new Map();
const usedAssets = [];
/** Copy an assetRef into film/assets/ (content-addressed). Returns the relative URL or null if missing. */
function asset(ref) {
  if (!ref) return null;
  if (assetCache.has(ref)) return assetCache.get(ref);
  const r = resolveAsset(ref, P.dir);
  let url = null;
  if (exists(r?.path)) {
    const h = sha256File(r.path).slice(0, 16);
    const name = `${h}${extname(r.path).toLowerCase()}`;
    copyFileSync(r.path, join(FILM, "assets", name));
    url = `assets/${name}`;
    usedAssets.push({ ref, file: url, sha256: h });
  }
  assetCache.set(ref, url);
  return url;
}
function readText(ref) {
  const r = resolveAsset(ref, P.dir);
  return exists(r?.path) ? readFileSync(r.path, "utf8") : null;
}
/** Mean colour (hex) of an image or clip asset, or of a region of it given as fractions [x0, y0, x1, y1]; null when missing. */
const meanCache = new Map();
function meanColour(ref, region = [0, 0, 1, 1]) {
  const key = `${ref}|${region}`;
  if (meanCache.has(key)) return meanCache.get(key);
  const r = resolveAsset(ref, P.dir);
  let hex = null;
  if (exists(r?.path) && /\.(png|jpe?g|webp|mp4|mov|webm)$/i.test(r.path)) {
    try {
      const [x0, y0, x1, y1] = region;
      const crop = `crop=iw*${x1 - x0}:ih*${y1 - y0}:iw*${x0}:ih*${y0}`;
      // a clip: its frame at 1 s (or its middle when shorter)
      const at = /\.(mp4|mov|webm)$/i.test(r.path) ? ["-ss", String(Math.min(1, (ffprobe(r.path).duration ?? 2) / 2))] : [];
      const buf = execFileSync("ffmpeg", ["-v", "error", ...at, "-i", r.path, "-vf", `${crop},scale=1:1:flags=area`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
      hex = `#${[...buf.subarray(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
    } catch { hex = null; }
  }
  meanCache.set(key, hex);
  return hex;
}
function assetSize(ref) {
  const r = resolveAsset(ref, P.dir);
  if (!exists(r?.path)) return null;
  try { return imageSize(r.path); } catch { return null; }
}

// ---------- 4. scenes ----------
const scenes = {};
for (const t of new Set(sb.shots.map((s) => s.type))) {
  const f = join(ENGINE, "scenes", `${t}.mjs`);
  if (!existsSync(f)) { console.error(`✗ scene type ${t} is not implemented (engine/scenes/${t}.mjs)`); process.exit(1); }
  scenes[t] = await import(pathToFileURL(f).href);
}

const pal = palette(sb);
const lang = sb.meta.language;
const ix = indexResearch(research);
const baseCtx = {
  sb, research, ix, pal, fps, lang, seed: sb.meta.seed ?? 1, beats: grid.beats, filmDir: P.dir,
  asset, assetSize, meanColour, readText, fontSize: sizeFor, anim: new Anim(), M: new Map(), prevDividerIndex: undefined,
};
const shotCtx = (shot, i) => {
  const p = plan.shots[i];
  const t0 = frameToSeconds(p.startFrame, fps);
  const t1 = frameToSeconds(p.endFrame, fps);
  return Object.assign(baseCtx, {
    plan: p, t0, t1, dur: t1 - t0,
    tb: (b) => beatTime(grid.beats, p.beatStart + b),
    period: beatTime(grid.beats, p.beatStart + 1) - beatTime(grid.beats, p.beatStart),
    bgFor: (s) => (s.transition_in === "continue" && i > 0 && sb.shots[i - 1].type !== "cold_open" ? "none" : s.background ?? "porcelain"),
  });
};

// fonts: subset to every string the film can show
const allText = JSON.stringify(sb) + (research?.brand?.name ?? "");
const fonts = subsetFonts(allText, join(FILM, "assets/fonts"));
log(`fonts: ${fonts.files.map((f) => f.name).join(", ")}`);

baseCtx.logoInk = (ref) => logoFacts.get(ref) ?? null;

// measure pass: every line with the subset fonts; a line too wide for its room shrinks within its scene's range
const items = [];
sb.shots.forEach((s, i) => { items.push(...(scenes[s.type].measures?.(s, shotCtx(s, i)) ?? [])); });
baseCtx.prevDividerIndex = undefined;
const fitted = items.length ? await measureFitted(items, fonts.files) : { M: new Map(), problems: [], shrunk: [] };
const M = fitted.M;
baseCtx.M = M;
const fitErrors = fitted.problems.map(fitMessage);
sb.shots.forEach((s, i) => fitErrors.push(...(scenes[s.type].fitProblems?.(s, shotCtx(s, i)) ?? [])));
baseCtx.prevDividerIndex = undefined;
if (fitErrors.length) { for (const e of fitErrors) console.error(`  error ${e}`); console.error(`✗ text does not fit (${fitErrors.length} errors)`); process.exit(1); }
for (const { item, from, to } of fitted.shrunk.filter((x, k, all) => all.findIndex((y) => (y.item.fit.group ?? y.item.key) === (x.item.fit.group ?? x.item.key)) === k)) log(`fit    ${item.fit.where ?? item.key}: ${to}px instead of ${from}px`);
log(`text-fit: ${items.length} lines measured`);

// render pass
const sections = [];
const rootExtras = [];
const manifestShots = [];
sb.shots.forEach((s, i) => {
  const ctx = shotCtx(s, i);
  const p = ctx.plan;
  const out = scenes[s.type].render(s, ctx);
  const z = 10 + 4 * i;
  const visStart = frameToSeconds(p.visibleStartFrame, fps);
  const visDur = frameToSeconds(p.endFrame - p.visibleStartFrame, fps);
  const track = 1 + (i % 2);
  sections.push(`<section id="${s.id}" class="clip shot shot--${s.type}" data-start="${visStart}" data-duration="${visDur}" data-track-index="${track}" style="z-index:${z}">${out.html}</section>`);
  for (const r of out.root ?? []) rootExtras.push(r({ start: visStart, duration: visDur, z: z - 1, track: 3 + (i % 2) }));
  if (p.transition_in === "crossfade") {
    ctx.anim.to(`#${s.id}`, "opacity", 0, 1, visStart, frameToSeconds(p.startFrame - p.visibleStartFrame, fps), "none");
    for (const sel of out.rootSelectors ?? []) ctx.anim.to(sel, "opacity", 0, 1, visStart, frameToSeconds(p.startFrame - p.visibleStartFrame, fps), "none");
  }
  manifestShots.push({
    id: s.id, type: s.type, chapter: s.chapter ?? null, index: i,
    beat_start: p.beatStart, beats: p.beats, start_frame: p.startFrame, end_frame: p.endFrame,
    visible_start_frame: p.visibleStartFrame, transition_in: p.transition_in,
    start_s: frameToSeconds(p.startFrame, fps), end_s: frameToSeconds(p.endFrame, fps),
    settled_at: Math.min(out.settled ?? ctx.t0, ctx.t1 - 1 / fps),
    internal_cut_frames: out.internalCuts ?? [],
    ...(out.holds ? { holds: out.holds } : {}),
    hash: sha256(canonicalJSON(s)).slice(0, 16),
  });
});

// ---------- 5. audio ----------
let audioTag = "";
let musicInfo = null;
if (sb.music.source !== "none") {
  const job = (sb.media ?? []).find((m) => m.kind === "music");
  const ref = sb.music.path ?? job?.out;
  const src = resolveAsset(ref, P.dir).path;
  const out = join(FILM, "assets/music.flac");
  musicInfo = preprocessMusic(src, out, totalSeconds);
  audioTag = `<audio id="music" src="assets/music.flac" data-start="0" data-duration="${totalSeconds}" data-track-index="10" data-volume="1"></audio>`;
  log(`music: ${ref} → assets/music.flac (input ${musicInfo.input_i} LUFS)`);
  const inDur = (() => { try { return ffprobe(src).duration; } catch { return null; } })();
  if (inDur != null) log(`adjust music: ${inDur.toFixed(2)} s → ${totalSeconds.toFixed(2)} s (trimmed to the film, 2 s fade-out, normalised to −16 LUFS)`);
}

// ---------- 6. index.html ----------
const tweens = baseCtx.anim.tweens;
{ // same-property overlaps break seek determinism (any-order seeking must give identical frames) — refuse to build
  const chains = new Map();
  for (const t of tweens) { const k = `${t.s}|${t.p}`; if (!chains.has(k)) chains.set(k, []); chains.get(k).push(t); }
  const bad = [];
  for (const [k, c] of chains) { c.sort((a, b) => a.a - b.a); for (let i = 1; i < c.length; i++) if (c[i].a < c[i - 1].a + c[i - 1].d - 1e-6) bad.push(`${k} @${c[i].a}`); }
  if (bad.length) { console.error(`✗ overlapping tweens: ${bad.slice(0, 8).join("; ")}`); process.exit(1); }
}
const warm = [400, 500, 600].map((w) => `<span style="font-weight:${w}">${allTextChars(allText)}</span>`).join("");
const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1920, height=1080">
<title>${escapeHTML(sb.meta.product)} — launch film</title>
<link rel="icon" href="data:,">
<style>${fonts.css}</style>
<link rel="stylesheet" href="base.css">
<script src="vendor/gsap.min.js"></script>
<script src="runtime.js"></script>
</head>
<body>
<div id="stage" data-composition-id="film" data-start="0" data-width="1920" data-height="1080" data-duration="${totalSeconds}" data-fps="${fps}">
<div id="layer-bg" class="layer-bg clip" data-start="0" data-duration="${totalSeconds}" data-track-index="0" style="z-index:0;background:${pal.canvas}"></div>
<div id="fontwarm" class="fontwarm" data-layout-ignore aria-hidden="true">${warm}</div>
${sections.join("\n")}
${rootExtras.join("\n")}
${audioTag}
</div>
<script>window.__LF = ${JSON.stringify({ tweens })};</script>
<script>
  window.__timelines = window.__timelines || {};
  const tl = LaunchFilm.buildTimeline(window.__LF.tweens);
  window.__timelines["film"] = tl;
</script>
</body>
</html>
`;
writeFileSync(join(FILM, "index.html"), html);
writeJSON(join(FILM, "hyperframes.json"), { name: sb.meta.product, entry: "index.html" });

// ---------- 7. manifest ----------
const manifest = {
  version: 1, built_with: { hyperframes: HF_VERSION }, fps, width: 1920, height: 1080,
  total_frames: plan.totalFrames, total_seconds: totalSeconds,
  bpm: grid.bpm ?? null, virtual_grid: !!grid.virtual, cold_open_end_beat: plan.a, end_beat: plan.endBeat,
  end_card_extension: plan.endCardExtension, downbeat_phase: grid.downbeat_phase ?? 0,
  music: musicInfo ? { file: "assets/music.flac", ...musicInfo } : null,
  shots: manifestShots,
  cuts: manifestShots.slice(1).filter((s) => s.transition_in !== "crossfade").map((s) => s.start_frame)
    .concat(manifestShots.flatMap((s) => s.internal_cut_frames)).sort((a, b) => a - b),
  assets: usedAssets, tweens: tweens.length, storyboard_hash: sha256(canonicalJSON(sb)).slice(0, 16),
};
writeJSON(join(FILM, "manifest.json"), manifest);
console.log(`✓ build: ${FILM}/index.html — ${sb.shots.length} shots, ${tweens.length} tweens, ${totalSeconds.toFixed(2)} s`);

/** Human-readable list of the durations the build decided by itself (cold open, end card, frame snapping). */
function timingAdjustments(sb, plan, grid, { alignPhrase }) {
  const out = [];
  const sec = (b) => beatTime(grid.beats, b);
  const cold = plan.shots[0];
  if (cold?.type === "cold_open") out.push(`cold_open ${cold.id}: ends on beat #${plan.a} = ${frameToSeconds(cold.endFrame, fps).toFixed(3)} s (the first beat at or after 1.6 s; its beats are never set by hand)`);
  const end = plan.shots.at(-1), endShot = sb.shots.at(-1);
  if (end?.type === "end_card") {
    const ext = plan.endCardExtension;
    if (ext) {
      const d = sec(plan.endBeat) - sec(plan.endBeat - ext);
      out.push(`end_card ${end.id}: ${endShot.beats} → ${endShot.beats + ext} beats (${ext > 0 ? "+" : ""}${ext}, ${d >= 0 ? "+" : ""}${d.toFixed(2)} s) so the film ends on an 8-beat phrase of the music; set music.phrase_align: false to keep ${endShot.beats}`);
    } else if (alignPhrase) out.push(`end_card ${end.id}: ${endShot.beats} beats, already ends on an 8-beat phrase (phrase_align on)`);
    else out.push(`end_card ${end.id}: ${endShot.beats} beats as written (phrase_align off${sb.music.source === "none" ? ": no music" : ""})`);
  }
  let late = 0;
  for (const p of plan.shots.slice(1)) late = Math.max(late, p.startFrame / fps - grid.beats[p.beatStart]);
  out.push(`cuts: each lands on the first frame at or after its beat (at most ${(late * 1000).toFixed(1)} ms late)`);
  return out;
}

function escapeHTML(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
function allTextChars(t) { return escapeHTML([...new Set([...t])].filter((c) => c.trim()).join("")); }
