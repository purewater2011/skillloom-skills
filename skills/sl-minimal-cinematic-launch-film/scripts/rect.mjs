#!/usr/bin/env node
// rect.mjs <filmDir> (--id el:12[,copy:5] | --text "<words>" | --selector "<css selector part>") [--screen research:screens/…]
//          [--pad 24] [--frame window|browser|none] [--all] [--no-preview]
// Finds research items (elements el:N, copy copy:N, sections sec:N) by id, visible text or recorded CSS selector and
// prints, for a desktop screenshot that shows them: their rect in screenshot px, the camera key to paste into a
// ui_shot (as `target` and as the equivalent `rect`), the camera scale and the region the frame will show. It also
// writes a framing preview: <filmDir>/qa/frame-<id>.png — left: the screenshot with the target (accent) and the
// framed region (white); right: what the camera shows.
//
// Coordinates: rect_css is document CSS px; screenshot px = (x − offset_css.x) × dpr. A camera rect is shown at
// S = min(1600 / w, 900 / h), centred: the frame covers 1920/S × 1080/S screenshot px around the rect's centre.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { indexResearch } from "./lib/validate.mjs";
import { cssToPx, fitScale, frameCheck, frameIssues, ownBlocks, researchBlocks, researchBoxes, targetRect, visibleRegion, windowBox } from "./lib/framing.mjs";
import { ENGINE, exists, filmPaths, parseArgs, readJSON } from "./lib/util.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
if (!args.id && !args.text && !args.selector) {
  console.error('usage: rect.mjs <filmDir> (--id el:12[,copy:5] | --text "Simple pricing" | --selector "section.pricing") [--screen research:screens/…] [--pad 24] [--all]');
  process.exit(2);
}
if (!exists(P.researchJSON)) { console.error(`✗ ${P.researchJSON} not found (run research.mjs first)`); process.exit(1); }
const R = readJSON(P.researchJSON);
const ix = indexResearch(R);
const pad = args.pad != null ? Number(args.pad) : 24;
if (!(pad >= 0 && pad <= 400)) { console.error(`✗ --pad takes CSS px between 0 and 400 (got ${args.pad})`); process.exit(2); }

// ---------------------------------------------------------------- find
const pool = [...(R.elements ?? []), ...(R.copy ?? []).filter((c) => c.rect_css), ...(R.sections ?? [])];
const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
let found;
if (args.id) {
  found = String(args.id).split(",").map((id) => id.trim()).map((id) => {
    const it = ix.ids.get(id);
    if (!it) { console.error(`✗ ${id} not found in research.json`); process.exit(1); }
    if (!it.rect_css) { console.error(`✗ ${id} has no position on the page (no rect_css): use an el:N, sec:N or a copy:N that research located`); process.exit(1); }
    return it;
  });
}
else if (args.text) found = pool.filter((x) => norm(x.text).includes(norm(args.text)));
else found = pool.filter((x) => norm(x.selector).includes(norm(args.selector)));
if (!found.length) { console.error(`✗ nothing in research.json matches ${args.text ? `text "${args.text}"` : `selector "${args.selector}"`}`); process.exit(1); }
const label = (x) => `${x.id} ${x.role ?? x.kind ?? "section"} ${x.page}${x.text ? ` "${x.text.slice(0, 60)}${x.text.length > 60 ? "…" : ""}"` : ""}`;
if (!args.id && found.length > 1) {
  console.log(`${found.length} matches${args.all ? "" : " (framing the first; --all frames them together, --id picks others)"}:`);
  for (const x of found.slice(0, 12)) console.log(`  ${label(x)} · rect_css [${x.rect_css.map(Math.round)}]`);
  if (found.length > 12) console.log(`  … ${found.length - 12} more`);
}
const targets = args.id || args.all ? found : [found[0]];
const pages = new Set(targets.map((t) => t.page));
if (pages.size > 1) { console.error(`✗ the items are on different pages (${[...pages].join(", ")}); a camera frames one screenshot`); process.exit(1); }
const page = [...pages][0];

// ---------------------------------------------------------------- screenshot
const shots = [...ix.shotSizes.entries()].map(([path, s]) => ({ path, ...s })).filter((s) => s.page === page && s.dpr <= 2);
const union = targets.map((t) => t.rect_css).reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[0] + r[2]), Math.max(a[3], r[1] + r[3])], [Infinity, Infinity, -Infinity, -Infinity]);
const contains = (s) => { const [x, y, w, h] = [s.offset[0], s.offset[1], s.size[0] / s.dpr, s.size[1] / s.dpr]; return union[0] >= x - 0.5 && union[1] >= y - 0.5 && union[2] <= x + w + 0.5 && union[3] <= y + h + 0.5; };
let shot;
if (args.screen) {
  const rel = String(args.screen).replace(/^research:/, "");
  shot = shots.find((s) => s.path === rel) ?? (console.error(`✗ ${args.screen} is not a desktop screenshot of ${page} in research.json`), process.exit(1));
} else {
  // prefer the fold, then the smallest section crop, then a full-page segment that shows everything
  const order = (s) => (/-fold@/.test(s.path) ? 0 : /-sec\d+@/.test(s.path) ? 1 : 2);
  shot = shots.filter(contains).sort((a, b) => order(a) - order(b) || a.size[1] - b.size[1])[0];
  if (!shot) { console.error(`✗ no desktop screenshot of ${page} shows all of [${union.map(Math.round)}] (CSS px); pass --screen`); process.exit(1); }
}

