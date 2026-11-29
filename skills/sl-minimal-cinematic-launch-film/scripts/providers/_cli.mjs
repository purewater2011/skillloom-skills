// Helpers for providers that drive one of the user's local CLIs (their own skills, own accounts): path and env-file
// handling, child processes with a timeout, secret redaction. Secrets stay in the skills' own env files / the
// browser: nothing here returns, logs or stores a secret value.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

export const expand = (p) => (p == null ? p : String(p).replace(/^~(?=$|\/)/, homedir()).replace(/^\$\{?HOME\}?(?=$|\/)/, homedir()));

/** Failure of a paid call. retryable=false: do not run it again (the paid outcome is unknown or the cause is not transient);
 *  charged=false: it failed before anything was submitted, so it costs nothing; hint: what the user should do next. */
export class ProviderError extends Error {
  constructor(message, { retryable = true, charged, hint } = {}) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
    if (charged !== undefined) this.charged = charged;
    if (hint) this.hint = hint;
  }
}

/** Remove anything that looks like a key, token or cookie from text that may reach logs or the ledger. */
export function redact(text) {
  return String(text ?? "")
    .replace(/^.*🔑.*$/gm, "")
    .replace(/\b(sk|pk|tok|key)[-_][A-Za-z0-9_-]{6,}/gi, "$1-…")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1…")
    .replace(/((?:api[_-]?key|secret|token|cookie|authorization|signature|sign)\s*[=:]\s*)[^\s,;&]+/gi, "$1…");
}
/** Last few non-empty lines of a process output, redacted, on one line. */
export const tail = (text, n = 5) => redact(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-n).join(" | ").slice(0, 400);

/** Names in a dotenv file → whether the value is non-empty. Values are never returned. */
export function envPresence(file) {
  const out = new Map();
  const p = expand(file);
  if (!p || !existsSync(p)) return out;
  for (const raw of readFileSync(p, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim().replace(/^export\s+/, "");
    const val = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
    if (key) out.set(key, val !== "");
  }
  return out;
}
/** Does the skill see `name`? Its own env file decides for the names it defines; otherwise our environment. */
export const envAvailable = (name, presence) => (presence.has(name) ? presence.get(name) : !!process.env[name]);

/**
 * Environment for a skill's child process: ours minus every variable the skill's env file defines. The skills load that
 * file with "already-set wins", so an unrelated OPENAI_API_KEY of ours (e.g. for the openai-images provider) must not
 * override — or be sent to — the gateway configured in the file.
 */
export function childEnv(presence, extra = {}) {
  const env = { ...process.env };
  for (const k of presence.keys()) delete env[k];
  return Object.assign(env, extra);
}

/**
 * Run a command (no shell). Resolves { code, signal, stdout, stderr, timedOut, spawnError }; never rejects.
 * Progress goes to stderr every minute so long jobs are not silent.
 */
export function runCmd(cmd, args, { cwd, env, timeoutMs = 600000, label = null } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    const cap = (s, d) => (s.length > 2e6 ? s.slice(-1e6) : s) + d;
    let stdout = "", stderr = "", timedOut = false, spawnError = null, settled = false;
    const started = Date.now();
    const beat = label ? setInterval(() => console.error(`  … ${label} still running (${Math.round((Date.now() - started) / 1000)} s)`), 60000) : null;
    beat?.unref();
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 5000).unref(); }, timeoutMs);
    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (beat) clearInterval(beat);
      resolve({ code: spawnError ? -1 : code, signal, stdout, stderr: spawnError ? `${stderr}${spawnError.message}` : stderr, timedOut, spawnError });
    };
    child.stdout.on("data", (d) => { stdout = cap(stdout, d); });
    child.stderr.on("data", (d) => { stderr = cap(stderr, d); });
    child.on("error", (e) => { spawnError = e; if (!child.pid) finish(-1, null); });
    child.on("close", finish);
  });
}

/** Copy next to the destination, then rename: a half-written file never sits at a cache path. */
export function atomicCopy(src, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = `${dest}.part-${process.pid}`;
  copyFileSync(src, tmp);
  renameSync(tmp, dest);
}
