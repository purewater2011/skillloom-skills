#!/usr/bin/env node
// doctor.mjs [--config <providers.json>] [--online] — environment check. Prints JSON with `ok` and per-item status.
// Key checks only report presence; values are never printed. Media providers that can check themselves (the local
// providers that wrap another tool or account) report `ready` and what is missing; --online lets them run read-only
// online checks (login state, credits) that cost nothing. Providers are optional: they never fail `ok`.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HF_VERSION, hfVersion, renderViewport, resolveBrowser, viewportAdvice } from "./lib/hf.mjs";
import { FONT_SOURCES, canSubset } from "./lib/fonts.mjs";
import { hasPrice, loadConfig, providerReadiness } from "./lib/media-plan.mjs";
import { ROOT, parseArgs } from "./lib/util.mjs";

const args = parseArgs();
const items = [];
const check = (name, fn, { required = true } = {}) => {
  try { const detail = fn(); items.push({ name, ok: true, required, detail }); }
  catch (e) { items.push({ name, ok: false, required, detail: String(e.message ?? e).split("\n")[0] }); }
};
const run = (cmd, a) => execFileSync(cmd, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

check("node >= 22", () => { const v = process.versions.node; if (+v.split(".")[0] < 22) throw new Error(`node ${v}`); return v; });
check("ffmpeg", () => run("ffmpeg", ["-version"]).split("\n")[0]);
check("ffprobe", () => run("ffprobe", ["-version"]).split("\n")[0]);
check(`hyperframes ${HF_VERSION}`, () => { const v = hfVersion(); if (v !== HF_VERSION) throw new Error(`found ${v}, pinned ${HF_VERSION}`); return v; });
check("chrome / chromium", () => { const b = resolveBrowser(); return `${b.source}: ${b.path}`; });
// rendering needs the browser to give HyperFrames a whole 1920×1080 page (a full Chrome may keep room for a window frame)
try {
  const vp = await renderViewport();
  items.push({ name: "render page 1920×1080", ok: vp.ok, required: true, detail: vp.ok ? `${vp.size.join("×")} (${vp.source})` : viewportAdvice(vp) });
} catch (e) { items.push({ name: "render page 1920×1080", ok: false, required: true, detail: String(e.message ?? e).split("\n")[0] }); }
check("node_modules (npm ci)", () => { for (const m of ["hyperframes", "gsap", "playwright-core", "ajv", "ajv-formats", "roughjs", "lucide-static"]) if (!existsSync(join(ROOT, "node_modules", m))) throw new Error(`missing ${m}`); return "ok"; });
check("fonts", () => Object.values(FONT_SOURCES).map((f) => { if (!existsSync(f.file)) throw new Error(`missing ${f.file}`); return f.family; }).join(", "));
check("font subsetting (pyftsubset, optional)", () => { if (!canSubset()) throw new Error("not available: the full bundled fonts are used instead (same look, larger project folder)"); return "ok"; }, { required: false });
if (existsSync(join(ROOT, "tests/make-fixtures.mjs"))) check("test assets (node tests/make-fixtures.mjs)", () => { if (!existsSync(join(ROOT, "engine/builtin/test/broll-placeholder.mp4"))) throw new Error("run node tests/make-fixtures.mjs"); return "ok"; }, { required: false });
const cfg = loadConfig(args.config);
const keys = {};
for (const [name, p] of Object.entries(cfg.providers ?? {})) {
  if (!p.api_key_env) continue;
  keys[name] = { env: p.api_key_env, present: !!process.env[p.api_key_env], priced: hasPrice(p) };
}
items.push({ name: "media providers (optional)", ok: true, required: false, detail: { config: cfg.path.replace(ROOT + "/", ""), providers: keys } });
const local = await providerReadiness(cfg, { online: !!args.online });
if (Object.keys(local).length) {
  for (const [name, r] of Object.entries(local)) r.priced = hasPrice(cfg.providers[name]);
  items.push({ name: `provider readiness (optional${args.online ? ", online" : ""})`, ok: true, required: false, detail: local });
}
const ok = items.every((i) => i.ok || !i.required);
console.log(JSON.stringify({ ok, items }, null, 2));
process.exit(0);
