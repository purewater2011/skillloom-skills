#!/usr/bin/env node
// Background removal for presenter skills (ships with them: run.mjs --media, doctor.mjs). Wraps the pinned HyperFrames
// `remove-background` (model u2net_human_seg on onnxruntime-node).
//
// The layering this serves is HyperFrames' own "text behind the subject" recipe: bottom = the original footage, middle =
// the title, top = the presenter cut out of the same footage. The cut-out lies exactly on its own pixels, so it only
// shows where it covers the title; nowhere is a background reconstructed. (remove-background's --background-output is a
// plate with a person-shaped hole, and a hole filled from other frames would be soft and unstable at the edges, so no
// clean plate is made here.)
//
// Video in → <outDir>/
//   footage.webm    the footage over the chosen range, normalised to 30 fps constant (nearest source frame, by frame
//                   number), VP9 tagged BT.709 — the effect's bottom layer
//   presenter.webm  remove-background of footage.webm: VP9 with alpha (alpha_mode=1), the same frames and timestamps,
//                   so the two layers stay frame-locked in the buyer's render and in the preview
//   matte.json      what was done, plus an analysis of the alpha: where the face is (presenter.anchor suggestion), how
//                   soft the edge is and how much it flickers from frame to frame
// Image in → presenter.png (remove-background's PNG) and the image itself as the backdrop.
//
// First use (HyperFrames does this itself, once per machine): installs onnxruntime-node 1.21.1 into
// ~/.cache/hyperframes/optional (npm, network) and downloads the u2net_human_seg weights (~168 MB) into
// ~/.cache/hyperframes/background-removal/models; inference takes about 1.5 GB of memory. Everything else is offline.
// Results are cached: the same input, range and settings reuse <outDir> (matte.json records the key).
//
// CLI (development and P090-10): node engine/matte.mjs <input> <outDir> [--from <s>] [--to <s>] [--device auto|cpu|coreml]
//   [--quality fast|balanced|best] [--split <fps>] [--sheet <file.jpg>] [--force] [--info]
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BUYER_DIR, hf, localFile } from "./buyer/hf.mjs";
import { alphaDecoderArgs, probeVideo } from "./buyer/media.mjs";

