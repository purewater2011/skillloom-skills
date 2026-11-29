// Media planning, pricing, approval hash, cache and budget ledger. No network here.
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assetUses } from "./asset-refs.mjs";
import { estimateSeconds } from "./timing.mjs";
import { ROOT, canonicalJSON, exists, filmPaths, readJSON, resolveAsset, sha256, sha256File, writeJSON } from "./util.mjs";

export const CACHE_DIR = process.env.LAUNCH_FILM_CACHE_DIR ?? join(homedir(), ".cache/launch-film/media");
export const MAX_RETRIES = 2;
const EXT = { plate: "png", character: "png", broll: "mp4", music: "mp3" };
export const GENERATE_FN = { plate: "generateImage", character: "generateImage", broll: "generateVideo", music: "generateMusic" };
const KIND_LABEL = { plate: "背景板", character: "角色图", broll: "b-roll", music: "配乐" };
const KIND_LABEL_EN = { plate: "plate", character: "character", broll: "b-roll", music: "music" };
const BLOCKING = new Set(["blocked", "unsupported", "unconfigured"]);

/**
 * Config file → { path, sources, defaults, providers }. A file may `"extends": "<other.json>"` (path relative to
 * the file): defaults merge key by key, providers are replaced by name; `sources` lists every file involved.
 */
export function loadConfig(path) {
  const p = path ? resolve(path) : existsSync(join(ROOT, "config/providers.json")) ? join(ROOT, "config/providers.json") : join(ROOT, "config/providers.example.json");
  return readConfig(p, new Set());
}
function readConfig(p, seen) {
  if (seen.has(p)) throw new Error(`config "extends" loops back to ${p}`);
  seen.add(p);
  const { extends: base, ...own } = readJSON(p);
  if (!base) return { ...own, path: p, sources: [p] };
  const parent = readConfig(resolve(dirname(p), base), seen);
  return { ...parent, ...own, path: p, sources: [p, ...parent.sources], defaults: { ...parent.defaults, ...own.defaults }, providers: { ...parent.providers, ...own.providers } };
}

/** Import a provider module: built-in name (scripts/providers/<name>.mjs) or a path. */
export async function loadProvider(cfg, name) {
  const entry = cfg.providers?.[name];
  if (!entry) throw new Error(`provider "${name}" is not configured in ${cfg.path}`);
  const mod = entry.module ?? name;
  const file = mod.includes("/") ? (isAbsolute(mod) ? mod : resolve(ROOT, mod)) : join(ROOT, "scripts/providers", `${mod}.mjs`);
  return { name, entry, impl: await import(pathToFileURL(file).href) };
}

/**
 * Readiness of the providers that implement `check(entry, { online, items })` (login / keys / credits;
 * never prints secrets). `only` limits it to some providers. Used by doctor and, before any spend, by gen-media.
 */
export async function providerReadiness(cfg, { online = false, only = null, items = [] } = {}) {
  const out = {};
  for (const name of Object.keys(cfg.providers ?? {})) {
    if (only && !only.includes(name)) continue;
    let impl;
    try { impl = (await loadProvider(cfg, name)).impl; } catch (e) { out[name] = { ready: false, missing: [`module: ${String(e.message).split("\n")[0]}`] }; continue; }
    if (typeof impl.check !== "function") continue;
    try { out[name] = await impl.check(cfg.providers[name], { online, items: items.filter((i) => i.provider === name) }); }
    catch (e) { out[name] = { ready: false, missing: [String(e.message ?? e).split("\n")[0].slice(0, 200)] }; }
  }
  return out;
}

/** Model id for a job, by kind and size tier (gateways price by model name). */
export function modelFor(entry, job, resolution) {
  const m = entry.models ?? {};
  if (job.kind === "plate") return m[resolution === "4k" ? "plate_3840" : "plate_2560"] ?? m.plate ?? null;
  return m[job.kind] ?? null;
}

