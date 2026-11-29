#!/usr/bin/env node
// How much of the title the presenter hides (ships with every skill: run.mjs reports it before rendering and, when the
// effect declares meta.occlusion, gates on it; the development QA runs it on bundled examples with stricter numbers).
//
// At every section hold where a title layer and a presenter cut-out are both on screen:
//   - the title's glyph mask: the composed page draws its title layers alone, at the hold time, on a transparent page
//     (the browser that renders the clip; nothing else on the page is shown), so the mask is exactly the drawn glyphs;
//   - the cut-out's alpha: the source frame the buyer's render shows at that moment (HyperFrames shows frame
//     in·fps + (t − start)·fps of the cut-out), decoded with ffmpeg and mapped through the presenter's place rectangle;
//   - share = Σ glyph·alpha / Σ glyph (alpha-weighted glyph area), and per letter / per word the share left visible.
// The reference title takeover hides 24.5 % of its glyph area, with the first word whole and single letters fully gone.
//
// meta.occlusion (optional, in the effect): { sections: ["<id>", …] (default: every hold with title and presenter),
//   buyer: [min, max] (default [0.05, 0.45]), example: [min, max] (default [0.15, 0.35]), firstWordVisible: 0.99,
//   letterHidden: 0.9 }. run.mjs gates with the buyer range (warnings; --production fails); --mode example adds the
//   example range, the first word and the most-hidden letter.
//
// CLI: node engine/buyer/occlusion.mjs <buildDir> [--mode buyer|example] [--json]   (buildDir = run.mjs's <project>/build)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveBrowser } from "./hf.mjs";
import { alphaDecoderArgs, probeVideo } from "./media.mjs";

export const DEFAULTS = Object.freeze({ buyer: [0.05, 0.45], example: [0.15, 0.35], firstWordVisible: 0.99, letterHidden: 0.9 });

/** Alpha (0–255) of source frame `n` of a transparent video (the last frame when n is past the end). */
function alphaFrame(file, n) {
  const m = probeVideo(file);
  const total = m.frames ?? Math.round(m.duration * m.fps);
  const k = Math.max(0, Math.min(n, total - 1));
  const buf = execFileSync("ffmpeg", ["-v", "error", ...alphaDecoderArgs(m), "-i", file, "-vf", `select=eq(n\\,${k}),alphaextract`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 28 });
  if (buf.length !== m.width * m.height) throw new Error(`${file}: could not decode the alpha of frame ${k}`);
  return { a: buf, w: m.width, h: m.height, frame: k };
}

const rgbaOf = (png) => execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { input: png, maxBuffer: 1 << 28 });

/** The title layers alone at each time: glyph alpha (canvas px) and one box per drawn character. */
async function titleMasks(buildDir, W, H, times) {
  const { default: puppeteer } = await import("puppeteer-core");
  const b = await puppeteer.launch({ executablePath: resolveBrowser().path, headless: true, defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, args: ["--no-sandbox", "--force-device-scale-factor=1", "--allow-file-access-from-files", `--window-size=${W},${H}`] });
  try {
    const page = await b.newPage();
    await page.goto(pathToFileURL(join(buildDir, "index.html")).href, { waitUntil: "load" });
    await page.addStyleTag({ content: "html, body, #rv-stage { background: transparent !important; } .rv-layer:not(.rv-title) { visibility: hidden !important; } video { display: none !important; }" });
    await page.evaluate(() => document.fonts.ready);
    const out = [];
    for (const t of times) {
      await page.evaluate((ms) => {
        for (const a of document.getAnimations()) {
          a.pause();
          a.currentTime = ms;
        }
        return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, t * 1000);
      const png = await page.screenshot({ type: "png", omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } });
      const letters = await page.evaluate(() => {
        const res = [];
        let word = 0;
        let inWord = false;
        for (const layer of document.querySelectorAll(".rv-layer.rv-title")) {
          const upper = (el) => getComputedStyle(el).textTransform === "uppercase";
          const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent;
            const up = node.parentElement && upper(node.parentElement);
            for (let i = 0; i < text.length; i++) {
              const ch = text[i];
              if (/\s/.test(ch)) {
                if (inWord) word++;
                inWord = false;
                continue;
              }
              const r = document.createRange();
              r.setStart(node, i);
              r.setEnd(node, i + 1);
              const q = r.getBoundingClientRect();
              if (q.width > 0 && q.height > 0) {
                res.push({ ch: up ? ch.toUpperCase() : ch, word, x: q.left, y: q.top, w: q.width, h: q.height });
                inWord = true;
              }
            }
            if (inWord) word++;
            inWord = false;
          }
        }
        return res;
      });
      out.push({ t, glyph: rgbaOf(png), letters });
    }
    return out;
  } finally {
    await b.close();
  }
}

