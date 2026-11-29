#!/usr/bin/env node
// run.mjs <projectDir> [options] — renders the clip on this machine (ships with every skill; started as scripts/run.mjs).
//
// <projectDir>/clip.json describes the clip:
//   { "aspect": "16:9", "palette": "<name>", "copy": { "<field>": "<text>", … },
//     "presenter": { "video": "presenter.webm", "footage": "footage.webm", "plate": "plate.png",       paths relative to
//                    "in": 0, "start": 0, "anchor": { "x": 0.5, "y": 0.33 }, "scale": 1 } }      <projectDir>
//   video = the presenter cut out (transparent); footage = the footage it was cut out of, frame-locked to it (the
//   bottom layer: text behind the subject); in = seconds into the footage; start = when it appears in the clip;
//   anchor = where the face is in the footage (fractions; the cut-out estimates it); scale = zoom over cover (1–1.5).
// Steps: read clip.json → compose the HyperFrames project in <projectDir>/build → check the browser gives a whole page →
// hyperframes render (30 fps, H.264 yuv420p) → QA → <projectDir>/clip-<aspect>.mp4 (see --out).
// QA (results in <projectDir>/qa/report.json, hold stills in <projectDir>/qa/holds.jpg, and for effects that declare
// meta.detail the same stills cut to their small-type part at the film's own size, qa/detail.jpg): the skill's validator with the
// clip's aspect, frame count and size, black bands along an edge (a browser that cropped the page), blank frames; and,
// before rendering, how much of the title the presenter hides at the held moments (gated when the effect declares
// meta.occlusion).
//
// Options:
//   --aspect 16:9|9:16|4:3|3:4   overrides clip.json
//   --palette <name>             overrides clip.json
//   --matte <file>               the presenter already cut out (transparent WebM / MOV); overrides clip.json
//   --media <file>               presenter footage: transparent footage is used as is; footage with a background is
//                                cut out first (engine/matte.mjs: from presenter.in, as long as the clip shows it;
//                                writes <projectDir>/matte/{presenter,footage}.webm, reused next time)
//   --plate <image>              the background plate; overrides clip.json
//   --out <file.mp4>             where the film goes
//   --production                 warnings fail the run (use for anything you deliver); advice (see scene.advise) does not
//   --draft                      quicker, lower-quality render for a first look
//   --skip-render                compose and check only
//   --skill <dir>                the skill folder, when this file is not inside one (development)
// Exit code 0 when the film was written and QA passed; 1 otherwise. Network: none (no telemetry, no downloads), except
// the first background removal on a machine (HyperFrames installs onnxruntime-node and fetches its ~168 MB model).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compose, presenterWindow } from "./compose.mjs";
import { hf, PACKAGE_ROOT, renderViewport, resolveBrowser, viewportAdvice } from "./hf.mjs";
import { probeVideo } from "./media.mjs";
import { measureOcclusion, occlusionProblems } from "./occlusion.mjs";

const USAGE = "usage: run.mjs <projectDir> [--aspect 16:9] [--palette <name>] [--matte <file>] [--media <file>] [--plate <image>] [--out <file.mp4>] [--production] [--draft] [--skip-render]";
const FLAGS = new Set(["production", "draft", "skip-render", "json"]);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) out._.push(a);
    else if (FLAGS.has(a.slice(2))) out[a.slice(2)] = true;
    else if (a.includes("=")) out[a.slice(2, a.indexOf("="))] = a.slice(a.indexOf("=") + 1);
    else out[a.slice(2)] = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const t0 = Date.now();
const secs = (since) => Number(((Date.now() - since) / 1000).toFixed(1));
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
if (!args._[0]) {
  console.error(USAGE);
  process.exit(2);
}

const skillDir = resolve(args.skill ?? PACKAGE_ROOT);
if (!existsSync(join(skillDir, "effect", "index.mjs"))) fail(`${skillDir} is not a skill folder: pass --skill <dir>`);
const project = resolve(args._[0]);
const clipFile = join(project, "clip.json");
if (!existsSync(clipFile))
  fail(`${clipFile} not found. Create it, for example:\n  {"aspect": "16:9", "palette": "<name>", "copy": {"title": "…", "support": "…"}, "presenter": {"video": "presenter.webm", "plate": "plate.png"}}\n  (see SKILL.md; the examples/ folder has a complete one)`);
