// Build-time text measurement: the same Chrome, the same subset fonts and the same text settings (kerning,
// geometricPrecision, no CJK punctuation trimming — engine/base.css) the renderer uses, so word positions and widths written into the HTML match
// what gets rendered. The scenes must also render each line in the size and weight it was measured with; lineHTML
// enforces that, and qa --stage layout compares every rendered word with its measured width.
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { browserPath } from "./hf.mjs";
import { FONT_STACK } from "./fonts.mjs";

/**
 * @param items [{ key, tokens:[{text, core, img?:{w,h}}], size, weight, lineHeight?, letterSpacing?, chars? }]
 * @param fontFiles [{ family, path }]
 * @returns Map key → { width, height, baseline, size, weight, tokens:[{x, w, wFull}], chars?: number[], blankL, blankR }
 *   blankL / blankR: the empty part of a full-width punctuation mark that starts / ends the line (CSS px), so a centred
 *   line can be centred on what it draws
 *   x / w are in CSS px from the line's left edge; w is the token core (no trailing space). size / weight echo the
 *   font the line was measured with: the scenes must render it with exactly that font (lineHTML enforces it), or the
 *   words written at these positions overlap and the spaces between them disappear.
 */
export async function measure(items, fontFiles) {
  const dir = mkdtempSync(join(tmpdir(), "lf-fit-"));
  const faces = fontFiles.map((f) => `@font-face{font-family:"${f.family}";src:url("${pathToFileURL(f.path).href}") format("woff2");font-weight:100 900;font-display:block}`).join("\n");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${faces}
    body{margin:0;font-family:${FONT_STACK};font-feature-settings:"kern" 1;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision;text-spacing-trim:space-all}
    .line{position:absolute;left:0;top:0;white-space:pre;display:block}
    .tok{display:inline} .img{display:inline-block;vertical-align:baseline}
    .probe{display:inline-block;width:0;height:0;vertical-align:baseline}
  </style></head><body></body></html>`;
  const file = join(dir, "measure.html");
  writeFileSync(file, html);
  const browser = await chromium.launch({ executablePath: browserPath(), headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 4000, height: 2000 } });
    await page.goto(pathToFileURL(file).href);
    const results = await page.evaluate(async ({ items, families }) => {
      const loads = [];
      for (const fam of families) for (const w of [400, 500, 600]) loads.push(document.fonts.load(`${w} 64px "${fam}"`, "Aa汉字"));
      await Promise.all(loads);
      await document.fonts.ready;
      const missing = families.filter((f) => !document.fonts.check(`400 64px "${f}"`));
      if (missing.length) throw new Error(`fonts failed to load: ${missing.join(", ")}`);
      const out = {};
      for (const it of items) {
        const line = document.createElement("div");
        line.className = "line";
        line.style.fontSize = `${it.size}px`;
        line.style.fontWeight = String(it.weight ?? 400);
        line.style.lineHeight = String(it.lineHeight ?? 1.2);
        if (it.letterSpacing) line.style.letterSpacing = it.letterSpacing;
        const spans = it.tokens.map((t) => {
          const outer = document.createElement("span");
          outer.className = "tok";
          const core = document.createElement("span");
          if (t.img) {
            core.className = "img";
            core.style.width = `${(t.img.w / t.img.h) * 0.9}em`;
            core.style.height = "0.9em";
          } else core.textContent = t.core;
          outer.appendChild(core);
          if (t.text.length > t.core.length && !t.img) outer.appendChild(document.createTextNode(t.text.slice(t.core.length)));
          if (t.img && t.text.length > t.core.length) outer.appendChild(document.createTextNode(" "));
          line.appendChild(outer);
          return { outer, core };
        });
        const probe = document.createElement("span");
        probe.className = "probe";
        line.appendChild(probe);
        document.body.appendChild(line);
        const L = line.getBoundingClientRect();
        const toks = spans.map(({ outer, core }) => {
          const r = core.getBoundingClientRect();
          const o = outer.getBoundingClientRect();
          return { x: r.left - L.left, w: r.width, wFull: o.width };
        });
        let chars;
        if (it.chars) {
          chars = [];
          const range = document.createRange();
          for (const { core } of spans) {
            const node = core.firstChild;
            if (!node) continue;
            for (let i = 0; i <= node.length; i++) {
              range.setStart(node, i); range.setEnd(node, i);
              const rr = range.getBoundingClientRect();
              chars.push(rr.left - L.left);
            }
          }
        }
        const last = toks.at(-1);
        // full-width punctuation at either end of the line draws in one half of its box (，。 on the left, 「（ on the
        // right): the empty half, measured on the glyph, is left out when the line is centred
        const txt = it.tokens.filter((t) => !t.img).map((t) => t.text).join("").trim();
        const g = (out.__g ??= document.createElement("canvas").getContext("2d"));
        g.font = `${it.weight ?? 400} ${it.size}px ${getComputedStyle(line).fontFamily}`;
        const a = [...txt][0] ?? "", z = [...txt].at(-1) ?? "";
        let blankL = 0, blankR = 0;
        if (/[（「『《〈【〔［｛]/.test(a) && !it.tokens[0]?.img) blankL = Math.max(0, -g.measureText(a).actualBoundingBoxLeft);
        if (/[，。、；：！？）」』》〉】〕］｝]/.test(z) && !it.tokens.at(-1)?.img) { const m = g.measureText(z); blankR = Math.max(0, m.width - m.actualBoundingBoxRight); }
        out[it.key] = { width: last ? last.x + last.w : 0, height: L.height, baseline: probe.getBoundingClientRect().top - L.top, size: it.size, weight: it.weight ?? 400, tokens: toks, chars, blankL, blankR };
        line.remove();
      }
      delete out.__g;
      return out;
    }, { items, families: [...new Set(fontFiles.map((f) => f.family))] });
    return new Map(Object.entries(results));
  } finally {
    await browser.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
