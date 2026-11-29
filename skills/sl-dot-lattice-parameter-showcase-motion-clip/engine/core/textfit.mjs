// Text measuring for effects (engine core, ships with every skill). Widths come straight from a bundled font file
// (head, hhea, hmtx, cmap; glyf/loca for the ink extents of TrueType outlines), so an effect can size a line of text to
// its box while it builds — the same number for the marketplace preview and for the buyer's render, without a browser.
//
// Formats: .ttf/.otf, and WOFF 1 (zlib tables). WOFF2 is refused with a clear message: its glyf/loca tables are stored
// transformed and would have to be rebuilt — measure with the .ttf/.otf the .woff2 was made from.
// Two widths: measure() is the advance width (what the browser lays out: pen positions plus letter-spacing after every
// character); ink() is where the glyphs' outlines actually start and end (TrueType only; CFF outlines fall back to the
// advance box). Stretching a line so its letters span a target width wants the ink extent — side bearings and a slanted
// face's overhang make the two differ by a few per cent.
// Kerning and ligatures are not applied. Effects that need exact widths set `font-kerning: none` (and no ligatures) on
// the text; otherwise kerning in display caps tightens most pairs, so a measured line is a little wider than the browser
// draws it, and fit() keeps a small safety margin for the rare loosening pair.
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { inflateSync } from "node:zlib";

const cache = new Map();

/** The ctx.text an effect's build() receives: font paths relative to the skill folder, like s.font({ file }). */
export function textTools(skillDir) {
  const abs = (file) => (isAbsolute(file) ? file : join(skillDir, file));
  return {
    measure: (file, text, opts) => measure(abs(file), text, opts),
    ink: (file, text, opts) => ink(abs(file), text, opts),
    fit: (file, lines, opts) => fit(abs(file), lines, opts),
  };
}

/** Table directory of an sfnt or WOFF 1 file: tag → { dv, off } (WOFF tables are inflated into their own buffers). */
function readTables(file, buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const sig = dv.getUint32(0);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  const tables = {};
  if (sig === 0x774f4632) throw new Error(`${file}: WOFF2 is not read here (its glyf/loca tables are stored transformed); measure with the .ttf/.otf it was made from and ship that, or a subset of it`);
  if (sig === 0x774f4646) {
    const n = dv.getUint16(12);
    for (let i = 0; i < n; i++) {
      const o = 44 + 20 * i;
      const off = dv.getUint32(o + 4);
      const comp = dv.getUint32(o + 8);
      const orig = dv.getUint32(o + 12);
      const raw = buf.subarray(off, off + comp);
      const data = comp < orig ? inflateSync(raw) : raw;
      tables[tag(o)] = { dv: new DataView(data.buffer, data.byteOffset, data.byteLength), off: 0 };
    }
    return tables;
  }
  if (sig !== 0x00010000 && sig !== 0x4f54544f && sig !== 0x74727565) throw new Error(`${file}: not a TrueType/OpenType/WOFF font (collections are not supported)`);
  const n = dv.getUint16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + 16 * i;
    tables[tag(o)] = { dv, off: dv.getUint32(o + 8) };
  }
  return tables;
}

/**
 * Font metrics of a .ttf/.otf/.woff file: { unitsPerEm, advance(cp) → font units, has(cp), bounds(cp) → { xMin, xMax }
 * in font units or null (no outline, or CFF), outlines: "truetype" | "cff" }.
 */