// ---------------------------------------------------------------- report
const ids = targets.map((t) => t.id);
const frame = ["window", "browser", "none"].includes(args.frame) ? args.frame : "window";
const { rect, errors, subject, items } = targetRect(ix, ids, { ...shot, frame }, { pad });
for (const t of targets) console.log(`${label(t)}\n  rect_css [${t.rect_css.map(Math.round)}] → research:${shot.path} (dpr ${shot.dpr}, offset_css ${shot.offset.join(",")}) rect_px [${cssToPx(t.rect_css, shot).map(Math.round)}]`);
if (!rect) { console.error(`✗ ${errors.join("; ")}`); process.exit(1); }
const S = fitScale(rect);
const view = visibleRegion(rect).map(Math.round);
const target = ids.length === 1 ? JSON.stringify(ids[0]) : JSON.stringify(ids);
console.log(`\nui_shot with "source": { "kind": "screenshot", "image": "research:${shot.path}" } — camera key, either form:`);
console.log(`  { "at_beat": 0, "target": ${target}${pad !== 24 ? `, "pad": ${pad}` : ""} }`);
console.log(`  { "at_beat": 0, "rect": [${rect.join(", ")}] }`);
console.log(`scale S = ${S.toFixed(3)} (targets never zoom past 2); the frame shows screenshot px [${view.join(", ")}] (1920/S × 1080/S around the rect's centre, i.e. 1.2× a 16:9 rect)`);
// judged exactly as validate and QA judge it (scripts/lib/framing.mjs): cut text or boxes, grey edges, other sections
const blocks = researchBlocks(ix, shot);
const check = frameCheck(visibleRegion(rect), { size: shot.size, boxes: researchBoxes(ix, shot), win: windowBox(shot.size, frame, shot.dpr), blocks, subject, own: ownBlocks(blocks, items, ids) });
const issues = frameIssues(check, { crop: ids.length === 1 && /^sec:/.test(ids[0]) && !/-sec\d+@/.test(shot.path) ? ix.ids.get(ids[0])?.crop?.path : null });
for (const e of issues.errors) console.log(`! ${e} — frame more items together or another region`);
for (const w of issues.warnings) console.log(`~ ${w}`);
if (!issues.errors.length) console.log(`the frame's edges fall between lines of text and boxes, and the screenshot fills the frame or floats whole in it (frame: ${frame}; the rect was grown / moved where needed)`);

// ---------------------------------------------------------------- preview
if (!args["no-preview"]) {
  mkdirSync(P.qa, { recursive: true });
  const out = join(P.qa, `frame-${ids.join("+").replace(/[^\w+-]/g, "-")}.png`);
  const [W, H] = shot.size;
  const k = Math.min(940 / W, 1040 / H); // overview scale
  const ow = Math.max(2, Math.round(W * k)), oh = Math.max(2, Math.round(H * k));
  const box = (r, kk, dx = 0, dy = 0) => r.map((v, i) => Math.round((v - (i === 0 ? dx : i === 1 ? dy : 0)) * kk));
  const cam = box(rect, k), vis = box(view, k);
  const items = targets.map((t) => box(cssToPx(t.rect_css, shot), k));
  const M = Math.ceil(Math.max(0, -view[0], -view[1], view[0] + view[2] - W, view[1] + view[3] - H)) + 2;
  const cs = 960 / view[2];
  const itemsInView = targets.map((t) => box(cssToPx(t.rect_css, shot), cs, view[0], view[1]));
  const font = join(ENGINE, "fonts/Inter-Latin.woff2");
  const dt = (t) => String(t).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019").replace(/%/g, "\\%");
  const db = (r, color, t) => `drawbox=x=${r[0]}:y=${r[1]}:w=${Math.max(2, r[2])}:h=${Math.max(2, r[3])}:color=${color}:t=${t}`;
  const graph = [
    "[0:v]split[a][b]",
    `[a]scale=${ow}:${oh},${db(vis, "0xf5b700", 4)},${db(cam, "0x4f7cff", 2)},${items.map((r) => db(r, "0xff5f57", 2)).join(",")}[ov]`,
    `[b]pad=iw+${2 * M}:ih+${2 * M}:${M}:${M}:color=0x6b6b76,crop=${view[2]}:${view[3]}:${view[0] + M}:${view[1] + M},scale=960:540,${itemsInView.map((r) => db(r, "0xff5f57", 2)).join(",")}[cam]`,
    "color=c=0x202024:s=1920x1080[bg]",
    `[bg][ov]overlay=${Math.round((940 - ow) / 2) + 10}:${Math.round((1040 - oh) / 2) + 20}[x]`,
    `[x][cam]overlay=950:270,drawtext=fontfile=${font}:text='${dt(`research:${shot.path}   red = ${ids.join(" ")}   blue = camera rect   yellow = what the frame shows`)}':x=20:y=6:fontsize=20:fontcolor=white,drawtext=fontfile=${font}:text='${dt(`camera view   S = ${S.toFixed(2)}   (grey = outside the screenshot)`)}':x=950:y=236:fontsize=24:fontcolor=white`,
  ].join(";");
  try { execFileSync("ffmpeg", ["-y", "-v", "error", "-i", join(P.research, shot.path), "-filter_complex", graph, "-frames:v", "1", out], { stdio: ["ignore", "ignore", "pipe"] }); }
  catch (e) { console.error(`✗ preview failed: ${String(e.stderr ?? e.message).trim().split("\n").pop()}`); process.exit(1); }
  console.log(`preview: ${out}`);
}
