#!/usr/bin/env node
// validate-video.mjs <film.mp4> [--min-seconds 45] [--max-seconds 90] [--expect-audio] [--json]
//
// Checks a rendered launch film against the output contract: H.264 / yuv420p MP4 (full-range 4:2:0 passes with a
// note), 16:9 at 1280×720 or larger, constant 30 fps with no missing frames, duration inside [min, max], real picture content
// (not blank, not frozen) and, when there is a soundtrack (or --expect-audio), an AAC/stereo track at a
// sane loudness (integrated −20…−12 LUFS, true peak ≤ −1 dBTP). Needs only ffmpeg/ffprobe on PATH.
// Exit 0 = pass, 1 = contract failure, 2 = usage error or unreadable file.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(k);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const file = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && /^--(min|max)-seconds$/.test(argv[i - 1])));
const minS = Number(opt("--min-seconds", "5"));
const maxS = Number(opt("--max-seconds", "90"));
const FPS = 30;

if (!file || !Number.isFinite(minS) || !Number.isFinite(maxS) || minS > maxS) {
  console.error("usage: node scripts/validate-video.mjs <film.mp4> [--min-seconds N] [--max-seconds N] [--expect-audio] [--json]");
  process.exit(2);
}
if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size === 0) {
  console.error(`FAIL: ${file} does not exist or is empty`);
  process.exit(2);
}

const checks = [];
const pass = (name, detail) => checks.push({ name, ok: true, detail });
const failc = (name, detail) => checks.push({ name, ok: false, detail });
const note = (name, detail) => checks.push({ name, ok: true, note: true, detail });

function run(cmd, args, maxBuffer = 1 << 26) {
  const r = spawnSync(cmd, args, { encoding: "buffer", maxBuffer });
  if (r.error) { console.error(`FAIL: cannot run ${cmd}: ${r.error.message} (install FFmpeg and put it on PATH)`); process.exit(2); }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr.toString("utf8") };
}

const probe = run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
let info;
try { info = JSON.parse(probe.stdout.toString("utf8")); } catch { info = null; }
if (probe.status !== 0 || !info?.format) {
  console.error(`FAIL: ffprobe cannot read ${file}: ${probe.stderr.trim().split("\n").pop() ?? ""}`);
  process.exit(2);
}
const video = info.streams.find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
const audio = info.streams.find((s) => s.codec_type === "audio");
const ratio = (r) => { const [a, b] = String(r ?? "0/1").split("/").map(Number); return b ? a / b : a; };

// ---- container
if (/mp4|mov/.test(info.format.format_name ?? "")) pass("container", info.format.format_name);
else failc("container", `${info.format.format_name} (need MP4)`);

// ---- video stream
let duration = Number(info.format.duration);
if (!video) failc("video stream", "no video stream");
else {
  if (video.codec_name === "h264") pass("video codec", `h264 (${video.profile ?? "?"})`);
  else failc("video codec", `${video.codec_name} (need h264)`);
  // 8-bit 4:2:0 is the contract. Limited (tv) range, or untagged (players read it as tv), passes. Full range is
  // still 8-bit 4:2:0 and plays: FFmpeg 9 encodes JPEG/PNG frame sequences that way unless told otherwise and reports
  // it as yuvj420p (newer builds as yuv420p flagged pc), so it passes with a note. 4:2:2, 4:4:4, 10-bit and RGB fail.
  const range = video.color_range && video.color_range !== "unknown" ? video.color_range : null;
  if (video.pix_fmt === "yuv420p" && range !== "pc") pass("pixel format", `yuv420p${range ? ` (${range} range)` : ""}`);
  else if (video.pix_fmt === "yuvj420p" || video.pix_fmt === "yuv420p")
    note("pixel format", `${video.pix_fmt}, full (pc) range: 8-bit 4:2:0, accepted. For the widest player and upload support convert it to limited range: ffmpeg -i <in.mp4> -vf scale=out_range=tv -c:v libx264 -pix_fmt yuv420p -color_range tv -c:a copy <out.mp4>`);
  else failc("pixel format", `${video.pix_fmt} (need 8-bit 4:2:0, yuv420p, for players and social upload)`);

  const w = video.width, h = video.height;
  const sixteenNine = Math.abs(w / h - 16 / 9) < 0.01;
  if (sixteenNine && w >= 1280 && h >= 720 && w % 2 === 0 && h % 2 === 0) pass("resolution", `${w}×${h} (16:9)`);
  else failc("resolution", `${w}×${h} (need 16:9, at least 1280×720)`);

  const fps = ratio(video.avg_frame_rate) || ratio(video.r_frame_rate);
  if (Math.abs(fps - FPS) < 0.01) pass("frame rate", `${fps.toFixed(3)} fps`);
  else failc("frame rate", `${fps.toFixed(3)} fps (need ${FPS})`);

  const vDur = Number(video.duration);
  if (Number.isFinite(vDur) && vDur > 0) duration = Math.min(duration || vDur, vDur) || vDur;
  const frames = Number(video.nb_frames);
  if (Number.isFinite(frames) && frames > 0 && Number.isFinite(vDur)) {
    const expected = Math.round(vDur * FPS);
    if (Math.abs(frames - expected) <= 2) pass("frame count", `${frames} frames`);
    else failc("frame count", `${frames} frames for ${vDur.toFixed(3)} s (expected ${expected}: dropped or duplicated frames)`);
  }
}