// ---------------------------------------------------------------- prices and units
// A provider prices in one unit — "USD" by default, but also "CNY" or a points system (credits).
// Units are never converted or added together: totals, approval and budgets are kept per unit.
// Price tables: `price` { model: { unit?, per_image | per_second | per_job | per_million_tokens (+ tokens_per_second) } }
// with the unit on the entry or on the provider; the legacy `price_usd` table is always USD.
export const UNIT_SYMBOL = { USD: "$", CNY: "¥" };
export const fmtAmount = (amount, unit) => (UNIT_SYMBOL[unit] ? `${UNIT_SYMBOL[unit]}${(+amount).toFixed(2)}` : `${+(+amount).toFixed(2)} ${unit}`);
/** CLI flag suffix of a unit: USD → usd (--max-usd), image_credits → image-credits (--max-image-credits). */
export const unitFlag = (unit) => String(unit).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Price table entry of a model with its unit resolved, or null when there is none. */
export function priceEntry(entry, model) {
  if (!entry || model == null) return null;
  const p = entry.price?.[model];
  if (p) return { ...p, unit: p.unit ?? entry.unit ?? null };
  const legacy = entry.price_usd?.[model];
  return legacy ? { ...legacy, unit: "USD" } : null;
}

/** { amount, unit } for one job, or null = unpriced (no entry, no unit, or every rate left empty). */
export function estimateCost(entry, model, job, params = {}) {
  const price = priceEntry(entry, model);
  if (!price?.unit) return null;
  const seconds = params.seconds ?? 5;
  let amount = null;
  if (price.per_image != null) amount = price.per_image * (params.n ?? 1);
  else if (price.per_second != null) amount = price.per_second * seconds;
  else if (price.per_job != null) amount = price.per_job;
  else if (price.per_million_tokens != null && price.tokens_per_second != null) amount = (price.per_million_tokens * price.tokens_per_second * seconds) / 1e6;
  return amount == null ? null : { amount: +amount.toFixed(6), unit: price.unit };
}

/** USD estimate (what the first-generation providers report as `usd`); null when unpriced or not in USD. */
export function estimateUSD(entry, model, job, params) {
  const c = estimateCost(entry, model, job, params);
  return c && c.unit === "USD" ? c.amount : null;
}

const RATE_KEYS = ["per_image", "per_second", "per_job", "per_million_tokens"];
/** Does the provider have at least one filled-in rate? (doctor: "priced") */
export const hasPrice = (entry) => Object.values({ ...entry?.price, ...entry?.price_usd }).some((p) => p && RATE_KEYS.some((k) => typeof p[k] === "number"));

function priceText(price, lang = "zh") {
  if (!price?.unit) return null;
  const f = (x) => fmtAmount(x, price.unit);
  const en = lang === "en";
  if (price.per_image != null) return `${f(price.per_image)}/${en ? "image" : "张"}`;
  if (price.per_second != null) return `${f(price.per_second)}/${en ? "s" : "秒"}`;
  if (price.per_job != null) return `${f(price.per_job)}/${en ? "job" : "次"}`;
  if (price.per_million_tokens != null) return `${f(price.per_million_tokens)}/${en ? "M tokens" : "百万token"}`;
  return null;
}
/** What is bought: images, video seconds or generations. */
function quantity(job, params, lang = "zh") {
  const en = lang === "en";
  if (job.kind === "broll") return `${params.seconds ?? 5} ${en ? "s" : "秒"}`;
  if (job.kind === "music") return en ? "1 job" : "1 次";
  return `${params.n ?? 1} ${en ? "image(s)" : "张"}`;
}

// ---------------------------------------------------------------- jobs, references, plan
/** Job parameters normalised per kind (provider-independent). */
export function jobParams(sb, job, filmDir) {
  const res = sb.meta.resolution;
  const p = { ...(job.params ?? {}) };
  if (job.kind === "plate") Object.assign(p, res === "4k" ? { width: 3840, height: 2160 } : { width: 2560, height: 1440 }, { aspect: "16:9" });
  if (job.kind === "character") Object.assign(p, { width: 1024, height: 1024, transparent: true });
  if (job.kind === "broll") Object.assign(p, { seconds: p.seconds ?? 5, resolution: "1080p" });
  if (job.kind === "music") {
    const bpm = sb.music.bpm_hint ?? 124;
    const beatsFile = filmPaths(filmDir).beats;
    const est = estimateSeconds(sb.shots, bpm);
    Object.assign(p, { bpm, seconds: Math.ceil(est * 1.1 + 6) });
    void beatsFile;
  }
  return p;
}

