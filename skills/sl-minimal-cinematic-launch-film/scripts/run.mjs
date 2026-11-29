#!/usr/bin/env node
// run.mjs <filmDir> [--res 1080p] [--production] [--skip-render] [--out <film.mp4>] [--every <s>] — the free (no paid media) pipeline in
// one go: validate plan → plan-media → validate build → beats → build → qa layout → render → qa final.
// The finished MP4 lands next to the film folder (see render.mjs) unless --out names another path; qa --stage final
// finds it through renders/summary.json.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT, filmPaths, parseArgs, readJSON } from "./lib/util.mjs";

const args = parseArgs();
const dir = args._[0];
if (!dir) { console.error("usage: run.mjs <filmDir>"); process.exit(1); }
const sb = readJSON(filmPaths(dir).storyboard);
const prod = args.production ? ["--production"] : [];
const every = args.every ? ["--every", String(args.every)] : []; // whole-film contact sheets (one frame every N s)
const steps = [
  ["validate.mjs", [dir, "--stage", "plan", ...prod]],
  ["plan-media.mjs", [dir]],
  ["validate.mjs", [dir, "--stage", "build", ...prod]],
  ...(sb.music.source !== "none" ? [["beats.mjs", [dir]]] : []),
  ["build.mjs", [dir, ...prod]],
  ["qa.mjs", [dir, "--stage", "layout", ...every]],
  ...(args["skip-render"] ? [] : [["render.mjs", [dir, "--res", args.res ?? "1080p", ...(args.out ? ["--out", args.out] : [])]], ["qa.mjs", [dir, "--stage", "final", "--res", args.res ?? "1080p", ...every]]]),
];
for (const [script, a] of steps) {
  console.log(`\n▶ ${script} ${a.join(" ")}`);
  const r = spawnSync("node", [join(ROOT, "scripts", script), ...a], { stdio: "inherit" });
  if (r.status !== 0) { console.error(`✗ ${script} failed (exit ${r.status})`); process.exit(r.status ?? 1); }
}
console.log("\n✓ pipeline complete");
