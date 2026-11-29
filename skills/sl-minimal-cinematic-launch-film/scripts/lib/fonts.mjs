// Fonts at build time: only the glyphs the film uses, as local woff2, so the renderer never waits on a
// multi-MB CJK font and never asks the network for one. Subsetting needs fontTools (`pyftsubset` with
// brotli); without it the full bundled fonts are copied instead — same look, bigger project folder.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ENGINE, sha256, sha256File } from "./util.mjs";

export const FONT_SOURCES = {
  latin: { family: "Inter", file: join(ENGINE, "fonts/Inter-Latin.woff2"), out: "inter" },
  cjk: { family: "Noto Sans SC", file: join(ENGINE, "fonts/NotoSansSC-GB2312.woff2"), out: "noto-sans-sc" },
};
export const FONT_STACK = `"Inter", "Noto Sans SC", sans-serif`;

// (+ the thin and en spaces statement puts around a circled word)
const BASE_CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~·—–…’‘“”•→✓\u2009\u2002";

let subsetter;
/** true when `pyftsubset` runs here (a broken Python shim counts as missing). */
export function canSubset() {
  if (subsetter === undefined) {
    try { execFileSync("pyftsubset", ["--help"], { stdio: "ignore", timeout: 20000 }); execFileSync("python3", ["-c", "import fontTools, brotli"], { stdio: "ignore", timeout: 20000 }); subsetter = true; }
    catch { subsetter = false; }
  }
  return subsetter;
}

/**
 * Fonts for `text` (+ ASCII) in <outDir>: subset woff2 when fontTools is available, else the full files.
 * Returns { css, files:[{family,path,name}], subset } — the CSS points at assets/fonts/<name>.
 */
export function subsetFonts(text, outDir) {
  mkdirSync(outDir, { recursive: true });
  const chars = [...new Set([...BASE_CHARS, ...text])].filter((c) => c !== "\n").sort().join("");
  const files = [];
  const faces = [];
  let subset = canSubset();
  for (const src of Object.values(FONT_SOURCES)) {
    let name, out;
    if (subset) {
      const textFile = join(outDir, `.chars-${src.out}.txt`);
      writeFileSync(textFile, chars);
      name = `${src.out}-${sha256(chars + src.file).slice(0, 10)}.woff2`;
      out = join(outDir, name);
      try {
        execFileSync("pyftsubset", [src.file, `--text-file=${textFile}`, "--layout-features=*", "--flavor=woff2", `--output-file=${out}`, "--no-hinting", "--desubroutinize"], { stdio: "pipe" });
      } catch { subset = false; }
    }
    if (!subset) {
      name = `${src.out}-full-${sha256File(src.file).slice(0, 10)}.woff2`;
      out = join(outDir, name);
      copyFileSync(src.file, out);
    }
    files.push({ family: src.family, path: out, name });
    faces.push(`@font-face{font-family:"${src.family}";src:url("assets/fonts/${name}") format("woff2");font-weight:100 900;font-style:normal;font-display:block}`);
  }
  return { css: faces.join("\n"), files, subset };
}
