// Word tokenisation shared by build (HTML) and text-fit (measurement), so both see identical tokens.
import { isCJK } from "./faithfulness.mjs";

/**
 * Split a line into reveal tokens. Each token: { text, core } where `core` is the visible word
 * (trailing whitespace stripped). Latin: split on spaces, punctuation stays with its word.
 * CJK: Intl.Segmenter words; punctuation glues to the previous token (never starts a line/token).
 */
export function tokenize(text, lang = "en") {
  const cjk = isCJK(text);
  if (!cjk) {
    const parts = text.split(/(\s+)/).filter((p) => p.length);
    const out = [];
    for (const p of parts) {
      if (/^\s+$/.test(p)) { if (out.length) out.at(-1).text += p; continue; }
      out.push({ text: p, core: p });
    }
    return out;
  }
  const seg = new Intl.Segmenter(lang.startsWith("zh") ? "zh" : lang, { granularity: "word" });
  const out = [];
  let pendingLead = "";
  for (const { segment, isWordLike } of seg.segment(text)) {
    if (/^\s+$/.test(segment)) { if (out.length) out.at(-1).text += segment; continue; }
    if (!isWordLike) {
      // opening brackets/quotes attach to the next word; everything else to the previous one
      if (/^[（(「『“‘《〈【\[]+$/.test(segment)) { pendingLead += segment; continue; }
      if (out.length) { const t = out.at(-1); t.core = t.text.trimEnd() === t.text ? t.core + segment : t.core; t.text = t.text.trimEnd() === t.text ? t.text + segment : t.text + segment; continue; }
      pendingLead += segment; continue;
    }
    out.push({ text: pendingLead + segment, core: pendingLead + segment });
    pendingLead = "";
  }
  if (pendingLead && out.length) { out.at(-1).text += pendingLead; out.at(-1).core += pendingLead; }
  // Single CJK characters read badly on their own: glue them to a short next token (≤ 2 chars),
  // otherwise to the previous token. 下 + 一次 → 下一次，装 + 进口 + 袋 → 装进口袋.
  const hanLen = (t) => [...t.core].filter((c) => isCJK(c)).length;
  const merged = [];
  for (let i = 0; i < out.length; i++) {
    const t = { ...out[i] };
    if (isCJK(t.core) && hanLen(t) === 1) {
      const next = out[i + 1];
      if (next && isCJK(next.core) && hanLen(next) <= 2 && t.text === t.core) {
        out[i + 1] = { text: t.text + next.text, core: t.text + next.core };
        continue;
      }
      if (merged.length && merged.at(-1).text === merged.at(-1).core) { merged.at(-1).text += t.text; continue; }
    }
    merged.push(t);
  }
  for (const t of merged) t.core = t.text.trimEnd();
  return merged;
}

/**
 * The accent, exactly: per token, the character ranges of its core that lie inside an accent substring — `true` when the
 * whole core does, `false` when none of it does, else [[start, end], …] (offsets into token.core). "AI 编码与图片工作台"
 * with accent "图片工作台" colours 图片工作台, not the token 与图片 the segmenter made of 与 + 图片.
 */
export function accentParts(text, tokens, accents = []) {
  const ranges = [];
  for (const a of accents) { const i = a ? text.indexOf(a) : -1; if (i >= 0) ranges.push([i, i + a.length]); } // its first occurrence, as before
  let pos = 0;
  return tokens.map((t) => {
    const start = text.indexOf(t.core, pos);
    pos = start + t.text.length;
    if (start < 0 || !t.core.length) return false;
    const end = start + t.core.length;
    const parts = ranges.map(([a, b]) => [Math.max(a, start) - start, Math.min(b, end) - start]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    if (!parts.length) return false;
    const merged = [];
    for (const p of parts) { const last = merged.at(-1); if (last && p[0] <= last[1]) last[1] = Math.max(last[1], p[1]); else merged.push([...p]); }
    return merged.length === 1 && merged[0][0] === 0 && merged[0][1] === t.core.length ? true : merged;
  });
}

/** Which tokens are accent tokens: a token is accented if its core overlaps any accent substring. */
export function accentMask(text, tokens, accents = []) {
  const ranges = [];
  for (const a of accents) { let i = text.indexOf(a); if (i >= 0) ranges.push([i, i + a.length]); }
  let pos = 0;
  return tokens.map((t) => {
    const start = text.indexOf(t.core, pos);
    const end = start + t.core.length;
    pos = start + t.text.length;
    return ranges.some(([a, b]) => start < b && end > a);
  });
}

/** Character offset of each token in the original text. */
export function tokenOffsets(text, tokens) {
  let pos = 0;
  return tokens.map((t) => { const s = text.indexOf(t.core, pos); pos = s + t.text.length; return s; });
}

/**
 * Indices of the tokens that start a phrase: the first token and every token after one that ends a phrase
 * (. , ; : ! ? · — and the CJK forms). "IDE plugins. CLI tools. Scripts." → [0, 2, 4].
 */
export function phraseStarts(tokens) {
  if (!tokens.length) return [];
  const starts = [0];
  tokens.forEach((t, i) => { if (i < tokens.length - 1 && /[.,;:!?·—、。，；：！？]$/.test(t.core)) starts.push(i + 1); });
  return starts;
}
