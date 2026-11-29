// Every HyperFrames call of the buyer renderer goes through this module (ships with every skill): one pinned version,
// one place that decides which Chrome renders, and no network side effects (no telemetry, no update check, no skill
// install, no browser download). Adapted from the launch-film kit's lib/hf.mjs, which was verified the same way.
//
// Layout: in an installed skill this file is <skill>/engine/buyer/hf.mjs and npm ci puts HyperFrames in
// <skill>/node_modules; in the development repository the dependencies live next to this file (engine/buyer/node_modules).
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HF_VERSION = "0.8.164";
export const BUYER_DIR = dirname(fileURLToPath(import.meta.url));
/** The skill folder of an installed skill (two levels up); in the development repository this is its root. */
export const PACKAGE_ROOT = join(BUYER_DIR, "..", "..");

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

/** First existing file among <root>/<rel> for the package root and the engine folder. */
export function localFile(rel) {
  for (const root of [PACKAGE_ROOT, BUYER_DIR]) if (isFile(join(root, rel))) return join(root, rel);
  return null;
}

/** argv prefix for the pinned CLI: the installed dependency, else npx with the exact pin. */
export function hfCommand() {
  const bin = localFile(join("node_modules", ".bin", "hyperframes"));
  return bin ? [bin] : ["npx", "-y", `hyperframes@${HF_VERSION}`];
}

// ---------------------------------------------------------------- which Chrome
// Order: an explicit HyperFrames path (HYPERFRAMES_BROWSER_PATH, PRODUCER_HEADLESS_SHELL_PATH) → a Chrome Headless Shell
// already downloaded by HyperFrames (`hyperframes browser ensure`) or Puppeteer, newest first → CHROMIUM_PATH → a system
// Chrome / Chromium. Nothing is downloaded here, and every HyperFrames call pins the result through
// HYPERFRAMES_BROWSER_PATH, so the browser that is checked is the browser that renders.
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
const versionKey = (v) => (v.match(/\d+/g) ?? []).map(Number);
function newestFirst(a, b) {
  const x = versionKey(a);
  const y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
}

function cachedHeadlessShell() {
  const exe = HEADLESS_SHELL_EXE[`${process.platform}/${process.arch}`];
  if (!exe) return null;
  for (const base of [join(homedir(), ".cache/hyperframes/chrome/chrome-headless-shell"), join(homedir(), ".cache/puppeteer/chrome-headless-shell")]) {
    let versions = [];
    try {
      versions = readdirSync(base).sort(newestFirst);
    } catch {
      continue;
    }
    for (const v of versions) {
      const p = join(base, v, ...exe);
      if (isFile(p)) return p;
    }
  }
  return null;
}

function onPath(names) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) for (const n of names) if (dir && isFile(join(dir, n))) return join(dir, n);
  return null;
}

let browserCache;
/** { path, source } of the Chrome that renders. Throws when there is none. */
export function resolveBrowser() {
  if (browserCache) return browserCache;
  const fromEnv = (key) => {
    const p = process.env[key];
    if (!p) return null;
    if (!isFile(p)) throw new Error(`${key} points to a missing file: ${p}`);
    browserCache = { path: p, source: key };
    return browserCache;
  };
  for (const key of ["HYPERFRAMES_BROWSER_PATH", "PRODUCER_HEADLESS_SHELL_PATH"]) if (fromEnv(key)) return browserCache;
  const cached = cachedHeadlessShell();
  if (cached) return (browserCache = { path: cached, source: "headless shell cache" });
  if (fromEnv("CHROMIUM_PATH")) return browserCache;
  const sys = (SYSTEM_BROWSERS[process.platform] ?? []).find(isFile) ?? onPath(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]);
  if (sys) return (browserCache = { path: sys, source: "system" });
  throw new Error(
    "no Chrome or Chromium found: run `HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 node_modules/.bin/hyperframes browser ensure > browser-ensure.log 2>&1` once in the skill folder (downloads Chrome Headless Shell, about 93 MB; the redirect keeps its progress spinner out of your terminal or log), or install Google Chrome, or set CHROMIUM_PATH",
  );
}

