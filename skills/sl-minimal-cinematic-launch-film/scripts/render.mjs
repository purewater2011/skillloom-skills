#!/usr/bin/env node
// render.mjs <filmDir> [--res 1080p|4k|2k] [--workers N] [--out <film.mp4>] [--png-sequence <dir>]
// 1080p / 4K go straight through HyperFrames (CRF 16, strict); 2K = 4K downscaled with lanczos.
// The finished film is kept in ONE place: next to the film folder (<parent>/<product>-launch-film.mp4) unless --out
// says otherwise, so it lands in the user's project directory and is the newest (and only) MP4 of the render there.
// renders/ keeps summary.json (which records that path) and no copy of the film; intermediates are deleted.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hf, renderViewport, viewportAdvice } from "./lib/hf.mjs";
import { ffprobe } from "./lib/media-info.mjs";
import { loudness } from "./lib/audio.mjs";
import { defaultFilmOut, filmPaths, parseArgs, readJSON, sha256File, writeJSON } from "./lib/util.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
const res = args.res ?? "1080p";
const manifest = readJSON(join(P.film, "manifest.json"));
const sb = readJSON(P.storyboard);
mkdirSync(P.renders, { recursive: true });

/** Move a finished file into place: rename, or across file systems copy next to the target and rename there, so a
 * half-copied file never sits at the delivery path. */
function moveInto(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  try { renameSync(from, to); return; } catch { /* other file system */ }
  const part = `${to}.partial`;
  try { copyFileSync(from, part); renameSync(part, to); } finally { rmSync(part, { force: true }); }
  rmSync(from, { force: true });
}

// the browser must give HyperFrames a full 1920×1080 page, or every frame ends in a black band (lib/hf.mjs renderViewport)
{
  const vp = await renderViewport();
  if (!vp.ok) { console.error(`✗ render: ${viewportAdvice(vp)}`); process.exit(1); }
}

/** `ownOutput`: `out` is our own temporary file, removed when the render fails (never a user's folder). */
function hfRender(resolution, out, extra = [], { ownOutput = false } = {}) {
  const t = Date.now();
  const flags = ["render", P.film, "--resolution", resolution, "--fps", "30", "--crf", "16", "--no-best-effort", "--strict", "--quiet", "-o", out, ...extra];
  if (args.workers) flags.push("--workers", String(args.workers));
  const r = hf(flags);
  if (r.status !== 0) { if (ownOutput) rmSync(out, { force: true }); console.error(r.stdout.slice(-3000), r.stderr.slice(-3000)); throw new Error(`hyperframes render failed (${r.status})`); }
  if (!existsSync(out) || (statSync(out).isFile() && statSync(out).size === 0)) throw new Error(`render produced no output: ${out}`);
  return (Date.now() - t) / 1000;
}

if (args["png-sequence"]) {
  const dir = args["png-sequence"];
  const secs = hfRender("landscape", dir, ["--format", "png-sequence"]);
  console.log(`✓ png sequence → ${dir} (${secs.toFixed(1)} s)`);
  process.exit(0);
}

const final = args.out ? resolve(args.out) : defaultFilmOut(P, sb.meta.product, res);
// HyperFrames writes into renders/ first (a partial file never sits at the delivery path), then the film moves out
const tmp = (name) => join(P.renders, `.${name}.partial.mp4`);
let secs;
const own = { ownOutput: true };
if (res === "1080p") { secs = hfRender("landscape", tmp("film-1080p"), [], own); moveInto(tmp("film-1080p"), final); }
else if (res === "4k") { secs = hfRender("landscape-4k", tmp("film-4k"), [], own); moveInto(tmp("film-4k"), final); }
else if (res === "2k") {
  const k4 = tmp("film-4k-for-2k");
  secs = hfRender("landscape-4k", k4, [], own);
  const k2 = tmp("film-2k");
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", k4, "-vf", "scale=2560:1440:flags=lanczos", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", k2]);
  rmSync(k4, { force: true });
  moveInto(k2, final);
} else throw new Error(`unknown --res ${res}`);
// a project rendered by an older version may still hold renders/film-<res>.mp4: drop that duplicate (unless --out
// delivered the film exactly there)
const legacy = join(P.renders, `film-${res}.mp4`);
if (resolve(legacy) !== final) rmSync(legacy, { force: true });

const meta = ffprobe(final);
const summaryPath = join(P.renders, "summary.json");
const prev = existsSync(summaryPath) ? readJSON(summaryPath) : { renders: {} };
prev.renders[res] = {
  file: final, seconds: meta.duration, frames: meta.video.frames, width: meta.video.width, height: meta.video.height,
  render_seconds: secs, sha256: sha256File(final), loudness: meta.audio ? loudness(final) : null,
};
writeJSON(summaryPath, {
  ...prev, product: sb.meta.product, shots: manifest.shots.length, bpm: manifest.bpm, total_frames: manifest.total_frames,
  media_cost_usd: existsSync(join(P.dir, "media-ledger.json")) ? readJSON(join(P.dir, "media-ledger.json")).spent_usd ?? 0 : 0,
  // spend per unit (USD, CNY, credits …) — units are never converted into each other
  media_cost: existsSync(join(P.dir, "media-ledger.json")) ? readJSON(join(P.dir, "media-ledger.json")).spent ?? {} : {},
  final: { ...(prev.final ?? {}), [res]: final },
});
console.log(`✓ render ${res}: ${meta.duration.toFixed(2)} s, ${meta.video.width}×${meta.video.height}, ${secs.toFixed(1)} s render`);
console.log(`✓ film: ${final}`);