/**
 * @param {object} o
 * @param {string} o.buildDir  the composed HyperFrames project (index.html, compose.json)
 * @param {object} [o.meta]    the effect's meta (for meta.occlusion)
 * @returns {Promise<{ holds: object[], share: number|null, ranges: object }>}
 */
export async function measureOcclusion({ buildDir, meta = {} }) {
  const c = JSON.parse(readFileSync(join(buildDir, "compose.json"), "utf8"));
  const { w: W, h: H } = c.canvas;
  const fps = c.fps ?? 30;
  const cfg = { ...DEFAULTS, ...(meta.occlusion ?? {}) };
  const cut = Object.entries(c.presenters ?? {}).filter(([, p]) => p.role !== "footage" && p.video);
  const titleIds = new Set((c.layers ?? []).filter((l) => l.kind === "title").map((l) => l.id));
  const titled = (s) => s.visible == null || (s.visible ?? []).some((id) => titleIds.has(id));
  const holds = c.sections
    .filter((s) => (cfg.sections ? cfg.sections.includes(s.id) : true))
    .map((s) => ({ section: s.id, t: s.hold.t, frame: s.hold.f1, presenters: cut.filter(([id]) => (s.visible ?? [id]).includes(id)) }))
    .filter((h) => h.presenters.length && (cfg.sections || titled(c.sections.find((s) => s.id === h.section))));
  if (!holds.length) return { holds: [], share: null, ranges: cfg };
  const masks = await titleMasks(buildDir, W, H, holds.map((h) => h.t));
  const out = [];
  holds.forEach((h, hi) => {
    const { glyph, letters } = masks[hi];
    // presenter alpha over the canvas: 1 − Π(1 − α_i) of the cut-outs on screen
    const srcs = h.presenters.map(([id, p]) => {
      const v = p.video;
      const local = Math.floor((h.frame / fps - (v.start ?? 0)) * v.fps + 1e-9);
      const n = Math.round((v.in ?? 0) * v.fps) + Math.max(0, local);
      return { id, place: p.place, ...alphaFrame(v.file, n) };
    });
    const alphaAt = (X, Y) => {
      let keep = 1;
      for (const s of srcs) {
        const u = ((X + 0.5 - s.place.x) * s.w) / s.place.w - 0.5;
        const v = ((Y + 0.5 - s.place.y) * s.h) / s.place.h - 0.5;
        if (u < -0.5 || v < -0.5 || u > s.w - 0.5 || v > s.h - 0.5) continue;
        const x0 = Math.max(0, Math.min(s.w - 1, Math.floor(u)));
        const y0 = Math.max(0, Math.min(s.h - 1, Math.floor(v)));
        const x1 = Math.min(s.w - 1, x0 + 1);
        const y1 = Math.min(s.h - 1, y0 + 1);
        const fx = Math.max(0, Math.min(1, u - x0));
        const fy = Math.max(0, Math.min(1, v - y0));
        const a = s.a[y0 * s.w + x0] * (1 - fx) * (1 - fy) + s.a[y0 * s.w + x1] * fx * (1 - fy) + s.a[y1 * s.w + x0] * (1 - fx) * fy + s.a[y1 * s.w + x1] * fx * fy;
        keep *= 1 - a / 255;
      }
      return 1 - keep;
    };
    let gSum = 0;
    let hidden = 0;
    const per = letters.map(() => ({ g: 0, hid: 0 }));
    for (let Y = 0; Y < H; Y++)
      for (let X = 0; X < W; X++) {
        const g = glyph[(Y * W + X) * 4 + 3] / 255;
        if (g < 0.03) continue;
        const a = alphaAt(X, Y);
        gSum += g;
        hidden += g * a;
        // the letter whose box holds the pixel (the nearest box for slanted overhangs)
        let best = -1;
        let bestD = Number.POSITIVE_INFINITY;
        letters.forEach((L, i) => {
          const dx = X < L.x ? L.x - X : X > L.x + L.w ? X - L.x - L.w : 0;
          const dy = Y < L.y ? L.y - Y : Y > L.y + L.h ? Y - L.y - L.h : 0;
          const d = dx + dy * 4 + Math.abs(X - (L.x + L.w / 2)) * 1e-3;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        });
        if (best >= 0) {
          per[best].g += g;
          per[best].hid += g * a;
        }
      }
    const r4 = (v) => Number(v.toFixed(4));
    const lettersOut = letters.map((L, i) => ({ ch: L.ch, word: L.word, box: [L.x, L.y, L.w, L.h].map((v) => Math.round(v)), visible: per[i].g ? r4(1 - per[i].hid / per[i].g) : null }));
    const words = [];
    for (const L of lettersOut) {
      if (!words[L.word]) words[L.word] = { text: "", g: 0, hid: 0 };
      words[L.word].text += L.ch;
    }
    letters.forEach((L, i) => {
      words[L.word].g += per[i].g;
      words[L.word].hid += per[i].hid;
    });
    out.push({
      section: h.section,
      t: h.t,
      frame: h.frame,
      presenters: srcs.map((s) => ({ id: s.id, sourceFrame: s.frame })),
      glyphPx: Math.round(gSum),
      share: gSum ? r4(hidden / gSum) : null,
      words: words.filter(Boolean).map((w) => ({ text: w.text, visible: w.g ? r4(1 - w.hid / w.g) : null })),
      letters: lettersOut,
      mostHidden: lettersOut.reduce((m, L) => (L.visible != null && (m == null || L.visible < m.visible) ? L : m), null),
    });
  });
  const shares = out.map((h) => h.share).filter((v) => v != null);
  return { holds: out, share: shares.length ? Math.max(...shares) : null, ranges: cfg };
}

