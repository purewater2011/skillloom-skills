// Every HyperFrames CLI call goes through this module: one pinned version, one place that decides
// which Chrome renders, and no network side effects (no telemetry, no update check, no browser download).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { ROOT } from "./util.mjs";

export const HF_VERSION = "0.8.164";
const LOCAL_BIN = join(ROOT, "node_modules/.bin/hyperframes");

/** argv prefix for the pinned CLI: the locally installed dependency, else npx with the exact pin. */
export function hfCommand() {
  return existsSync(LOCAL_BIN) ? [LOCAL_BIN] : ["npx", "-y", `hyperframes@${HF_VERSION}`];
}

const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

// ---------------------------------------------------------------- which Chrome
// Order: an explicit HyperFrames path (HYPERFRAMES_BROWSER_PATH, PRODUCER_HEADLESS_SHELL_PATH) →
// a Chrome Headless Shell that HyperFrames already downloaded → CHROMIUM_PATH → a system Chrome / Chromium.
// Nothing is ever downloaded here. HyperFrames itself would fetch a headless shell when it finds no
// cached one (and it skips system browsers when rendering), so every call below pins the resolved
// binary through HYPERFRAMES_BROWSER_PATH.
const SYSTEM_BROWSERS = {
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    join(homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
  ],
  linux: ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/snap/bin/chromium"],
  win32: [
    join(process.env.PROGRAMFILES ?? "C:\\Program Files", "Google/Chrome/Application/chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] ?? "C:\\Program Files (x86)", "Google/Chrome/Application/chrome.exe"),
  ],
};
const HEADLESS_SHELL_EXE = {
  "darwin/arm64": ["chrome-headless-shell-mac-arm64", "chrome-headless-shell"],
  "darwin/x64": ["chrome-headless-shell-mac-x64", "chrome-headless-shell"],
  "linux/x64": ["chrome-headless-shell-linux64", "chrome-headless-shell"],
  "win32/x64": ["chrome-headless-shell-win64", "chrome-headless-shell.exe"],
};

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const versionKey = (v) => (v.match(/\d+/g) ?? []).map(Number);
function newestFirst(a, b) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
}

/** A Chrome Headless Shell already in HyperFrames' (or Puppeteer's) download cache, newest first. */
function cachedHeadlessShell() {
  const exe = HEADLESS_SHELL_EXE[`${process.platform}/${process.arch}`];
  if (!exe) return null;
  for (const base of [join(homedir(), ".cache/hyperframes/chrome/chrome-headless-shell"), join(homedir(), ".cache/puppeteer/chrome-headless-shell")]) {
    let versions = [];
    try { versions = readdirSync(base).sort(newestFirst); } catch { continue; }
    for (const v of versions) { const p = join(base, v, ...exe); if (isFile(p)) return p; }
  }
  return null;
}

function onPath(names) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) for (const n of names) if (dir && isFile(join(dir, n))) return join(dir, n);
  return null;
}

let browserCache;
/** { path, source } of the Chrome every step uses (research, text measuring, rendering, QA). Throws when none. */
export function resolveBrowser() {
  if (browserCache) return browserCache;
  const fromEnv = (key) => {
    const p = process.env[key];
    if (!p) return null;
    if (!isFile(p)) throw new Error(`${key} points to a missing file: ${p}`);
    return (browserCache = { path: p, source: key });
  };
  // the variables made for HyperFrames first; then a cached headless shell, ahead of the generic CHROMIUM_PATH, which
  // other tools set to a full Chrome — a full Chrome may crop the rendered page (renderViewport)
  for (const key of ["HYPERFRAMES_BROWSER_PATH", "PRODUCER_HEADLESS_SHELL_PATH"]) if (fromEnv(key)) return browserCache;
  const cached = cachedHeadlessShell();
  if (cached) return (browserCache = { path: cached, source: "hyperframes cache" });
  if (fromEnv("CHROMIUM_PATH")) return browserCache;
  const sys = (SYSTEM_BROWSERS[process.platform] ?? []).find(isFile) ?? onPath(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]);
  if (sys) return (browserCache = { path: sys, source: "system" });
  throw new Error("no Chrome or Chromium found: install Google Chrome, or set CHROMIUM_PATH to a Chrome/Chromium binary, or run `npx hyperframes browser ensure` once to download Chrome Headless Shell");
}
export const browserPath = () => resolveBrowser().path;