const explicitRefs = (job) => [job.params?.image, ...(job.params?.images ?? [])].filter((r) => typeof r === "string" && r);
const withoutRefs = ({ image, images, ...rest }) => rest;
const isUrl = (ref) => /^https?:\/\//.test(ref);

/**
 * Reference image for a job that needs one and names none (image-to-video b-roll): the plate used in the same
 * chapter as the shot that plays the clip, else the first plate of the film, else the site's hero screenshot.
 */
function autoReference(job, uses, jobs, byOut, filmDir) {
  const chapters = new Set((uses.get(job.out) ?? []).map((u) => u.chapter).filter(Boolean));
  const plates = [...uses].filter(([ref, us]) => ref !== job.out && us.some((u) => u.use === "plate") && (byOut.has(ref) || exists(resolveAsset(ref, filmDir)?.path)));
  const same = plates.find(([, us]) => us.some((u) => u.use === "plate" && chapters.has(u.chapter)));
  if (same) return { ref: same[0], via: "auto:chapter-plate" };
  if (plates[0]) return { ref: plates[0][0], via: "auto:first-plate" };
  const hero = "research:screens/p0-desktop-fold@2x.png";
  return exists(resolveAsset(hero, filmDir)?.path) ? { ref: hero, via: "auto:site-screenshot" } : null;
}

/** Jobs in execution order: a job whose reference is another job's output comes after it. */
function orderJobs(jobs, deps) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const done = new Set(), active = new Set(), cyclic = new Set(), order = [];
  const visit = (j) => {
    if (done.has(j.id)) return;
    if (active.has(j.id)) { cyclic.add(j.id); return; }
    active.add(j.id);
    for (const d of deps.get(j.id) ?? []) visit(byId.get(d));
    active.delete(j.id);
    done.add(j.id);
    order.push(j);
  };
  jobs.forEach(visit);
  return { order, cyclic };
}

/** What a reference contributes to the cache key: the content of a file, the key of the job that makes it, or a URL. */
function refIdentity(ref, byOut, keys, filmDir) {
  if (isUrl(ref)) return { ident: { url: ref } };
  const dep = byOut.get(ref);
  if (dep) return keys.has(dep.id) ? { ident: { job: dep.id, key: keys.get(dep.id) } } : { error: `reference ${ref} (job ${dep.id}) is part of a reference cycle` };
  const r = resolveAsset(ref, filmDir);
  if (!r) return { error: `bad reference "${ref}"` };
  if (!exists(r.path)) return { error: `reference ${ref} not found (${r.path})` };
  return { ident: { sha256: sha256File(r.path) } };
}

/**
 * Build the media plan from storyboard.media. Each item:
 * { id, kind, provider, model, prompt, params, refs, depends_on, out, est, est_usd, unit_price, qty, used_by,
 *   reason, cache_key, status } in execution order.
 * status: "present" (file already in media/), "cached", "todo", "unpriced",
 *         "unconfigured" | "unsupported" | "blocked" (see `reason`; gen-media refuses these).
 * Provider modules may export `capabilities` ({ kinds, needsReference }), `validate(job, entry)` and
 * `cacheParams(kind, params)` (the params that change the output — others stay out of the cache key).
 */