/**
 * Warnings for a measurement: `mode` "buyer" checks the share against the buyer range; "example" also checks the
 * example range, that the first word stays whole and that some letter is nearly all hidden.
 */
export function occlusionProblems(result, { mode = "buyer" } = {}) {
  const cfg = result.ranges;
  const problems = [];
  for (const h of result.holds) {
    if (h.share == null) continue;
    const pct = (v) => `${(100 * v).toFixed(1)} %`;
    const [lo, hi] = mode === "example" ? cfg.example : cfg.buyer;
    if (h.share < lo) problems.push(`${h.section} (${h.t} s): the presenter hides ${pct(h.share)} of the title, under ${pct(lo)} — the head barely touches it: raise presenter.scale, move presenter.anchor, or use footage where the head is higher`);
    if (h.share > hi) problems.push(`${h.section} (${h.t} s): the presenter hides ${pct(h.share)} of the title, over ${pct(hi)} — it will be hard to read: lower presenter.scale, move presenter.anchor, or shorten the title`);
    if (mode === "example") {
      const first = h.words[0];
      if (first && first.visible != null && first.visible < cfg.firstWordVisible) problems.push(`${h.section}: the first word "${first.text}" is only ${pct(first.visible)} visible (want ≥ ${pct(cfg.firstWordVisible)})`);
      if (h.mostHidden && 1 - h.mostHidden.visible < cfg.letterHidden) problems.push(`${h.section}: no letter is ${pct(cfg.letterHidden)} hidden (the most hidden, "${h.mostHidden.ch}", is ${pct(1 - h.mostHidden.visible)})`);
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const argv = process.argv.slice(2);
  const buildDir = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--mode");
  const mode = argv.includes("--mode") ? argv[argv.indexOf("--mode") + 1] : "buyer";
  if (!buildDir || !existsSync(join(buildDir, "compose.json"))) {
    console.error("usage: occlusion.mjs <buildDir (with compose.json)> [--mode buyer|example] [--json]");
    process.exit(2);
  }
  const occ = JSON.parse(readFileSync(join(buildDir, "compose.json"), "utf8")).occlusion ?? null;
  const r = await measureOcclusion({ buildDir: resolve(buildDir), meta: occ ? { occlusion: occ } : {} });
  const problems = occlusionProblems(r, { mode });
  if (argv.includes("--json")) console.log(JSON.stringify({ ...r, mode, problems }, null, 2));
  else {
    for (const h of r.holds) console.log(`${h.section} ${h.t}s: hidden ${(100 * h.share).toFixed(1)} % of the title; words ${h.words.map((w) => `${w.text} ${(100 * w.visible).toFixed(0)}%`).join(", ")}; letters ${h.letters.map((L) => `${L.ch}${(100 * L.visible).toFixed(0)}`).join(" ")}`);
    for (const p of problems) console.log(`  ! ${p}`);
  }
  process.exit(problems.length ? 1 : 0);
}