export const MATTE_FPS = 30;
const VERSION = 2; // bump when the outputs change for the same input
const IMAGE = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MODEL = { name: "u2net_human_seg", file: join(homedir(), ".cache", "hyperframes", "background-removal", "models", "u2net_human_seg.onnx"), approxBytes: 176e6 };
const ORT = { name: "onnxruntime-node", version: "1.21.1", dir: join(homedir(), ".cache", "hyperframes", "optional", "onnxruntime-node@1.21.1") };

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} failed (exit ${r.status}): ${String(r.stderr ?? r.error ?? "").trim().split("\n").slice(-4).join(" | ")}`);
  return r;
};
const sha256File = (file) =>
  new Promise((ok, fail) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("end", () => ok(h.digest("hex")))
      .on("error", fail);
  });
const r4 = (v) => Number(v.toFixed(4));

/** Matrix ffmpeg should read the source with: its tag, else what Chrome (and HyperFrames' frame extraction) assumes. */
function sourceMatrix(meta) {
  const tagged = { bt709: "bt709", smpte170m: "bt601", bt470bg: "bt601", "bt2020nc": "bt2020" }[meta.colorSpace ?? ""];
  if (tagged) return tagged;
  return Math.max(meta.width, meta.height) >= 720 ? "bt709" : "bt601";
}

/** The footage over [from, to) at 30 fps constant, VP9 BT.709 (the effect's backdrop and remove-background's input). */
function normalise(input, meta, { from, to, out }) {
  const src = meta.fps;
  if (!(src > 0)) throw new Error(`${input}: unknown frame rate`);
  const n0 = Math.round(from * src);
  const n1 = Math.max(n0, Math.ceil(to * src) - 1);
  const frames = Math.floor((to - from) * MATTE_FPS + 1e-6);
  if (frames < 1) throw new Error(`${input}: the range ${from}–${to} s holds no frame`);
  const vf = [
    `select='between(n\\,${n0}\\,${n1})'`,
    `setpts=N/(${src}*TB)`, // exact timestamps by frame number (WebM and VFR stamps are only approximately n/fps)
    `fps=${MATTE_FPS}:round=near`,
    `scale=in_color_matrix=${sourceMatrix(meta)}:in_range=${meta.colorRange === "pc" ? "pc" : "tv"}:out_color_matrix=bt709:out_range=tv`,
    "format=yuv420p",
  ].join(",");
  run("ffmpeg", [
    "-hide_banner", "-v", "error", "-y", "-i", input, "-an", "-sn", "-dn", "-vf", vf, "-frames:v", String(frames), "-r", String(MATTE_FPS),
    "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "16", "-deadline", "good", "-row-mt", "1", "-cpu-used", "4", "-auto-alt-ref", "0",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-fflags", "+bitexact", "-flags:v", "+bitexact", out,
  ]);
  return { frames, firstSourceFrame: n0 };
}

/** Reads a raw gray stream frame by frame. */
async function* grayFrames(args, frameBytes) {
  const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  ff.stderr.on("data", (d) => (err += d));
  const done = new Promise((ok, fail) => ff.on("close", (c) => (c === 0 ? ok() : fail(new Error(`ffmpeg exit ${c}: ${err.slice(-400)}`)))));
  let buf = Buffer.alloc(0);
  for await (const chunk of ff.stdout) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= frameBytes) {
      yield buf.subarray(0, frameBytes);
      buf = buf.subarray(frameBytes);
    }
  }
  await done;
}

/**
 * Where the face is, from the mean alpha: the top of the head, then the neck (the narrowest row between the head's
 * widest row and the shoulders); the face centre sits 55 % of the way from the top of the head to the neck. Fractions
 * of the frame. `method` says which rule found it ("neck", or "fallback" when no shoulders are in frame).
 */
export function estimateAnchor(mean, w, h) {
  const width = new Float64Array(h);
  const cx = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0;
    let sx = 0;
    for (let x = 0; x < w; x++)
      if (mean[y * w + x] > 0.5) {
        n++;
        sx += x;
      }
    width[y] = n;
    cx[y] = n ? sx / n : 0;
  }
  let top = -1;
  for (let y = 0; y < h; y++)
    if (width[y] >= Math.max(3, 0.02 * w)) {
      top = y;
      break;
    }
  if (top < 0) return null;
  let headMax = 0;
  let headMaxY = top;
  let neck = -1;
  let neckW = Number.POSITIVE_INFINITY;
  for (let y = top; y < h; y++) {
    if (neck < 0 && width[y] > headMax) {
      headMax = width[y];
      headMaxY = y;
    }
    if (y > headMaxY && width[y] < 0.9 * headMax && width[y] < neckW) {
      neckW = width[y];
      neck = y;
    }
    if (neck >= 0 && width[y] > 1.35 * headMax) break; // shoulders: the neck found so far stands
    if (neck >= 0 && y === h - 1) neck = -1; // no shoulders below the narrowing: not a neck
  }
  const centroid = (y0, y1) => {
    let n = 0;
    let s = 0;
    for (let y = y0; y <= y1; y++) {
      n += width[y];
      s += cx[y] * width[y];
    }
    return n ? s / n : w / 2;
  };
  // a point on the hair edge (left side of the head, halfway between the top and the face centre), for edge sheets
  const edgeAt = (yc) => {
    const y = Math.max(top, Math.min(h - 1, Math.round(yc)));
    let x = 0;
    while (x < w - 1 && mean[y * w + x] <= 0.5) x++;
    return { x: r4(x / w), y: r4(y / h) };
  };
  if (neck > top) {
    const y = top + 0.55 * (neck - top);
    return { x: r4(centroid(top, neck) / w), y: r4(y / h), top: r4(top / h), neck: r4(neck / h), method: "neck", edge: edgeAt((top + y) / 2) };
  }
  const headH = Math.min(h - 1 - top, 1.35 * headMax);
  const y = top + 0.5 * headH;
  return { x: r4(centroid(top, Math.round(top + headH)) / w), y: r4(y / h), top: r4(top / h), neck: null, method: "fallback", edge: edgeAt((top + y) / 2) };
}

/**
 * Alpha statistics of a matted video (analysis at ≤ 640 px wide): mean alpha → anchor; per frame the edge softness
 * (semi-transparent pixels per boundary pixel, in source px), the edge flicker (|α − median of α over the frame and its
 * two neighbours| on edge pixels: frame-to-frame jitter that is not motion) and consecutive-frame IoU; the union box.
 */
export async function analyseAlpha(file, meta = probeVideo(file)) {
  const aw = Math.min(640, meta.width);
  const ah = Math.max(2, Math.round((meta.height * aw) / meta.width / 2) * 2);
  const P = aw * ah;
  const k = meta.width / aw; // source px per analysis px
  const mean = new Float64Array(P);
  const ring = [];
  const soft = [];
  const flicker = [];
  const jittery = [];
  const iou = [];
  const area = [];
  let n = 0;
  let box = null;
  const stats = (a) => {
    let semi = 0;
    let boundary = 0;
    let ar = 0;
    let x0 = aw;
    let y0 = ah;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < ah; y++)
      for (let x = 0; x < aw; x++) {
        const i = y * aw + x;
        const v = a[i];
        if (v > 15 && v < 240) semi++;
        if (v > 2) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        if (v > 127) {
          ar++;
          if ((x > 0 && a[i - 1] <= 127) || (x < aw - 1 && a[i + 1] <= 127) || (y > 0 && a[i - aw] <= 127) || (y < ah - 1 && a[i + aw] <= 127)) boundary++;
        }
      }
    return { semi, boundary, area: ar, box: x1 >= 0 ? [x0, y0, x1, y1] : null };
  };
  const decode = ["-hide_banner", "-v", "error", ...alphaDecoderArgs(meta), "-i", file, "-vf", `alphaextract,scale=${aw}:${ah}:flags=area`, "-f", "rawvideo", "-pix_fmt", "gray", "-"];
  for await (const f of grayFrames(decode, P)) {
    const a = Uint8Array.from(f);
    for (let i = 0; i < P; i++) mean[i] += a[i];
    const s = stats(a);
    soft.push(s.boundary ? (s.semi / s.boundary) * k : 0);
    area.push(s.area);
    if (s.box) box = box ? [Math.min(box[0], s.box[0]), Math.min(box[1], s.box[1]), Math.max(box[2], s.box[2]), Math.max(box[3], s.box[3])] : s.box;
    ring.push(a);
    if (ring.length > 3) ring.shift();
    if (ring.length >= 2) {
      const [p, c] = ring.length === 3 ? [ring[1], ring[2]] : [ring[0], ring[1]];
      let inter = 0;
      let uni = 0;
      for (let i = 0; i < P; i++) {
        const A = p[i] > 127;
        const B = c[i] > 127;
        if (A && B) inter++;
        if (A || B) uni++;
      }
      iou.push(uni ? inter / uni : 1);
    }
    if (ring.length === 3) {
      const [p, c, nx] = ring;
      let sum = 0;
      let cnt = 0;
      let jit = 0;
      for (let i = 0; i < P; i++) {
        const v = c[i];
        if (!((v > 15 && v < 240) || (p[i] > 15 && p[i] < 240) || (nx[i] > 15 && nx[i] < 240))) continue;
        const a0 = p[i];
        const a2 = nx[i];
        const med = Math.max(Math.min(a0, v), Math.min(Math.max(a0, v), a2));
        const d = Math.abs(v - med) / 255;
        sum += d;
        cnt++;
        if (d > 0.1) jit++;
      }
      flicker.push(cnt ? sum / cnt : 0);
      jittery.push(cnt ? jit / cnt : 0);
    }
    n++;
  }
  if (!n) throw new Error(`${file}: no frames decoded`);
  for (let i = 0; i < P; i++) mean[i] /= n * 255;
  const sorted = (a) => [...a].sort((x, y) => x - y);
  const pct = (a, q) => (a.length ? sorted(a)[Math.min(a.length - 1, Math.floor(q * a.length))] : 0);
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
  const sd = (a) => Math.sqrt(avg(a.map((v) => (v - avg(a)) ** 2)));
  return {
    frames: n,
    analysisSize: [aw, ah],
    anchor: estimateAnchor(mean, aw, ah),
    box: box ? { x: Math.floor(box[0] * k), y: Math.floor(box[1] * k), w: Math.ceil((box[2] - box[0] + 1) * k), h: Math.ceil((box[3] - box[1] + 1) * k) } : null,
    coverage: r4(avg(area) / P),
    edge: {
      softnessPx: { median: r4(pct(soft, 0.5)), p90: r4(pct(soft, 0.9)) },
      flicker: { mean: r4(avg(flicker)), p95: r4(pct(flicker, 0.95)), max: r4(Math.max(0, ...flicker)) },
      jitteryShare: { mean: r4(avg(jittery)), p95: r4(pct(jittery, 0.95)) },
      iou: { min: r4(Math.min(1, ...iou)), mean: r4(avg(iou)) },
      areaCv: r4(avg(area) ? sd(area) / avg(area) : 0),
    },
  };
}

/** HyperFrames' remove-background with JSON output. First use installs onnxruntime-node and downloads the model. */
function removeBackground(input, output, { device, quality, env }) {
  const args = ["remove-background", input, "-o", output, "--json"];
  if (!IMAGE.has(extname(input).toLowerCase())) args.push("--device", device, "--quality", quality);
  else args.push("--device", device);
  const r = hf(args, { cwd: dirname(output), env, browser: false });
  const line = r.stdout.split("\n").reverse().find((l) => l.trim().startsWith("{"));
  let j = null;
  try {
    j = JSON.parse(line);
  } catch {}
  if (r.status !== 0 || !j?.ok) {
    const why = j?.error ?? `${r.stdout}\n${r.stderr}`.trim().split("\n").slice(-6).join(" | ");
    throw new Error(`hyperframes remove-background failed (exit ${r.status}): ${why}`);
  }
  return { ...j, log: r.stderr.trim() };
}

/**
 * @param {object} o
 * @param {string} o.input            presenter footage (video or image) with its background
 * @param {string} o.outDir           where the results go (reused when the same input and settings are asked again)
 * @param {[number, number]} [o.range] seconds of the source to use, [from, to); default the whole clip
 * @param {string} [o.device]         auto | cpu | coreml | cuda
 * @param {string} [o.quality]        remove-background's WebM preset: fast | balanced | best
 * @param {boolean} [o.force]         ignore a cached result
 * @param {object} [o.env]            extra environment for HyperFrames (HTTPS_PROXY for the first-use downloads, …)
 * @returns {Promise<{ kind, video, footage, fps, frames, from, to, width, height, anchor, analysis, provider, seconds, cached, report }>}
 */
export async function matte({ input, outDir, range, device = "auto", quality = "balanced", force = false, reanalyse = false, env = {}, log = () => {} }) {
  input = resolve(input);
  outDir = resolve(outDir);
  if (!existsSync(input)) throw new Error(`${input} not found`);
  mkdirSync(outDir, { recursive: true });
  const isImage = IMAGE.has(extname(input).toLowerCase());
  const meta = isImage ? null : probeVideo(input);
  if (meta?.hasAlpha) throw new Error(`${basename(input)} is already transparent: pass it as the cut-out presenter (--matte) instead`);
  const from = Math.max(0, range?.[0] ?? 0);
  const to = isImage ? 0 : Math.min(meta.duration, range?.[1] ?? meta.duration);
  if (!isImage && !(to > from)) throw new Error(`${basename(input)}: nothing to cut out between ${from} s and ${to} s (the clip is ${meta.duration.toFixed(2)} s)`);
  const key = createHash("sha256").update(JSON.stringify({ v: VERSION, input: await sha256File(input), from, to, device, quality })).digest("hex").slice(0, 16);
  const reportFile = join(outDir, "matte.json");
  if (!force && existsSync(reportFile)) {
    try {
      const old = JSON.parse(readFileSync(reportFile, "utf8"));
      const files = old.kind === "image" ? [old.video] : [old.video, old.footage];
      if (old.key === key && files.every((f) => f && existsSync(join(outDir, f)))) {
        log(`reusing the cut-out in ${outDir}`);
        if (reanalyse && old.kind === "video") {
          old.analysis = await analyseAlpha(join(outDir, old.video));
          old.anchor = old.analysis.anchor;
          writeFileSync(reportFile, `${JSON.stringify(old, null, 2)}\n`);
        }
        return { ...old, video: join(outDir, old.video), footage: join(outDir, old.footage), cached: true, report: reportFile };
      }
    } catch {}
  }
  const t0 = Date.now();
  if (isImage) {
    const out = join(outDir, "presenter.png");
    const rb = removeBackground(input, out, { device, quality, env });
    const report = { key, kind: "image", input, video: "presenter.png", footage: basename(input), provider: rb.provider, seconds: r4((Date.now() - t0) / 1000) };
    const backdrop = join(outDir, basename(input));
    if (resolve(backdrop) !== input) writeFileSync(backdrop, readFileSync(input));
    writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
    return { ...report, video: out, footage: backdrop, cached: false, report: reportFile };
  }
  // 1. the backdrop: the range at 30 fps, BT.709
  const footage = join(outDir, "footage.webm");
  const footTmp = join(outDir, `.footage-${process.pid}.webm`);
  log(`normalising ${basename(input)} (${from}–${r4(to)} s → ${MATTE_FPS} fps)`);
  const norm = normalise(input, meta, { from, to, out: footTmp });
  renameSync(footTmp, footage);
  const fm = probeVideo(footage);
  // 2. the cut-out of exactly those frames
  const video = join(outDir, "presenter.webm");
  log(`removing the background (${norm.frames} frames; the first use installs onnxruntime-node and downloads the ~168 MB model)`);
  const tr = Date.now();
  const rb = removeBackground(footage, video, { device, quality, env });
  const removeSeconds = (Date.now() - tr) / 1000;
  const vm = probeVideo(video);
  if (!vm.hasAlpha) throw new Error(`remove-background wrote ${video} without transparency`);
  if (Math.abs(vm.fps - MATTE_FPS) > 0.01) throw new Error(`remove-background wrote ${vm.fps} fps, expected ${MATTE_FPS}`);
  // 3. what the alpha looks like
  const ta = Date.now();
  const analysis = await analyseAlpha(video, vm);
  if (analysis.frames !== norm.frames) throw new Error(`the cut-out has ${analysis.frames} frames, the footage ${norm.frames}`);
  const report = {
    key,
    kind: "video",
    input,
    source: { width: meta.width, height: meta.height, fps: r4(meta.fps), duration: r4(meta.duration), codec: meta.codec, colorSpace: meta.colorSpace ?? null, readAs: sourceMatrix(meta) },
    from,
    to: r4(to),
    firstSourceFrame: norm.firstSourceFrame,
    fps: MATTE_FPS,
    frames: norm.frames,
    width: vm.width,
    height: vm.height,
    video: "presenter.webm",
    footage: "footage.webm",
    bytes: { presenter: statSync(video).size, footage: statSync(footage).size },
    provider: rb.provider,
    removeBackground: { seconds: r4(removeSeconds), msPerFrame: rb.avgMsPerFrame, quality, device },
    anchor: analysis.anchor,
    analysis,
    seconds: { total: r4((Date.now() - t0) / 1000), analysis: r4((Date.now() - ta) / 1000) },
    footageInfo: { codec: fm.codec, fps: fm.fps, duration: r4(fm.duration) },
  };
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  return { ...report, video, footage, cached: false, report: reportFile };
}

/**
 * doctor.mjs item: is background removal ready to run offline? Not required (only footage with a background needs it).
 * Nothing is installed or downloaded here.
 */
export async function doctorItem() {
  const name = "background removal (only for footage with a background)";
  const missing = [];
  const beside = (() => {
    const pkg = localFile(join("node_modules", ORT.name, "package.json"));
    try {
      return pkg && JSON.parse(readFileSync(pkg, "utf8")).version === ORT.version ? dirname(pkg) : null;
    } catch {
      return null;
    }
  })();
  const ortReady = !!beside || existsSync(join(ORT.dir, "node_modules", ORT.name, "package.json"));
  if (!ortReady) missing.push(`${ORT.name} ${ORT.version} (npm install into ${ORT.dir}, network)`);
  const sharp = localFile(join("node_modules", "sharp", "package.json"));
  let info = null;
  const r = hf(["remove-background", "--info", "--json"], { browser: false });
  try {
    info = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  } catch {}
  const modelFile = info?.modelPath ?? MODEL.file;
  const modelReady = info ? !!info.modelCached : existsSync(MODEL.file);
  if (!modelReady) missing.push(`the ${MODEL.name} model (~168 MB download into ${dirname(modelFile)})`);
  if (!sharp) missing.push("sharp (comes with npm ci; reinstall the skill's node_modules)");
  const providers = info?.availableProviders?.join(", ") ?? "unknown";
  const detail = missing.length
    ? `not ready: the first cut-out will fetch ${missing.join(" and ")}; it needs the network once and about ${info?.peakMemoryMb ?? 1500} MB of memory. Footage that is already cut out (--matte) needs none of this. Providers: ${providers}.`
    : `ready: ${ORT.name} ${ORT.version}${beside ? " (from node_modules)" : ""}, ${MODEL.name} cached (${(statSync(modelFile).size / 1e6).toFixed(0)} MB), providers ${providers} (auto: ${info?.autoProvider ?? "?"}), about ${info?.peakMemoryMb ?? 1500} MB of memory per run`;
  return { name, ok: missing.length === 0, required: false, detail };
}

// ---------------------------------------------------------------- development CLI
/**
 * Hair-edge sheet at 4× (nearest neighbour), around a point of the hair edge: the cut-out over white and over dark ink,
 * then in place — footage, a white or a dark title band across the middle of the crop, the cut-out on top.
 */
export function edgeSheet({ video, footage, anchor, width, height, frame, out }) {
  const cw = Math.round((width * 0.16) / 2) * 2;
  const ch = Math.round((cw * 0.75) / 2) * 2;
  const ex = (anchor?.edge?.x ?? 0.5) * width;
  const ey = (anchor?.edge?.y ?? 0.3) * height;
  const cx = Math.max(0, Math.min(width - cw, Math.round(ex - cw / 2)));
  const cy = Math.max(0, Math.min(height - ch, Math.round(ey - ch / 2)));
  const crop = `crop=${cw}:${ch}:${cx}:${cy},scale=${cw * 4}:${ch * 4}:flags=neighbor`;
  const band = (c) => `drawbox=x=0:y=${cy + Math.round(ch * 0.3)}:w=${width}:h=${Math.round(ch * 0.4)}:color=${c}:t=fill`;
  const one = `select=eq(n\\,${frame}),setpts=PTS-STARTPTS`;
  const graph = [
    `[0:v]${one},format=rgba,split=4[a][b][c][d]`,
    `[1:v]${one},format=rgba,split=2[f1][f2]`,
    `[f1]${band("0xF2F4F3")}[t1]`,
    `[f2]${band("0x1B1D1F")}[t2]`,
    `color=c=0xF2F4F3:s=${width}x${height}:r=30[w]`,
    `color=c=0x1B1D1F:s=${width}x${height}:r=30[k]`,
    `[w][a]overlay=format=auto:shortest=1,${crop}[o1]`,
    `[k][b]overlay=format=auto:shortest=1,${crop}[o2]`,
    `[t1][c]overlay=format=auto:shortest=1,${crop}[o3]`,
    `[t2][d]overlay=format=auto:shortest=1,${crop}[o4]`,
    "[o1][o2][o3][o4]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0",
  ].join(";");
  const vm = probeVideo(video);
  run("ffmpeg", ["-hide_banner", "-v", "error", "-y", ...alphaDecoderArgs(vm), "-i", video, "-i", footage, "-filter_complex", graph, "-frames:v", "1", "-q:v", "3", out]);
  return { out, crop: { x: cx, y: cy, w: cw, h: ch }, frame };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const opt = (k, d) => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 ? argv[i + 1] : d;
  };
  if (argv.includes("--info")) {
    console.log(JSON.stringify(await doctorItem(), null, 2));
    process.exit(0);
  }
  const pos = argv.filter((a, i) => !a.startsWith("--") && !argv[i - 1]?.match(/^--(from|to|device|quality|split|sheet)$/));
  if (pos.length < 2) {
    console.error("usage: matte.mjs <input> <outDir> [--from <s>] [--to <s>] [--device auto|cpu|coreml] [--quality fast|balanced|best] [--split <fps>] [--sheet <file.jpg>] [--force] | --info");
    process.exit(2);
  }
  try {
    const from = opt("from") != null ? Number(opt("from")) : undefined;
    const to = opt("to") != null ? Number(opt("to")) : undefined;
    const r = await matte({ input: pos[0], outDir: pos[1], range: from != null || to != null ? [from ?? 0, to ?? Number.POSITIVE_INFINITY] : undefined, device: opt("device", "auto"), quality: opt("quality", "balanced"), force: argv.includes("--force"), reanalyse: argv.includes("--reanalyse"), log: (m) => console.error(`▶ ${m}`) });
    const out = { video: r.video, footage: r.footage, cached: r.cached, frames: r.frames, provider: r.provider, anchor: r.anchor, edge: r.analysis?.edge, removeBackground: r.removeBackground, seconds: r.seconds };
    if (opt("split")) {
      const { splitFrames } = await import(pathToFileURL(join(BUYER_DIR, "..", "presenter", "split.mjs")).href);
      const s = splitFrames({ file: r.video, outDir: join(pos[1], `frames-${opt("split")}`), fps: Number(opt("split")) });
      out.split = { dir: s.dir, count: s.count, fps: s.fps };
    }
    if (opt("sheet") && r.kind === "video") out.sheet = edgeSheet({ video: r.video, footage: r.footage, anchor: r.anchor, width: r.width, height: r.height, frame: Math.floor(r.frames / 2), out: resolve(opt("sheet")) });
    console.log(JSON.stringify(out, null, 2));
  } catch (err) {
    console.error(`✗ matte: ${err.message}`);
    process.exit(1);
  }
}
