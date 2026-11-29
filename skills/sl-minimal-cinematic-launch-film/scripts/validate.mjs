#!/usr/bin/env node
// validate.mjs <filmDir> [--stage plan|build] [--production] [--json]
// Exit 0 = no errors, 1 = errors. Warnings never block.
// Besides the storyboard rules (scripts/lib/validate.mjs) both stages measure every line with the bundled fonts in
// Chrome, exactly as the build sets it (scripts/lib/fit.mjs), and the logo files as the scenes size them: text that
// cannot fit the frame even at its smallest size, and a logo that will be hard to see, are reported here already.
import { existsSync } from "node:fs";
import { validateStoryboard } from "./lib/validate.mjs";
import { schemaErrors } from "./lib/schema.mjs";
import { checkTextFit } from "./lib/fit.mjs";
import { filmPaths, parseArgs, readJSON, writeJSON } from "./lib/util.mjs";

const args = parseArgs();
const dir = args._[0] ?? ".";
const p = filmPaths(dir);
const stage = args.stage ?? "plan";
if (!["plan", "build"].includes(stage)) { console.error("--stage must be plan or build"); process.exit(2); }
if (!existsSync(p.storyboard)) { console.error(`✗ ${p.storyboard} not found`); process.exit(2); }
const sb = readJSON(p.storyboard);
const research = existsSync(p.researchJSON) ? readJSON(p.researchJSON) : null;
const beatsInfo = existsSync(p.beats) ? readJSON(p.beats) : null;
// the measurements need a storyboard that matches the schema; without one only the schema errors are reported
const fit = schemaErrors("storyboard", sb).length ? null : await checkTextFit(sb, { research, filmDir: p.dir });
const rep = validateStoryboard(sb, { research, stage, production: !!args.production, filmDir: p.dir, beatsInfo, logos: fit?.logos });
if (fit) { rep.errors.push(...fit.errors); rep.info.push(...fit.info); }
const result = { ok: rep.errors.length === 0, stage, errors: rep.errors, warnings: rep.warnings, info: rep.info };
writeJSON(`${p.qa}/validate-${stage}.json`, result);
if (args.json) console.log(JSON.stringify(result, null, 2));
else {
  for (const e of rep.errors) console.log(`  error  ${e}`);
  for (const w of rep.warnings) console.log(`  warn   ${w}`);
  for (const i of rep.info) console.log(`  info   ${i}`);
  console.log(`${result.ok ? "✓" : "✗"} validate --stage ${stage}: ${rep.errors.length} error(s), ${rep.warnings.length} warning(s)`);
}
process.exit(result.ok ? 0 : 1);
