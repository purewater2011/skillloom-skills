// Shared helpers: paths, JSON IO, hashing, CLI args, logging.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const SPEC = join(ROOT, "spec");
export const ENGINE = join(ROOT, "engine");
export const BUILTIN = join(ENGINE, "builtin");

export const readJSON = (p) => JSON.parse(readFileSync(p, "utf8"));
export function writeJSON(p, data) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(data, null, 2) + "\n");
}
export function writeText(p, text) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}

/** Canonical JSON: object keys sorted recursively, so hashes do not depend on key order. */
export function canonicalJSON(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJSON).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJSON(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
export const sha256File = (p) => sha256(readFileSync(p));

/** Minimal `--flag value` / `--flag` / positional parser. */
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split("=", 2);
      if (inline !== undefined) out[k] = inline;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

/** The per-film working directory layout. */
export function filmPaths(filmDir) {
  const d = resolve(filmDir);
  return {
    dir: d,
    research: join(d, "research"),
    researchJSON: join(d, "research", "research.json"),
    storyboard: join(d, "storyboard.json"),
    mediaPlan: join(d, "media-plan.json"),
    media: join(d, "media"),
    beats: join(d, "beats.json"),
    film: join(d, "film"),
    qa: join(d, "qa"),
    renders: join(d, "renders"),
  };
}

/** File-name slug of a product name ("Skill Loom" → "skill-loom"); "" when nothing latin is left (e.g. a CJK name). */
export const productSlug = (product) => String(product).normalize("NFKD").replace(/[^\w\s-]/g, "").trim().toLowerCase().replace(/[\s_]+/g, "-");

/**
 * Where render.mjs delivers a film by default: next to the film folder, <product>-launch-film[-2k|-4k].mp4. A name
 * with no latin letters falls back to the film folder's name (minus "-film"), so two films never share a file name.
 */
export function defaultFilmOut(P, product, res = "1080p") {
  const slug = productSlug(product) || productSlug(basename(P.dir).replace(/-film$/i, "")) || "product";
  return join(dirname(P.dir), `${slug}-launch-film${res === "1080p" ? "" : `-${res}`}.mp4`);
}

/**
 * The delivered MP4 of the last render at `res` — the one location the film is kept (renders/ holds no copy):
 * renders/summary.json records it; older projects may still have renders/film-<res>.mp4.
 */
export function renderedFilm(P, product, res = "1080p") {
  const summary = join(P.renders, "summary.json");
  if (existsSync(summary)) {
    const s = readJSON(summary);
    const f = s.final?.[res] ?? s.renders?.[res]?.file;
    if (f && existsSync(f)) return f;
  }
  const legacy = join(P.renders, `film-${res}.mp4`);
  return existsSync(legacy) ? legacy : defaultFilmOut(P, product, res);
}

/**
 * Resolve an assetRef (research:/media:/builtin:/user:) to an absolute path.
 * Returns { kind, path } — path may not exist (callers decide whether that is an error).
 */
export function resolveAsset(ref, filmDir) {
  const m = /^(research|media|builtin|user):(.+)$/.exec(ref ?? "");
  if (!m) return null;
  const [, kind, rest] = m;
  const p = filmPaths(filmDir);
  if (kind === "research") return { kind, path: join(p.research, rest) };
  if (kind === "media") return { kind, path: join(p.media, rest) };
  if (kind === "builtin") {
    if (rest.startsWith("icon/")) return { kind, path: join(ROOT, "node_modules/lucide-static/icons", rest.slice(5) + ".svg") };
    return { kind, path: join(BUILTIN, rest) };
  }
  return { kind, path: isAbsolute(rest) ? rest : resolve(rest) };
}

export const exists = (p) => !!p && existsSync(p);

export function fail(msg, code = 1) {
  console.error(`✗ ${msg}`);
  process.exit(code);
}