let clip;
try {
  clip = JSON.parse(readFileSync(clipFile, "utf8"));
} catch (err) {
  fail(`${clipFile} is not valid JSON: ${err.message}`);
}

// ---- presenter footage
let video = args.matte ? resolve(args.matte) : null;
let footage = null;
let timing = null;
let matteReport = null;
let plate = args.plate ? resolve(args.plate) : null;
if (args.media) {
  const media = resolve(args.media);
  if (!existsSync(media)) fail(`--media ${media} not found`);
  const mm = probeVideo(media);
  if (mm.hasAlpha) video = media;
  else {
    const matteModule = join(skillDir, "engine", "matte.mjs");
    const local = existsSync(matteModule) ? matteModule : join(dirname(fileURLToPath(import.meta.url)), "..", "matte.mjs");
    if (!existsSync(local)) fail(`${media} has a background and this skill has no background removal (engine/matte.mjs): cut the presenter out first and pass it with --matte`);
    const { matte } = await import(pathToFileURL(local).href);
    // cut out only the stretch the clip can show: from presenter.in for as long as a presenter layer is on screen
    let range;
    try {
      const w = await presenterWindow({ skillDir, clip, aspect: args.aspect, srcW: mm.width, srcH: mm.height });
      range = [w.in, Math.min(mm.duration, w.in + w.seconds + 2 / 30)];
      if (!(range[1] > range[0])) fail(`presenter.in ${w.in} s is past the end of the ${mm.duration.toFixed(2)} s footage`);
    } catch (err) {
      fail(`clip.json: ${err.message}`);
    }
    console.log(`▶ cutting the presenter out of ${media}, ${range[0]}–${range[1].toFixed(2)} s (the first cut-out on this machine installs onnxruntime-node and downloads the ~168 MB model)`);
    const tm = Date.now();
    let r;
    try {
      r = await matte({ input: media, outDir: join(project, "matte"), range, log: (m) => console.log(`  ${m}`) });
    } catch (err) {
      fail(`background removal: ${err.message}`);
    }
    video = r.video;
    footage = r.footage;
    // the cut-out starts at the in-point; the face anchor comes from clip.json, else from the cut-out
    timing = { in: 0, ...(clip.presenter?.anchor ? {} : r.anchor ? { anchor: { x: r.anchor.x, y: r.anchor.y } } : {}) };
    matteReport = { dir: join(project, "matte"), range, cached: r.cached, frames: r.frames, provider: r.provider, anchor: r.anchor, edge: r.analysis?.edge ?? null, seconds: secs(tm) };
    console.log(`  ✓ ${r.video} + ${r.footage}${r.cached ? " (reused)" : ""} (${secs(tm)} s)`);
  }
}
if (video && !existsSync(video)) fail(`presenter video not found: ${video}`);

// ---- compose
const buildDir = join(project, "build");
let c;
try {
  c = await compose({ skillDir, clip, baseDir: project, outDir: buildDir, aspect: args.aspect, palette: args.palette, video, footage, plate, timing });
} catch (err) {
  fail(`compose: ${err.message}`);
}
const tag = c.aspect.replace(":", "x");
console.log(`✓ composed ${c.effect} ${c.aspect} (${c.palette}), ${c.duration} s, ${c.canvas.w}×${c.canvas.h} → ${buildDir}`);
for (const w of c.warnings) console.log(`  ! ${w}`);
// advice (the effect's s.advise) is listed with the warnings but never stops a delivery
const hardWarnings = c.warnings.filter((w) => !(c.advice ?? []).includes(w));
if (args.production && hardWarnings.length) fail(`--production: ${hardWarnings.length} warning(s) above; fix the clip.json or footage`);

