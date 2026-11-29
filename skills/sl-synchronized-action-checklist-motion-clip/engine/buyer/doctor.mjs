#!/usr/bin/env node
// doctor.mjs [--skill <dir>] [--size 1920x1080] — checks this machine can render (ships with every skill; started as
// scripts/doctor.mjs). Prints JSON { ok, items: [{ name, ok, required, detail }] }: `ok` is false when a required item
// fails, and each failing item says what to do. Exit code 0 when ok, 1 when it is not (so `node scripts/doctor.mjs && …`
// works). Nothing is downloaded and nothing is sent anywhere.
//
// Required: Node ≥ 22; ffmpeg and ffprobe (with the libvpx VP9 decoder, which keeps a cut-out presenter transparent);
// HyperFrames 0.8.164 from `npm ci`; a Chrome or Chromium; a whole render page (a full desktop Chrome may give
// HyperFrames a smaller page than the frame — see hf.mjs renderViewport); the effect and its bundled fonts.
// Background removal (only for footage that still has its background) reports through engine/matte.mjs when the skill
// ships it.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadEffect } from "./compose.mjs";
import { BUYER_DIR, HF_VERSION, hfVersion, localFile, PACKAGE_ROOT, renderViewport, resolveBrowser, viewportAdvice } from "./hf.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : d;
};
const skillDir = resolve(opt("skill", PACKAGE_ROOT));
const [W, H] = opt("size", "1920x1080").split("x").map(Number);
const items = [];
const check = async (name, fn, { required = true } = {}) => {
  try {
    items.push({ name, ok: true, required, detail: await fn() });
  } catch (e) {
    items.push({ name, ok: false, required, detail: String(e.message ?? e).split("\n")[0] });
  }
};
const run = (cmd, a) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

await check("node >= 22", () => {
  const v = process.versions.node;
  if (Number(v.split(".")[0]) < 22) throw new Error(`node ${v}: install Node 22 or newer`);
  return v;
});
await check("ffmpeg", () => {
  try {
    return run("ffmpeg", ["-hide_banner", "-version"]).split("\n")[0];
  } catch {
    throw new Error("not found: install FFmpeg (macOS: brew install ffmpeg; Debian/Ubuntu: apt install ffmpeg) and make sure it is on PATH");
  }
});
await check("ffprobe", () => {
  try {
    return run("ffprobe", ["-hide_banner", "-version"]).split("\n")[0];
  } catch {
    throw new Error("not found: it comes with FFmpeg");
  }
});
await check("ffmpeg VP9 decoder with transparency (libvpx-vp9)", () => {
  if (!/\blibvpx-vp9\b/.test(run("ffmpeg", ["-hide_banner", "-decoders"]))) throw new Error("this FFmpeg has no libvpx-vp9 decoder: a cut-out presenter would lose its transparency; install an FFmpeg built with libvpx");
  return "ok";
});
await check("node_modules (npm ci)", () => {
  const missing = ["hyperframes", "puppeteer-core"].filter((m) => !localFile(join("node_modules", m, "package.json")));
  if (missing.length) throw new Error(`missing ${missing.join(", ")}: run "npm ci" in the skill folder`);
  return "ok";
});
await check(`hyperframes ${HF_VERSION}`, () => {
  if (!localFile(join("node_modules", ".bin", "hyperframes"))) throw new Error('not installed: run "npm ci" in the skill folder');
  const v = hfVersion();
  if (v !== HF_VERSION) throw new Error(`found ${v}, pinned ${HF_VERSION}: run "npm ci" in the skill folder`);
  return v;
});
await check("chrome / chromium", () => {
  const b = resolveBrowser();
  return `${b.source}: ${b.path}`;
});
{
  const name = `render page ${W}×${H}`;
  try {
    const vp = await renderViewport(W, H);
    items.push({ name, ok: vp.ok, required: true, detail: vp.ok ? `${vp.size.join("×")} (${vp.source})` : viewportAdvice(vp) });
  } catch (e) {
    items.push({ name, ok: false, required: true, detail: String(e.message ?? e).split("\n")[0] });
  }
}
let effect = null;
await check("effect", async () => {
  effect = (await loadEffect(skillDir)).meta;
  return { id: effect.id, duration: effect.duration, aspects: effect.aspects, palettes: Object.keys(effect.palettes ?? {}) };
});
await check("fonts", async () => {
  if (!effect) throw new Error("the effect did not load");
  const { createScene, esc } = await import("../core/scene.mjs");
  // the fonts an effect bundles are the ones it declares while building; build once with stand-in media to list them
  const fonts = [];
  const s = createScene({ aspect: effect.aspects?.[0] ?? "16:9", duration: effect.duration });
  const spy = new Proxy(s, { get: (t, k) => (k === "font" ? (f) => fonts.push(f) : t[k]) });
  const { canvasFor } = await import("../core/formats.mjs");
  const stand = { kind: "video", file: "", srcW: 1280, srcH: 720, fps: 30, duration: effect.duration, start: 0 };
  try {
    (await loadEffect(skillDir)).build(spy, { aspect: effect.aspects?.[0] ?? "16:9", canvas: canvasFor(effect.aspects?.[0] ?? "16:9"), palette: Object.values(effect.palettes ?? {})[0] ?? {}, paletteName: Object.keys(effect.palettes ?? {})[0], copy: {}, media: { presenter: stand, assets: ["plate"] }, esc, skillDir, text: (await import("../core/textfit.mjs")).textTools(skillDir) });
  } catch {
    // building with empty copy may stop the effect early; the fonts declared until then are still checked
  }
  if (!fonts.length) return "none declared";
  const missing = fonts.filter((f) => !existsSync(join(skillDir, f.file)));
  if (missing.length) throw new Error(`missing ${missing.map((f) => f.file).join(", ")}`);
  return [...new Set(fonts.map((f) => f.family))].join(", ");
});
// background removal: only skills that cut presenters out of footage ship engine/matte.mjs
for (const file of [join(skillDir, "engine", "matte.mjs"), join(BUYER_DIR, "..", "matte.mjs")]) {
  if (!existsSync(file)) continue;
  try {
    const m = await import(pathToFileURL(file).href);
    if (typeof m.doctorItem === "function") items.push(await m.doctorItem());
  } catch (e) {
    items.push({ name: "background removal (optional)", ok: false, required: false, detail: String(e.message ?? e).split("\n")[0] });
  }
  break;
}
const ok = items.every((i) => i.ok || !i.required);
console.log(JSON.stringify({ ok, items }, null, 2));
process.exit(ok ? 0 : 1);