export async function buildPlan(sb, filmDir, cfg) {
  const jobs = sb.media ?? [];
  const uses = assetUses(sb);
  const byOut = new Map(jobs.map((j) => [j.out, j]));
  const loaded = new Map();
  const load = (name) => {
    if (!loaded.has(name)) loaded.set(name, loadProvider(cfg, name).then((m) => m.impl, (e) => ({ loadError: String(e.message).split("\n")[0] })));
    return loaded.get(name);
  };

  const prep = new Map();
  for (const job of jobs) {
    const providerName = job.params?.provider ?? cfg.defaults?.[job.kind] ?? "none";
    const entry = cfg.providers?.[providerName];
    const params = jobParams(sb, job, filmDir);
    delete params.provider;
    const impl = entry ? await load(providerName) : null;
    const refs = explicitRefs(job).map((ref) => ({ ref, via: "params" }));
    if (!refs.length && impl?.capabilities?.needsReference?.includes(job.kind)) {
      const auto = autoReference(job, uses, jobs, byOut, filmDir);
      if (auto) refs.push(auto);
    }
    prep.set(job.id, { job, providerName, entry, impl, params, refs, model: entry ? modelFor(entry, job, sb.meta.resolution) : null });
  }

  const deps = new Map([...prep].map(([id, p]) => [id, [...new Set(p.refs.map((r) => byOut.get(r.ref)?.id).filter((d) => d && d !== id))]]));
  const { order, cyclic } = orderJobs(jobs, deps);

  const keys = new Map();
  const items = [];
  for (const job of order) {
    const { providerName, entry, impl, params, refs, model } = prep.get(job.id);
    const problems = cyclic.has(job.id) ? ["reference cycle between media jobs"] : [];
    const identities = [];
    for (const r of refs) {
      const idn = refIdentity(r.ref, byOut, keys, filmDir);
      if (idn.error) problems.push(idn.error); else identities.push(idn.ident);
    }
    const keyParams = impl?.cacheParams ? impl.cacheParams(job.kind, params) : withoutRefs(params);
    const cacheKey = sha256(canonicalJSON({ provider: providerName, model, prompt: job.prompt, params: keyParams, ...(identities.length ? { refs: identities } : {}) }));
    keys.set(job.id, cacheKey);

    const price = priceEntry(entry, model);
    const unit = price?.unit ?? entry?.unit ?? "USD";
    const outPath = resolveAsset(job.out, filmDir).path;
    const cachePath = join(CACHE_DIR, `${cacheKey}.${EXT[job.kind]}`);
    let status, est = null, reason = null;
    if (exists(outPath)) { status = "present"; est = { amount: 0, unit }; }
    else if (exists(cachePath)) { status = "cached"; est = { amount: 0, unit }; }
    else if (!entry) { status = "unconfigured"; reason = `provider "${providerName}" is not configured`; }
    else if (impl.loadError) { status = "unconfigured"; reason = impl.loadError; }
    else if (typeof impl[GENERATE_FN[job.kind]] !== "function") { status = "unsupported"; reason = `${providerName} cannot make ${job.kind}`; }
    else if ((reason = problems[0] ?? impl.validate?.({ kind: job.kind, model, params, prompt: job.prompt, refs: refs.map((r) => r.ref) }, entry) ?? null)) status = "blocked";
    else if (["none", "user-files"].includes(providerName)) { status = "todo"; est = { amount: 0, unit }; }
    else { est = estimateCost(entry, model, job, params); status = est ? "todo" : "unpriced"; }

    items.push({
      id: job.id, kind: job.kind, provider: providerName, model, prompt: job.prompt, params, out: job.out,
      refs, depends_on: deps.get(job.id) ?? [], unit_price: priceText(price), qty: quantity(job, params),
      unit_price_en: priceText(price, "en"), qty_en: quantity(job, params, "en"),
      est, est_usd: est && est.unit === "USD" ? est.amount : null, used_by: uses.get(job.out) ?? [],
      reason, cache_key: cacheKey, status,
    });
  }

  const totals = {};
  for (const i of items) if (i.status === "todo" && i.est) totals[i.est.unit] = +((totals[i.est.unit] ?? 0) + i.est.amount).toFixed(6);
  const plan = {
    version: 2, film: sb.meta.product, items, totals, total_est_usd: totals.USD ?? 0,
    unpriced: items.filter((i) => i.status === "unpriced").map((i) => i.id),
    blocked: items.filter((i) => BLOCKING.has(i.status)).map(({ id, status, reason }) => ({ id, status, reason })),
  };
  // the hash covers everything that decides what gets bought, not status/cache bookkeeping
  // (est/status depend on the cache; the unit price and its unit from the config are hashed instead)
  plan.plan_hash = sha256(canonicalJSON(items.map((i) => ({
    id: i.id, kind: i.kind, provider: i.provider, model: i.model, prompt: i.prompt, params: i.params, out: i.out,
    refs: i.refs, cache_key: i.cache_key, unit_price: priceEntry(cfg.providers?.[i.provider], i.model),
  }))));
  return plan;
}