const qaDir = join(project, "qa");
mkdirSync(qaDir, { recursive: true });
const report = { effect: c.effect, aspect: c.aspect, palette: c.palette, canvas: c.canvas, duration: c.duration, build: buildDir, warnings: c.warnings, advice: c.advice ?? [], ...(matteReport ? { matte: matteReport } : {}), timings: { compose: secs(t0) } };
const writeReport = () => writeFileSync(join(qaDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
if (args["skip-render"]) {
  writeReport();
  console.log("✓ --skip-render: composed and checked, not rendered");
  process.exit(0);
}

// ---- the browser must give HyperFrames the whole page, or every frame ends in a black band
const tv = Date.now();
try {
  const vp = await renderViewport(c.canvas.w, c.canvas.h);
  report.browser = { path: vp.browser, source: vp.source, page: vp.size };
  if (!vp.ok) {
    writeReport();
    fail(`render: ${viewportAdvice(vp)}`);
  }
} catch (err) {
  writeReport();
  fail(`render: no usable browser: ${err.message}`);
}
report.timings.browserCheck = secs(tv);

// ---- layout at the held moments: text running out of its box or off the canvas (HyperFrames check: lint, runtime and
// layout; the contrast pass is skipped, colours are the effect's design). Effects size their copy from the font
// (ctx.text); this catches whatever still does not fit, before minutes of rendering.
{
  const tl = Date.now();
  const r = hf(["check", buildDir, "--json", "--at", c.sections.map((s) => s.hold.t).join(","), "--no-contrast"], { cwd: project });
  let j = null;
  try {
    j = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  } catch {}
  if (!j) {
    report.check = { ok: null, status: r.status };
    console.log(`  ! hyperframes check gave no report (exit ${r.status}); continuing without the layout check`);
    if (args.production) {
      writeReport();
      fail("--production: the layout check did not run");
    }
  } else {
    const errors = ["lint", "runtime", "layout"].flatMap((k) =>
      (j[k]?.findings ?? []).filter((f) => f.severity === "error").map((f) => ({ check: k, code: f.code, time: f.time ?? null, text: f.text ?? null, message: f.message, fix: f.fixHint ?? null })),
    );
    report.check = { ok: errors.length === 0, errors, seconds: secs(tl) };
    if (errors.length) {
      writeReport();
      fail(`the clip does not lay out cleanly:\n${errors.map((e) => `  - ${e.code}${e.time != null ? ` at ${e.time} s` : ""}${e.text ? ` ("${e.text.slice(0, 60)}")` : ""}: ${e.fix ?? e.message}`).join("\n")}\n  Shorten the copy in clip.json (or pick another aspect), then run again.`);
    }
  }
  report.timings.layoutCheck = secs(tl);
}

// ---- how much of the title the presenter hides at the held moments (before minutes of rendering). Effects that put
// the title behind the presenter declare meta.occlusion; their range turns into warnings (--production: failure).
if (Object.values(c.presenters ?? {}).some((p) => p.role === "presenter" && p.video)) {
  const to = Date.now();
  try {
    const occ = await measureOcclusion({ buildDir, meta: c.meta });
    const problems = c.meta?.occlusion ? occlusionProblems(occ, { mode: "buyer" }) : [];
    report.occlusion = { share: occ.share, gated: !!c.meta?.occlusion, range: occ.ranges.buyer, holds: occ.holds.map((h) => ({ section: h.section, t: h.t, share: h.share, words: h.words, mostHidden: h.mostHidden })), problems, seconds: secs(to) };
    for (const h of occ.holds) console.log(`  · ${h.section} ${h.t} s: the presenter hides ${(100 * h.share).toFixed(1)} % of the title (${h.words.map((w) => `${w.text} ${(100 * w.visible).toFixed(0)} % visible`).join(", ")})`);
    for (const p of problems) console.log(`  ! ${p}`);
    if (args.production && problems.length) {
      writeReport();
      fail(`--production: the title's occlusion is out of range (see above)`);
    }
  } catch (err) {
    report.occlusion = { error: err.message };
    console.log(`  ! could not measure how much of the title the presenter hides: ${err.message}`);
    if (args.production && c.meta?.occlusion) {
      writeReport();
      fail("--production: the occlusion check did not run");
    }
  }
}

// ---- render
const final = resolve(args.out ?? join(project, `clip-${tag}.mp4`));
const partial = join(project, "build", `.render-${process.pid}.partial.mp4`);
const quality = args.draft ? ["--quality", "draft"] : ["--quality", "looks"];
// Software rendering and screenshot capture, pinned: two renders are frame-identical either way on the M-series host,
// but GPU rasterising differs from one graphics stack to the next, and the software picture is the one that matches the
// marketplace preview more closely (sample, masked SSIM 0.9946–0.9999 vs 0.9931–0.9996 with the GPU; reports/b04).
// RV_RENDER_FLAGS replaces these for development measurements.
const PINNED = ["--no-browser-gpu", "--experimental-fast-capture=false"];
const extra = process.env.RV_RENDER_FLAGS != null ? process.env.RV_RENDER_FLAGS.split(/\s+/).filter(Boolean) : PINNED;
const flags = ["render", buildDir, "--fps", "30", ...quality, "--strict", "--no-best-effort", "--quiet", ...extra, "-o", partial];
report.renderFlags = flags.slice(2, -2);
console.log(`▶ rendering with HyperFrames (${resolveBrowser().source} browser)…`);
const tr = Date.now();
const r = hf(flags, { cwd: project });
writeFileSync(join(qaDir, "hyperframes-render.log"), `$ hyperframes ${flags.join(" ")}\n\n${r.stdout}\n${r.stderr}`);
if (r.status !== 0 || !existsSync(partial) || statSync(partial).size === 0) {
  rmSync(partial, { force: true });
  writeReport();
  fail(`hyperframes render failed (exit ${r.status}); the last lines:\n${`${r.stdout}\n${r.stderr}`.trim().split("\n").slice(-15).join("\n")}\n  full log: ${join(qaDir, "hyperframes-render.log")}`);
}
mkdirSync(dirname(final), { recursive: true });
try {
  renameSync(partial, final);
} catch {
  copyFileSync(partial, `${final}.partial`);
  renameSync(`${final}.partial`, final);
  rmSync(partial, { force: true });
}
report.timings.render = secs(tr);
report.film = final;
console.log(`✓ rendered in ${report.timings.render} s → ${final}`);

// ---- QA
const tq = Date.now();
const problems = [];
const meta = probeVideo(final);
report.video = { width: meta.width, height: meta.height, fps: meta.fps, duration: meta.duration, codec: meta.codec, pixFmt: meta.pixFmt };
if (meta.width !== c.canvas.w || meta.height !== c.canvas.h) problems.push(`the film is ${meta.width}×${meta.height}, the composition ${c.canvas.w}×${c.canvas.h}`);
if (Math.abs(meta.duration - c.duration) > 0.05) problems.push(`the film lasts ${meta.duration.toFixed(2)} s, the clip ${c.duration} s`);
const validator = [join(skillDir, "scripts", "validate-video.mjs"), join(PACKAGE_ROOT, "engine", "validate-video.mjs")].find(existsSync);
if (validator) {
  const v = spawnSync("node", [validator, final, "--aspect", c.aspect, "--min-seconds", "5", "--max-seconds", "90"], { encoding: "utf8" });
  report.validator = { exit: v.status, output: `${v.stdout}${v.stderr}`.trim() };
  if (v.status !== 0) problems.push(`validator: ${report.validator.output}`);
}
// black bands: a browser that gave HyperFrames a smaller page than the frame leaves a strip of pure black along an
// edge while the picture just inside carries content (160×90 grey proxy; same rule as the launch-film kit's QA)
{
  const PW = 160;
  const PH = Math.max(2, Math.round((PW * c.canvas.h) / c.canvas.w / 2) * 2);
  const gray = execFileSync("ffmpeg", ["-v", "error", "-i", final, "-vf", `scale=${PW}:${PH},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  const P = PW * PH;
  const n = Math.floor(gray.length / P);
  const row = (f, y) => {
    let a = 0;
    for (let x = 0; x < PW; x++) a += gray[f * P + y * PW + x];
    return a / PW;
  };
  const col = (f, x) => {
    let a = 0;
    for (let y = 0; y < PH; y++) a += gray[f * P + y * PW + x];
    return a / PH;
  };
  const iy = Math.round(PH * 0.11);
  const ix = Math.round(PW * 0.1);
  const edges = { bottom: [(f) => row(f, PH - 1), (f) => row(f, PH - 1 - iy)], top: [(f) => row(f, 0), (f) => row(f, iy)], left: [(f) => col(f, 0), (f) => col(f, ix)], right: [(f) => col(f, PW - 1), (f) => col(f, PW - 1 - ix)] };
  report.frames = n;
  for (const [edge, [outer, inner]] of Object.entries(edges)) {
    let k = 0;
    for (let f = 0; f < n; f++) if (outer(f) <= 1 && inner(f) >= 12) k++;
    report[`edge_band_${edge}`] = k;
    if (k >= Math.max(10, n * 0.02)) problems.push(`a pure-black band runs along the ${edge} edge in ${k} frames: the browser cropped the page (run scripts/doctor.mjs, then render again)`);
  }
  if (n !== Math.round(c.duration * 30)) problems.push(`${n} frames, expected ${Math.round(c.duration * 30)}`);
}
// the held moments, one per section (the frame a reviewer's still lands on), for a person to look at
{
  const frames = c.sections.map((s) => s.hold.f1);
  const select = frames.map((f) => `eq(n\\,${f})`).join("+");
  const tileW = c.canvas.w >= c.canvas.h ? 640 : 360;
  const cols = Math.min(4, frames.length);
  const rows = Math.ceil(frames.length / cols);
  const out = join(qaDir, "holds.jpg");
  const v = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", final, "-vf", `select='${select}',scale=${tileW}:-2,tile=${cols}x${rows}:padding=8:color=white`, "-frames:v", "1", "-q:v", "3", out], { encoding: "utf8" });
  if (v.status === 0) report.holds = { sheet: out, frames, sections: c.sections.map((s) => ({ id: s.id, label: s.label, t: s.hold.t })) };
  else problems.push(`could not cut the hold stills: ${v.stderr.slice(-300)}`);
}
// The same held moments cut to the part of the picture that carries small type, at the film's own pixel size: holds.jpg is a
// 640-px-wide overview and a phone's 14-px text cannot be read in it. The effect names the box in meta.detail
// ({ "<aspect>": [x, y, w, h] }, canvas pixels); three frames across.
{
  const box = c.meta?.detail?.[c.aspect];
  if (Array.isArray(box) && box.length === 4) {
    const x = Math.max(0, Math.round(box[0]));
    const y = Math.max(0, Math.round(box[1]));
    const w = Math.min(Math.round(box[2]), c.canvas.w - x);
    const h = Math.min(Math.round(box[3]), c.canvas.h - y);
    const frames = c.sections.map((s) => s.hold.f1);
    const select = frames.map((f) => `eq(n\\,${f})`).join("+");
    const cols = Math.min(3, frames.length);
    const rows = Math.ceil(frames.length / cols);
    const out = join(qaDir, "detail.jpg");
    const v = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", final, "-vf", `select='${select}',crop=${w}:${h}:${x}:${y},tile=${cols}x${rows}:padding=8:color=white`, "-frames:v", "1", "-q:v", "2", out], { encoding: "utf8" });
    if (v.status === 0) report.detail = { sheet: out, box: [x, y, w, h], frames, cols };
    else problems.push(`could not cut the detail stills: ${v.stderr.slice(-300)}`);
  }
}
report.timings.qa = secs(tq);
report.timings.total = secs(t0);
report.ok = problems.length === 0;
report.problems = problems;
writeReport();
for (const p of problems) console.log(`  ✗ ${p}`);
// A warning (or the effect's advice) printed in the middle of a long run is easy to miss, and a closing "QA passed" reads as a
// clean pass: with warnings the closing line says how many there are and the warnings are listed once more as the last lines.
const nWarn = c.warnings.length;
const warned = nWarn ? ` with ${nWarn} warning${nWarn === 1 ? "" : "s"}, listed above and again below` : "";
console.log(`${report.ok ? "✓" : "✗"} QA ${report.ok ? "passed" : "failed"}${warned}: ${meta.width}×${meta.height}, ${meta.fps} fps, ${meta.duration.toFixed(2)} s; hold stills ${join(qaDir, "holds.jpg")}${report.detail ? `, at full size ${report.detail.sheet}` : ""}`);
console.log(`✓ film: ${final}`);
if (nWarn) {
  console.log(`! ${nWarn} warning${nWarn === 1 ? "" : "s"} to read before you deliver the film:`);
  for (const w of c.warnings) console.log(`  ! ${w}`);
}
process.exit(report.ok ? 0 : 1);