/**
 * The page size the browser really gives a composition when HyperFrames launches it: HyperFrames opens a 1920×1080
 * *window* (`--window-size`) and captures the page inside it. Chrome Headless Shell makes
 * that page 1920×1080. A full Chrome may not: Chrome 156 (10-2026) gives 1920×993 — it keeps room for a window frame —
 * and every rendered frame then ends in an 87 px black band that no layout check sees (they measure the page, not the
 * capture). So rendering checks this first. Launch arguments mirror hyperframes' own (dist/chunk-A356JY2J.js).
 * @returns {Promise<{ ok: boolean, size: [number, number], browser: string, source: string }>}
 */
export async function renderViewport(width = 1920, height = 1080) {
  const { chromium } = await import("playwright-core");
  const { path, source } = resolveBrowser();
  const b = await chromium.launch({ executablePath: path, headless: true, args: ["--no-sandbox", "--force-device-scale-factor=1", `--window-size=${width},${height}`] });
  try {
    const ctx = await b.newContext({ viewport: null });
    const page = await ctx.newPage();
    await page.setContent("<html><body style='margin:0'></body></html>");
    const size = await page.evaluate(() => [innerWidth, innerHeight]);
    return { ok: size[0] === width && size[1] === height, size, browser: path, source };
  } finally {
    await b.close();
  }
}

/** The message for a browser that would crop the film (see renderViewport). */
export const viewportAdvice = (v) =>
  `${v.browser} (${v.source}) gives the film a ${v.size[0]}×${v.size[1]} page instead of 1920×1080 when HyperFrames opens it: every frame would lose its edge to a black band. Run "node_modules/.bin/hyperframes browser ensure" once inside the skill folder (it downloads Chrome Headless Shell, about 100 MB), or point HYPERFRAMES_BROWSER_PATH at a Chrome Headless Shell, then render again.`;

/** Environment for every HyperFrames call: pinned browser, no telemetry, no update check, no skill install. */
export function hfEnv(extra = {}) {
  return {
    ...process.env,
    HYPERFRAMES_BROWSER_PATH: browserPath(),
    HYPERFRAMES_SKIP_SKILLS: "1",
    HYPERFRAMES_NO_TELEMETRY: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_NO_AUTO_INSTALL: "1",
    DO_NOT_TRACK: "1",
    ...extra,
  };
}

/** Run a HyperFrames subcommand. Returns { status, stdout, stderr } with ANSI codes stripped. */
export function hf(args, { cwd = ROOT, inherit = false, env = {} } = {}) {
  const [cmd, ...pre] = hfCommand();
  const r = spawnSync(cmd, [...pre, ...args], {
    cwd, encoding: "utf8", stdio: inherit ? "inherit" : "pipe", maxBuffer: 256 * 1024 * 1024, env: hfEnv(env),
  });
  return { status: r.status, stdout: strip(r.stdout ?? ""), stderr: strip(r.stderr ?? "") };
}

/** Parse the JSON document out of `--json` output (tolerates log lines before it). */
export function hfJSON(args, opts) {
  const r = hf([...args, "--json"], opts);
  const text = r.stdout.trim();
  const start = text.indexOf("{");
  if (start < 0) return { status: r.status, json: null, raw: r.stdout + r.stderr };
  try { return { status: r.status, json: JSON.parse(text.slice(start)), raw: text }; }
  catch { return { status: r.status, json: null, raw: text }; }
}

export function hfVersion() {
  const [cmd, ...pre] = hfCommand();
  return strip(execFileSync(cmd, [...pre, "--version"], { encoding: "utf8", env: { ...process.env, HYPERFRAMES_SKIP_SKILLS: "1", HYPERFRAMES_NO_TELEMETRY: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", DO_NOT_TRACK: "1" } })).trim();
}