const usedBy = (i, en) => (i.used_by.length ? [...new Set(i.used_by.map((u) => (u.shot ? `${u.shot} ${u.type}` : en ? "whole film" : "全片")))].join(en ? ", " : "、") : en ? "not used by any shot" : "未被镜头引用");
const refLine = (i, en) => `${i.id} ← ${i.refs.map((r) => (en ? `${r.ref} (${r.via})` : `${r.ref}（${r.via}）`)).join(en ? ", " : "、")}`;

/**
 * The approval table shown to the user verbatim: what is bought, where it is used, unit price × quantity, per-unit
 * totals. lang "zh" (default) or "en" (plan-media picks it from the storyboard language).
 */
export function planTable(plan, lang = "zh") {
  const en = lang === "en";
  const rows = plan.items.map((i) => {
    const unpriced = en ? "unpriced" : "未定价";
    const sub = i.est ? fmtAmount(i.est.amount, i.est.unit) : i.status === "unpriced" ? unpriced : "—";
    const price = i.status === "unpriced" ? unpriced : (en ? i.unit_price_en ?? i.unit_price : i.unit_price) ?? (i.est ? (en ? "free" : "免费") : "—");
    const note = BLOCKING.has(i.status) ? `${i.status}: ${i.reason}` : i.status;
    const kind = (en ? KIND_LABEL_EN : KIND_LABEL)[i.kind] ?? i.kind;
    return `| ${i.id} | ${kind} | ${usedBy(i, en)} | ${i.provider} · ${i.model ?? "—"} | ${price} | ${en ? i.qty_en ?? i.qty : i.qty} | ${note} | ${sub} |`;
  });
  const totals = Object.entries(plan.totals).map(([u, a]) => fmtAmount(a, u));
  const chains = plan.items.filter((i) => i.refs.length);
  if (en) return [
    "| id | asset | shots | provider · model | unit price | quantity | status | subtotal |", "|---|---|---|---|---|---|---|---|", ...rows, "",
    `Total to generate (each currency separately): ${totals.length ? totals.join(" + ") : "nothing"}${plan.unpriced.length ? `; unpriced: ${plan.unpriced.join(", ")}` : ""}`,
    ...(plan.blocked.length ? [`Cannot generate: ${plan.blocked.map((b) => `${b.id} (${b.reason})`).join("; ")}`] : []),
    ...(chains.length ? [`Reference images: ${chains.map((i) => refLine(i, true)).join("; ")}`] : []),
    `plan_hash: ${plan.plan_hash.slice(0, 12)}`,
  ].join("\n");
  return [
    "| id | 用途 | 镜头 | provider · model | 单价 | 数量 | 状态 | 小计 |", "|---|---|---|---|---|---|---|---|", ...rows, "",
    `合计（待生成，不同单位分别计）：${totals.length ? totals.join(" + ") : "无"}${plan.unpriced.length ? `；未定价：${plan.unpriced.join(", ")}` : ""}`,
    ...(plan.blocked.length ? [`不能生成：${plan.blocked.map((b) => `${b.id}（${b.reason}）`).join("；")}`] : []),
    ...(chains.length ? [`参考图：${chains.map((i) => refLine(i, false)).join("；")}`] : []),
    `plan_hash：${plan.plan_hash.slice(0, 12)}`,
  ].join("\n");
}

/** Spend ledger per film: cumulative per unit, including failed attempts, which count against the budget. */
export function ledger(filmDir) {
  const p = join(filmPaths(filmDir).dir, "media-ledger.json");
  const data = exists(p) ? readJSON(p) : { spent_usd: 0, attempts: [] };
  data.spent ??= { USD: data.spent_usd ?? 0 }; // ledgers from before units only knew USD
  return {
    data,
    spent: (unit) => data.spent[unit] ?? 0,
    /** entry: { id, attempt, ok, cost: { amount, unit } | usd (legacy), ... } */
    record(entry) {
      const cost = entry.cost ?? (entry.usd != null ? { amount: entry.usd, unit: "USD" } : null);
      data.attempts.push(entry);
      if (cost) data.spent[cost.unit] = +((data.spent[cost.unit] ?? 0) + cost.amount).toFixed(6);
      data.spent_usd = data.spent.USD ?? 0;
      writeJSON(p, data);
    },
  };
}

export function ensureCache() { mkdirSync(CACHE_DIR, { recursive: true }); return CACHE_DIR; }
export { EXT };
