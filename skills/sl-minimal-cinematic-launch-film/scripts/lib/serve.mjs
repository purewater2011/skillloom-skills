// Tiny static file server + a Playwright page that loads a built film with the HyperFrames runtime,
// so QA samples frames through the same seek path as the renderer (window.__player.renderSeek).
import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";
import { browserPath } from "./hf.mjs";
import { ROOT } from "./util.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp4": "video/mp4", ".flac": "audio/flac", ".json": "application/json" };
export const HF_RUNTIME = join(ROOT, "node_modules/hyperframes/dist/hyperframe.runtime.iife.js");

export function serve(dir) {
  const srv = http.createServer((req, res) => {
    if (req.url === "/favicon.ico") { res.writeHead(204); return res.end(); } // full Chrome asks for one; headless shell does not
    const rel = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const f = join(dir, rel);
    if (!f.startsWith(dir) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[extname(f).toLowerCase()] ?? "application/octet-stream", "access-control-allow-origin": "*" });
    createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })));
}

/** Open film/index.html with the HyperFrames runtime; returns { page, seek(t), close() }. */
export async function openFilm(filmDir, { scale = 1 } = {}) {
  const server = await serve(filmDir);
  const browser = await chromium.launch({ executablePath: browserPath(), headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
  await page.addScriptTag({ path: HF_RUNTIME });
  await page.waitForFunction(() => window.__renderReady === true, null, { timeout: 45000 });
  await page.evaluate(() => document.fonts.ready);
  return {
    page, consoleErrors,
    seek: async (t) => {
      await page.evaluate((tt) => window.__player.renderSeek(tt), t);
      // a <video> shows the frame it was sought to only once it has decoded it: wait for that (at most 2 s), so a
      // frame QA judges never has an empty b-roll behind its captions
      await page.waitForFunction(() => [...document.querySelectorAll("video")].every((v) => v.readyState >= 2 && !v.seeking), null, { timeout: 2000 }).catch(() => {});
    },
    close: async () => { await browser.close(); server.close(); },
  };
}