/**
 * The page size the browser really gives a composition when HyperFrames opens it: HyperFrames launches a window of the
 * composition's size (`--window-size`) and captures the page inside it. Chrome Headless Shell gives the whole size; a
 * full desktop Chrome may keep room for a window frame (Chrome 156: 1920×993 for 1920×1080), and every rendered frame
 * then ends in a black band that no layout check sees. run.mjs checks this before rendering.
 * @returns {Promise<{ ok: boolean, size: [number, number], want: [number, number], browser: string, source: string }>}
 */
export async function renderViewport(width = 1920, height = 1080) {
  const { default: puppeteer } = await import("puppeteer-core");
  const { path, source } = resolveBrowser();
  const b = await puppeteer.launch({ executablePath: path, headless: true, defaultViewport: null, args: ["--no-sandbox", "--force-device-scale-factor=1", `--window-size=${width},${height}`] });
  try {
    const page = await b.newPage();
    await page.setContent("<html><body style='margin:0'></body></html>");
    const size = await page.evaluate(() => [innerWidth, innerHeight]);
    return { ok: size[0] === width && size[1] === height, size, want: [width, height], browser: path, source };
  } finally {
    await b.close();
  }
}

/** What to do about a browser that would crop the clip (see renderViewport). */
export const viewportAdvice = (v) =>
  `${v.browser} (${v.source}) gives the clip a ${v.size[0]}×${v.size[1]} page instead of ${v.want[0]}×${v.want[1]} when HyperFrames opens it: every frame would lose an edge to a black band. Run "HYPERFRAMES_NO_TELEMETRY=1 DO_NOT_TRACK=1 node_modules/.bin/hyperframes browser ensure > browser-ensure.log 2>&1" once inside the skill folder (it downloads Chrome Headless Shell, about 93 MB; the redirect keeps its progress spinner out of your terminal or log), or point HYPERFRAMES_BROWSER_PATH at a Chrome Headless Shell, then render again.`;

/**
 * Environment for every HyperFrames call: pinned browser, no telemetry, no update check, no skill install.
 * `browser: false` for commands that open no page (remove-background), so they run on a machine without Chrome.
 */
export function hfEnv(extra = {}, { browser = true } = {}) {
  return {
    ...process.env,
    ...(browser ? { HYPERFRAMES_BROWSER_PATH: resolveBrowser().path } : {}),
    HYPERFRAMES_SKIP_SKILLS: "1",
    HYPERFRAMES_NO_TELEMETRY: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_NO_AUTO_INSTALL: "1",
    DO_NOT_TRACK: "1",
    ...extra,
  };
}

/** Runs a HyperFrames subcommand. Returns { status, stdout, stderr } with ANSI codes stripped. */
export function hf(args, { cwd = PACKAGE_ROOT, inherit = false, env = {}, browser = true } = {}) {
  const [cmd, ...pre] = hfCommand();
  const r = spawnSync(cmd, [...pre, ...args], { cwd, encoding: "utf8", stdio: inherit ? "inherit" : "pipe", maxBuffer: 256 * 1024 * 1024, env: hfEnv(env, { browser }) });
  if (r.error) return { status: 127, stdout: "", stderr: String(r.error.message) };
  return { status: r.status, stdout: strip(r.stdout ?? ""), stderr: strip(r.stderr ?? "") };
}

export function hfVersion() {
  const [cmd, ...pre] = hfCommand();
  const env = { ...process.env, HYPERFRAMES_SKIP_SKILLS: "1", HYPERFRAMES_NO_TELEMETRY: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_NO_AUTO_INSTALL: "1", DO_NOT_TRACK: "1" };
  return strip(execFileSync(cmd, [...pre, "--version"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] })).trim();
}
