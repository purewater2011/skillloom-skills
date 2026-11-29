#!/usr/bin/env node
// gen-media.mjs <filmDir> --approve <plan_hash[0:12]> [--max-usd 5] [--max-<unit> N …] [--config <providers.json>] [--confirm-paid]
// Executes the media plan. Refuses unless: the approval hash matches the plan rebuilt from
// the current storyboard + config; nothing is unpriced or blocked; every unit being spent has a budget and the
// cumulative spend per unit (incl. retries) stays within it (--max-usd defaults to 5; other units such as
// --max-cny or --max-credits must be given); every provider with work to do reports itself ready.
// Results are cached by content key; a cached job costs 0 and is never re-submitted. Jobs run in dependency
// order (a plate before the b-roll that takes it as reference image). Providers that spend a prepaid platform key
// (the SkillLoom gateway) also need --confirm-paid, given only after the user approved the plan.
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { CACHE_DIR, EXT, GENERATE_FN, MAX_RETRIES, buildPlan, ensureCache, fmtAmount, ledger, loadConfig, loadProvider, planTable, providerReadiness, unitFlag } from "./lib/media-plan.mjs";
import { exists, filmPaths, parseArgs, readJSON, resolveAsset, writeJSON } from "./lib/util.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
const cfg = loadConfig(args.config);
const sb = readJSON(P.storyboard);
const plan = await buildPlan(sb, P.dir, cfg);
const refuse = (msg) => { console.error(`✗ gen-media refused: ${msg}`); process.exit(3); };

/** Budget of a unit: --max-usd (default 5) or --max-<unit>; null = none given. */
const maxOf = (unit) => {
  const v = unit === "USD" ? args["max-usd"] ?? 5 : args[`max-${unitFlag(unit)}`];
  return v == null || v === true || Number.isNaN(+v) ? null : +v;
};

if (!args.approve || args.approve === true) refuse(`no --approve. Show this table to the user first:\n${planTable(plan)}`);
if (!plan.plan_hash.startsWith(String(args.approve)) || String(args.approve).length < 12) refuse(`approval ${args.approve} does not match the current plan ${plan.plan_hash.slice(0, 12)} (storyboard or config changed since approval)`);
if (plan.blocked.length) refuse(`cannot generate: ${plan.blocked.map((b) => `${b.id} (${b.reason})`).join("; ")}`);
if (plan.unpriced.length) refuse(`unpriced jobs: ${plan.unpriced.join(", ")} — fill the price table (with its unit) in ${(cfg.sources ?? [cfg.path]).join(" / ")}`);
const L = ledger(P.dir);
const todo = plan.items.filter((i) => i.status === "todo");
for (const [unit, planned] of Object.entries(plan.totals)) {
  if (!(planned > 0)) continue; // free jobs need no budget
  const max = maxOf(unit);
  if (max == null) refuse(`no budget for ${unit}: pass --max-${unitFlag(unit)} <amount> (planned ${fmtAmount(planned, unit)})`);
  if (L.spent(unit) + planned > max + 1e-9) refuse(`budget: already spent ${fmtAmount(L.spent(unit), unit)} + planned ${fmtAmount(planned, unit)} > --max-${unitFlag(unit)} ${max}`);
}
// SkillLoom's rule for scripts that spend a prepaid key: an explicit --confirm-paid on top of the approval hash
const needConfirm = [];
for (const name of new Set(todo.filter((i) => i.est?.amount > 0).map((i) => i.provider))) if ((await loadProvider(cfg, name)).impl.confirmPaid === true) needConfirm.push(name);
if (needConfirm.length && !args["confirm-paid"]) refuse(`${needConfirm.join(", ")} spends your prepaid balance: add --confirm-paid to the approved command (only after the user said yes)`);
// nothing is paid for before the providers confirm login / keys / credits (read-only checks)
const ready = await providerReadiness(cfg, { online: true, only: [...new Set(todo.map((i) => i.provider))], items: todo });
for (const [name, r] of Object.entries(ready)) if (!r.ready) refuse(`provider ${name} is not ready: ${r.missing.join("; ")}`);

