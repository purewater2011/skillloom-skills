// skillloom-images: background plates from the SkillLoom generation gateway (GPT Image through your prepaid
// SkillLoom generation key). Plates only. The key and the gateway URL come from SKILLLOOM_API_KEY and
// SKILLLOOM_BASE_URL, or from ~/.skillloom/env (written by `npx skillloom doctor --write-env`); they are never
// printed, logged or written anywhere else.
//
// Like every paid provider it only runs from gen-media with an approved plan (--approve <hash>) and a budget; the
// gateway additionally requires --confirm-paid (SkillLoom's rule for scripts that spend a prepaid key). It uses the
// asynchronous API — POST {base}/images/generations/async, then poll GET {base}/images/tasks/{id} — and writes the
// task id next to the cache file before polling, so running gen-media again resumes the same task instead of
// paying for a new one. Capacity errors happen before any charge and may be retried; moderation and balance errors
// are not.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ProviderError, atomicCopy } from "./_cli.mjs";
import { estimateCost } from "../lib/media-plan.mjs";
import { imageSize } from "../lib/media-info.mjs";

export const capabilities = { kinds: ["plate"] };
/** gen-media asks for --confirm-paid before it runs any job of this provider. */
export const confirmPaid = true;

const TIERS = ["1k", "2k", "4k"];
const POLL_MS = 2000;
const TRANSIENT = /暂无可用渠道|暂时不可用|稍后重试|temporar|unavailable|try again|overloaded|capacity/i;
const MODERATION = /安全审核|moderation|safety|policy|content filter/i;
const split = (model) => { const [name, tier = "2k"] = String(model ?? "").split("@"); return { name, tier }; };

/** Plan-time check: a message when the job cannot be made by this provider. */
export function validate({ kind, model }) {
  if (kind !== "plate") return `skillloom-images makes plates only (got ${kind})`;
  if (!model) return "no model configured for this plate size (models.plate_2560 / plate_3840)";
  const { name, tier } = split(model);
  if (!name || !TIERS.includes(tier)) return `model "${model}" must look like <model>@1k|2k|4k`;
  return null;
}

