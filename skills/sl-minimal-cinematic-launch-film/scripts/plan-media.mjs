#!/usr/bin/env node
// plan-media.mjs <filmDir> [--config <providers.json>] [--json] [--lang en|zh] — price the storyboard's media jobs and
// write media-plan.json. Never spends money and never calls a provider. Show the table to the user verbatim
// before gen-media. Prices are per unit (USD, CNY, credits …); units are never added together.
import { join } from "node:path";
import { buildPlan, loadConfig, loadProvider, planTable, unitFlag } from "./lib/media-plan.mjs";
import { ROOT, filmPaths, parseArgs, readJSON, writeJSON } from "./lib/util.mjs";

const args = parseArgs();
const P = filmPaths(args._[0] ?? ".");
const cfg = loadConfig(args.config);
const sb = readJSON(P.storyboard);
const plan = await buildPlan(sb, P.dir, cfg);
writeJSON(P.mediaPlan, plan);
if (args.json) { console.log(JSON.stringify(plan, null, 2)); process.exit(0); }
const en = (args.lang ?? (String(sb.meta?.language ?? "en").toLowerCase().startsWith("zh") ? "zh" : "en")) === "en";
console.log(planTable(plan, en ? "en" : "zh"));
const todo = plan.items.filter((i) => i.status === "todo" && i.est?.amount > 0);
const where = (cfg.sources ?? [cfg.path]).map((f) => f.replace(`${process.cwd()}/`, "")).join(" / ");
if (plan.unpriced.length || plan.blocked.length) {
  // gen-media refuses the whole plan while any job is unpriced or cannot be made
  const reasons = [
    ...(plan.unpriced.length ? [en ? `unpriced ${plan.unpriced.join(", ")} (fill in the price and its unit in the price table of ${where})` : `未定价 ${plan.unpriced.join(", ")}（在 ${where} 的 price 表里填价和单位）`] : []),
    ...plan.blocked.map((b) => `${b.id}: ${b.reason}`),
  ];
  console.log(en ? `\ngen-media would refuse this plan now: ${reasons.join("; ")}.` : `\ngen-media 现在会拒绝这份清单：${reasons.join("；")}。`);
} else if (!todo.length) console.log(en ? "\nNothing to pay for: build directly (missing plates use the offline brand gradient)." : "\n无付费项：可直接 build（缺的背景板走离线兜底）。");
else {
  // twice the plan: room for one retry; every attempt counts against the budget
  const budgets = Object.entries(plan.totals).filter(([, a]) => a > 0)
    .map(([u, a]) => `--max-${unitFlag(u)} ${u === "USD" ? Math.max(5, Math.ceil(a * 2)) : Math.ceil(a * 2)}`);
  let confirm = false;
  for (const name of new Set(todo.map((i) => i.provider))) if ((await loadProvider(cfg, name)).impl.confirmPaid === true) confirm = true;
  const cmd = `node ${JSON.stringify(join(ROOT, "scripts/gen-media.mjs"))} ${JSON.stringify(P.dir)}${args.config ? ` --config ${args.config}` : ""} --approve ${plan.plan_hash.slice(0, 12)} ${budgets.join(" ")}${confirm ? " --confirm-paid" : ""}`;
  console.log(en ? `\n${todo.length} paid item(s). Only after the user says yes, run:\n${cmd}` : `\n付费项 ${todo.length} 个。用户确认后执行：${cmd}`);
}