ensureCache();
const results = [];
const failed = new Set();
for (const item of plan.items) {
  const out = resolveAsset(item.out, P.dir).path;
  const cached = join(CACHE_DIR, `${item.cache_key}.${EXT[item.kind]}`);
  if (item.status === "present") { results.push({ id: item.id, status: "present", usd: 0 }); continue; }
  if (exists(cached)) { mkdirSync(dirname(out), { recursive: true }); copyFileSync(cached, out); results.push({ id: item.id, status: "cache-hit", usd: 0 }); continue; }
  const lost = item.depends_on.find((d) => failed.has(d));
  if (lost) { failed.add(item.id); results.push({ id: item.id, status: "skipped", usd: 0, reason: `needs ${lost}` }); continue; }
  const { impl, entry } = await loadProvider(cfg, item.provider);
  const refs = item.refs.map((r) => (/^https?:/.test(r.ref) ? r.ref : resolveAsset(r.ref, P.dir).path));
  const unit = item.est.unit;
  let done = false;
  for (let attempt = 0; attempt <= MAX_RETRIES && !done; attempt++) {
    // every attempt is charged against the budget up front (a failed paid call may still bill)
    if (L.spent(unit) + item.est.amount > (maxOf(unit) ?? 0) + 1e-9) refuse(`budget exhausted before ${item.id} attempt ${attempt + 1}`);
    const at = new Date().toISOString();
    try {
      const r = await impl[GENERATE_FN[item.kind]]({ ...item.params, prompt: item.prompt, model: item.model, out: cached, config: entry, filmDir: P.dir, kind: item.kind, id: item.id, refs, confirmPaid: !!args["confirm-paid"] });
      const made = r.path ?? cached;
      if (!exists(made) || statSync(made).size === 0) throw new Error(`provider returned no file for ${item.id}`);
      const cost = r.cost ?? (r.usd != null ? { amount: r.usd, unit: "USD" } : item.est);
      L.record({ id: item.id, attempt: attempt + 1, cost, ok: true, at });
      mkdirSync(dirname(out), { recursive: true });
      copyFileSync(made, out);
      if (made !== cached) copyFileSync(made, cached);
      results.push({ id: item.id, status: "generated", usd: cost.unit === "USD" ? cost.amount : 0, cost, meta: r.meta });
      done = true;
    } catch (e) {
      // a provider can say the failure happened before anything was submitted (charged: false) or that retrying is unsafe
      const cost = e.charged === false ? { amount: 0, unit } : item.est;
      L.record({ id: item.id, attempt: attempt + 1, cost, ok: false, error: String(e.message ?? e).slice(0, 300), ...(e.hint ? { hint: String(e.hint).slice(0, 300) } : {}), at });
      console.error(`  ${item.id} attempt ${attempt + 1} failed: ${e.message ?? e}`);
      if (e.hint) console.error(`    ↳ ${e.hint}`);
      if (e.retryable === false) break;
    }
  }
  if (!done) { failed.add(item.id); results.push({ id: item.id, status: "failed", usd: 0 }); }
}
writeJSON(join(P.dir, "media-results.json"), { plan_hash: plan.plan_hash, results, spent_usd: L.data.spent_usd, spent: L.data.spent });
for (const r of results) console.log(`  ${r.status.padEnd(9)} ${r.id}${r.cost?.amount ? `  ${fmtAmount(r.cost.amount, r.cost.unit)}` : ""}${r.reason ? `  (${r.reason})` : ""}`);
const spent = Object.entries(L.data.spent).filter(([, a]) => a > 0).map(([u, a]) => `${fmtAmount(a, u)}${maxOf(u) != null ? ` / budget ${fmtAmount(maxOf(u), u)}` : ""}`);
console.log(`✓ gen-media: spent so far ${spent.length ? spent.join(" + ") : "0"}`);
process.exit(results.some((r) => ["failed", "skipped"].includes(r.status)) ? 1 : 0);