/** Values from ~/.skillloom/env (KEY=value lines); only used when the environment lacks them. */
function envFile() {
  const p = join(homedir(), ".skillloom/env");
  const out = {};
  if (!existsSync(p)) return out;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
function creds(config) {
  const keyName = config.api_key_env ?? "SKILLLOOM_API_KEY", urlName = config.base_url_env ?? "SKILLLOOM_BASE_URL";
  const file = process.env[keyName] && process.env[urlName] ? {} : envFile();
  return { key: process.env[keyName] ?? file[keyName], base: (process.env[urlName] ?? file[urlName] ?? "").replace(/\/$/, ""), keyName, urlName };
}

export async function check(config) {
  const c = creds(config);
  const missing = [];
  if (!c.key) missing.push(`${c.keyName} (your SkillLoom generation key: run \`npx skillloom doctor --write-env\`)`);
  if (!c.base) missing.push(`${c.urlName} (the gateway URL, e.g. https://…/v1)`);
  return { ready: missing.length === 0, missing, info: { key: c.key ? "set" : "missing", base_url: c.base ? "set" : "missing" } };
}

const readTask = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
const saveTask = (file, t) => writeFileSync(file, JSON.stringify({ ...t, updatedAt: new Date().toISOString() }, null, 2));

export async function generateImage({ kind, prompt, model, aspect = "16:9", out, config, confirmPaid: confirmed = false }) {
  const bad = validate({ kind, model });
  if (bad) throw new ProviderError(bad, { retryable: false, charged: false });
  const { name, tier } = split(model);
  const taskFile = `${out}.task.json`;
  let task = readTask(taskFile);
  const resumable = task?.id && task.status === "submitted";
  if (!resumable && !confirmed)
    throw new ProviderError("the SkillLoom gateway charges your prepaid key: run gen-media again with --confirm-paid once the user has approved the plan", { retryable: false, charged: false });
  const c = creds(config);
  if (!c.key || !c.base) throw new ProviderError(`${c.keyName} and ${c.urlName} must be set (run \`npx skillloom doctor --write-env\`)`, { retryable: false, charged: false });
  const headers = { authorization: `Bearer ${c.key}`, "content-type": "application/json" };
  const timeoutMs = (config.timeout_s ?? 300) * 1000;

  if (!resumable) {
    const res = await fetch(`${c.base}/images/generations/async`, {
      method: "POST", headers, signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ model: name, prompt, n: 1, size: aspect, resolution: tier, quality: config.quality ?? "high" }),
    }).catch((e) => { throw new ProviderError(`cannot reach the SkillLoom gateway: ${e.message}`, { charged: false }); });
    const body = await res.json().catch(() => ({}));
    const code = body?.code ?? body?.error?.code;
    if (res.status === 401 || (res.status === 403 && code !== "INSUFFICIENT_BALANCE")) throw new ProviderError(`the gateway rejected the key (${res.status}): check ${c.keyName}`, { retryable: false, charged: false });
    if (code === "INSUFFICIENT_BALANCE" || res.status === 402) throw new ProviderError("your prepaid generation balance is too low: top it up in SkillLoom Settings › Generation key, then run gen-media again", { retryable: false, charged: false });
    if (res.status === 429) throw new ProviderError("too many generation tasks for this key right now: wait a minute and run gen-media again", { retryable: false, charged: false });
    if (!res.ok || !body.id) throw new ProviderError(`submit failed (${res.status}): ${String(body?.error?.message ?? body?.message ?? "").slice(0, 200)}`, { charged: false });
    task = { id: body.id, status: "submitted", model: name, resolution: tier, createdAt: new Date().toISOString() };
    saveTask(taskFile, task);
  }

  const started = Date.now();
  let result = null;
  while (Date.now() - started < timeoutMs) {
    const res = await fetch(`${c.base}/images/tasks/${encodeURIComponent(task.id)}`, { headers, signal: AbortSignal.timeout(60000) }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok && body.status === "succeeded") { result = body; break; }
    if (res?.ok && body.status === "failed") {
      const msg = String(body.error_message || "unknown error").slice(0, 300);
      saveTask(taskFile, { ...task, status: "failed", error: msg });
      if (MODERATION.test(msg)) throw new ProviderError(`generation refused by moderation: ${msg}`, { retryable: false, charged: false, hint: "rephrase the plate prompt: no real people, brands, weapons or text" });
      if (TRANSIENT.test(msg)) throw new ProviderError(`gateway capacity error: ${msg}`, { retryable: true, charged: false });
      throw new ProviderError(`generation failed: ${msg}`, { retryable: false, charged: false });
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  if (!result) throw new ProviderError(`task ${task.id} still running after ${timeoutMs / 1000} s`, { retryable: false, charged: false, hint: "run the same gen-media command again later: it resumes this task at no extra cost" });

  const item = result.response?.data?.[0] ?? {};
  const url = result.image_urls?.[0] ?? item.url;
  const bytes = item.b64_json ? Buffer.from(item.b64_json, "base64") : url ? Buffer.from(await (await fetch(url, { signal: AbortSignal.timeout(300000) })).arrayBuffer()) : null;
  if (!bytes?.length) throw new ProviderError("the task succeeded but returned no image", { retryable: false });
  const tmp = `${out}.download`;
  writeFileSync(tmp, bytes);
  atomicCopy(tmp, out);
  rmSync(tmp, { force: true });
  saveTask(taskFile, { ...task, status: "done", bytes: bytes.length });
  const meta = { model: name, resolution: tier, task: task.id };
  try { const d = imageSize(out); Object.assign(meta, { width: d.w, height: d.h }); if (d.w < 1920 || d.h < 1080) meta.warning = `plate is ${d.w}×${d.h} (< 1920×1080)`; } catch { /* validate --stage build reports unreadable images */ }
  return { path: out, meta, cost: estimateCost(config, model, { kind }, { n: 1 }) };
}