export function fontMetrics(file) {
  if (cache.has(file)) return cache.get(file);
  const buf = readFileSync(file);
  const T = readTables(file, buf);
  for (const t of ["head", "hhea", "hmtx", "cmap"]) if (!T[t]) throw new Error(`${file}: no ${t} table`);
  const unitsPerEm = T.head.dv.getUint16(T.head.off + 18);
  const nHMetrics = T.hhea.dv.getUint16(T.hhea.off + 34);
  const advanceOf = (gid) => T.hmtx.dv.getUint16(T.hmtx.off + 4 * Math.min(gid, nHMetrics - 1));
  // glyph bounding boxes (TrueType): loca → glyf header (numberOfContours, xMin, yMin, xMax, yMax)
  const longLoca = T.head.dv.getInt16(T.head.off + 50) === 1;
  const boundsOf = (gid) => {
    if (!T.glyf || !T.loca) return null;
    const at = (i) => (longLoca ? T.loca.dv.getUint32(T.loca.off + 4 * i) : 2 * T.loca.dv.getUint16(T.loca.off + 2 * i));
    const a = at(gid);
    if (at(gid + 1) === a) return null; // no outline (a space)
    const o = T.glyf.off + a;
    return { xMin: T.glyf.dv.getInt16(o + 2), xMax: T.glyf.dv.getInt16(o + 6) };
  };
  const dv = T.cmap.dv;

  // cmap: prefer a full-Unicode format 12 subtable, else Unicode BMP format 4
  const cmap = T.cmap.off;
  let f4 = null;
  let f12 = null;
  for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
    const rec = cmap + 4 + 8 * i;
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const sub = cmap + dv.getUint32(rec + 4);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const format = dv.getUint16(sub);
    if (format === 12) f12 ??= sub;
    if (format === 4) f4 ??= sub;
  }
  if (f12 == null && f4 == null) throw new Error(`${file}: no Unicode cmap`);
  const glyph = (cp) => {
    if (f12 != null) {
      const groups = dv.getUint32(f12 + 12);
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = f12 + 16 + 12 * mid;
        const start = dv.getUint32(g);
        const end = dv.getUint32(g + 4);
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return dv.getUint32(g + 8) + (cp - start);
      }
      return 0;
    }
    if (cp > 0xffff) return 0;
    const segX2 = dv.getUint16(f4 + 6);
    const ends = f4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      if (cp > dv.getUint16(ends + 2 * s)) continue;
      const start = dv.getUint16(starts + 2 * s);
      if (cp < start) return 0;
      const delta = dv.getInt16(deltas + 2 * s);
      const ro = dv.getUint16(ranges + 2 * s);
      if (ro === 0) return (cp + delta) & 0xffff;
      const gid = dv.getUint16(ranges + 2 * s + ro + 2 * (cp - start));
      return gid === 0 ? 0 : (gid + delta) & 0xffff;
    }
    return 0;
  };
  const m = { file, unitsPerEm, outlines: T.glyf ? "truetype" : "cff", has: (cp) => glyph(cp) !== 0, advance: (cp) => advanceOf(glyph(cp)), bounds: (cp) => boundsOf(glyph(cp)) };
  cache.set(file, m);
  return m;
}

/**
 * Ink extent in px of one line at `size` px, relative to the start of the line box: { left, right, width, advance }.
 * `left` is where the first outline starts (negative when a glyph overhangs its box), `right` where the last ends.
 * CFF fonts (no glyf table) report the advance box.
 */
export function ink(file, text, { size, letterSpacing = 0, uppercase = false }) {
  const m = fontMetrics(file);
  const s = uppercase ? String(text).toUpperCase() : String(text);
  const k = size / m.unitsPerEm;
  let pen = 0;
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const b = m.outlines === "truetype" ? m.bounds(cp) : null;
    const adv = m.advance(cp) * k;
    if (b) {
      left = Math.min(left, pen + b.xMin * k);
      right = Math.max(right, pen + b.xMax * k);
    } else if (m.outlines !== "truetype") {
      left = Math.min(left, pen);
      right = Math.max(right, pen + adv);
    }
    pen += adv + letterSpacing * size;
  }
  if (!Number.isFinite(left)) return { left: 0, right: 0, width: 0, advance: pen };
  return { left, right, width: right - left, advance: pen };
}

/**
 * Width in px of one line at `size` px. `letterSpacing` in em is added after every character, as the browser does;
 * `uppercase` mirrors CSS text-transform: uppercase.
 */
export function measure(file, text, { size, letterSpacing = 0, uppercase = false }) {
  const m = fontMetrics(file);
  const s = uppercase ? String(text).toUpperCase() : String(text);
  let units = 0;
  let count = 0;
  for (const ch of s) {
    units += m.advance(ch.codePointAt(0));
    count++;
  }
  return (units / m.unitsPerEm) * size + count * letterSpacing * size;
}

/**
 * The largest whole-pixel font size ≤ `size` at which every line fits `maxWidth` (with a `margin` share kept free for
 * kerning the measure does not apply), and never below `minSize`. Returns { size, fits, widths } — fits is false when
 * even minSize overflows, so the effect (or run.mjs --production) can refuse the copy instead of clipping it.
 */
export function fit(file, lines, { size, maxWidth, minSize = Math.ceil(size * 0.4), letterSpacing = 0, uppercase = false, margin = 0.02 }) {
  const room = maxWidth * (1 - margin);
  const widest = Math.max(...lines.map((l) => measure(file, l, { size: 1, letterSpacing, uppercase })), 1e-9);
  const best = Math.floor(Math.min(size, room / widest));
  const chosen = Math.max(minSize, best);
  return { size: chosen, fits: best >= minSize, widths: lines.map((l) => Number(measure(file, l, { size: chosen, letterSpacing, uppercase }).toFixed(1))) };
}
