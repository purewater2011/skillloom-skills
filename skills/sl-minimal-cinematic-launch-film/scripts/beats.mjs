#!/usr/bin/env node
// beats.mjs <filmDir> [--music <file>] [--crosscheck] — beat grid for the film's music → beats.json.
// Our own tracker is the only source of truth. `--crosscheck` additionally runs `hyperframes beats`
// when the pinned CLI offers it and reports the median difference (info only; skipped if missing).
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { analyse } from "./lib/beat-track.mjs";
import { decodeMono } from "./lib/audio.mjs";
import { hf } from "./lib/hf.mjs";
import { exists, filmPaths, parseArgs, readJSON, resolveAsset, writeJSON } from "./lib/util.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
let music = args.music;
let hint;
if (!music) {
  const sb = readJSON(P.storyboard);
  if (sb.music.source === "none") { console.log("music.source = none: virtual grid, nothing to analyse"); process.exit(0); }
  const job = (sb.media ?? []).find((m) => m.kind === "music");
  music = resolveAsset(sb.music.path ?? job?.out, P.dir).path;
  hint = sb.music.bpm_hint;
}
if (!exists(music)) { console.error(`✗ music file not found: ${music}`); process.exit(1); }

const r = analyse(decodeMono(music), { bpmHint: hint });
const out = { ...r, source: basename(music), beat_offset_applied: 0 };

if (args.crosscheck) {
  const dir = mkdtempSync(join(tmpdir(), "lf-beats-"));
  try {
    mkdirSync(join(dir, "assets"));
    copyFileSync(music, join(dir, "assets", basename(music)));
    writeFileSync(join(dir, "index.html"), `<!doctype html><html><body><div id="root" data-composition-id="b" data-width="1920" data-height="1080" data-duration="${r.duration}"><audio id="music" src="assets/${basename(music)}" data-start="0" data-track-index="10"></audio></div><script>window.__timelines={b:{duration:()=>${r.duration}}}</script></body></html>`);
    const res = hf(["beats", dir]);
    const files = exists(join(dir, "beats")) ? readdirSync(join(dir, "beats"), { recursive: true }).filter((f) => String(f).endsWith(".json")) : [];
    if (res.status === 0 && files.length) {
      const j = readJSON(join(dir, "beats", String(files[0])));
      const theirs = (j.beats ?? j.beatTimes ?? []).map((b) => (typeof b === "number" ? b : b.time));
      const diffs = r.beats.map((t) => Math.min(...theirs.map((u) => Math.abs(u - t)))).sort((a, b) => a - b);
      out.crosscheck = { tool: "hyperframes beats", median_diff_ms: diffs.length ? diffs[diffs.length >> 1] * 1000 : null, their_count: theirs.length };
    } else out.crosscheck = { tool: "hyperframes beats", skipped: (res.stderr || res.stdout).trim().split("\n").pop() };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

writeJSON(args.out ?? P.beats, out);
console.log(`✓ beats: ${r.bpm.toFixed(2)} BPM, ${r.beats.length} beats, bar phase ${r.downbeat_phase}/${r.meter}, ibi σ ${r.ibi_std_ms.toFixed(1)} ms, phase ratio ${r.phase_ratio.toFixed(2)}`);
for (const w of r.warnings) console.log(`  warn  ${w}`);
if (out.crosscheck) console.log(`  info  crosscheck ${JSON.stringify(out.crosscheck)}`);