// ---- duration
if (!Number.isFinite(duration) || duration <= 0) failc("duration", "unknown");
else if (duration + 0.05 < minS || duration - 0.05 > maxS) failc("duration", `${duration.toFixed(2)} s (allowed ${minS}–${maxS} s)`);
else pass("duration", `${duration.toFixed(2)} s (allowed ${minS}–${maxS} s)`);

// ---- picture content: 12 evenly spaced stills, 64×36 grey
if (video && Number.isFinite(duration) && duration > 0) {
  const N = 12, W = 64, H = 36;
  const stats = [];
  for (let i = 0; i < N; i++) {
    const t = Math.max(0, Math.min(duration - 0.05, (duration * (i + 0.5)) / N));
    const r = run("ffmpeg", ["-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", `scale=${W}:${H},format=gray`, "-f", "rawvideo", "-"]);
    const px = r.stdout;
    if (r.status !== 0 || px.length < W * H) { stats.push(null); continue; }
    let sum = 0, sq = 0;
    for (let k = 0; k < W * H; k++) { sum += px[k]; sq += px[k] * px[k]; }
    const mean = sum / (W * H);
    stats.push({ mean, std: Math.sqrt(Math.max(0, sq / (W * H) - mean * mean)), sig: px.subarray(0, W * H).toString("base64") });
  }
  const ok = stats.filter(Boolean);
  if (ok.length < N - 1) failc("decode", `${N - ok.length} of ${N} sample frames could not be decoded`);
  const blank = ok.filter((s) => s.std < 2).length;
  if (blank > N / 2) failc("picture", `${blank} of ${N} sample frames are flat (blank or a single colour)`);
  else pass("picture", `${N - blank} of ${N} sample frames carry content`);
  const distinct = new Set(ok.map((s) => s.sig)).size;
  if (ok.length >= 3 && distinct < Math.ceil(ok.length / 2)) failc("motion", `only ${distinct} distinct images in ${ok.length} samples (frozen video)`);
  else pass("motion", `${distinct} distinct images in ${ok.length} samples`);
}

// ---- audio
if (!audio) {
  if (flag("--expect-audio")) failc("audio", "no audio stream (a soundtrack was expected)");
  else note("audio", "no soundtrack (silent film)");
} else {
  if (audio.codec_name === "aac") pass("audio codec", `aac, ${audio.sample_rate} Hz, ${audio.channels} ch`);
  else failc("audio codec", `${audio.codec_name} (need aac)`);
  if (![44100, 48000].includes(Number(audio.sample_rate))) failc("sample rate", `${audio.sample_rate} Hz (need 44100 or 48000)`);
  const r = run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const tail = r.stderr.slice(r.stderr.lastIndexOf("Summary:"));
  const lufs = Number(/I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(tail)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(tail.slice(tail.indexOf("True peak")))?.[1]);
  if (!Number.isFinite(lufs)) failc("loudness", "soundtrack is silent or unmeasurable");
  else if (lufs < -20 || lufs > -12) failc("loudness", `${lufs.toFixed(1)} LUFS integrated (need −20…−12, target −16)`);
  else pass("loudness", `${lufs.toFixed(1)} LUFS integrated`);
  if (Number.isFinite(peak)) {
    if (peak > -1.0) failc("true peak", `${peak.toFixed(1)} dBTP (need ≤ −1.0)`);
    else pass("true peak", `${peak.toFixed(1)} dBTP`);
  }
  const aDur = Number(audio.duration);
  if (Number.isFinite(aDur) && Number.isFinite(duration) && Math.abs(aDur - duration) > 0.5) failc("audio length", `${aDur.toFixed(2)} s vs video ${duration.toFixed(2)} s`);
}

const failed = checks.filter((c) => !c.ok);
if (flag("--json")) console.log(JSON.stringify({ ok: failed.length === 0, file, checks }, null, 2));
else {
  for (const c of checks) console.log(`${c.ok ? (c.note ? "note" : "ok  ") : "FAIL"}  ${c.name}: ${c.detail}`);
  console.log(failed.length ? `FAIL: ${failed.length} check(s) failed for ${file}` : `PASS: ${file}`);
}
process.exit(failed.length ? 1 : 0);
