// Provenance checks: numbers must be quoted verbatim from the cited copy;
// content words should be found in the cited copy (warn only).

export const STYLE_WHITELIST = [
  "Introducing", "Meet", "New", "One More Thing", "Introducing {product}",
  "全新", "认识", "隆重介绍", "还有一件事",
];

const NUMBER_RE = /\d+(?:[.,:/]\d+)*%?/g;
export const extractNumbers = (s) => (String(s ?? "").match(NUMBER_RE) ?? []);
export const hasDigit = (s) => /\d/.test(String(s ?? ""));

/** Every number token of `text` must appear verbatim in `sourceText`. Returns the missing ones. */
export function missingNumbers(text, sourceText) {
  const src = String(sourceText ?? "");
  return extractNumbers(text).filter((n) => !src.includes(n));
}

export function isStyleWord(text, product) {
  return STYLE_WHITELIST.some((w) => w.replace("{product}", product) === text);
}

const STOP = new Set(`a an the and or but nor so for of to in on at by with from into onto over under as is are was were be been being am
it its it's this that these those you your yours we our us they their them he she his her i me my mine
not no yes do does did done can could will would shall should may might must just than then there here
what which who whom whose when where why how all any each every some more most other such only own same very
also too up down out off again once about above below after before until while if because both few nor`.split(/\s+/));

const CJK_RE = /[㐀-鿿豈-﫿]/;
export const isCJK = (s) => CJK_RE.test(s);

/** Content words of a text: latin words (len >= 3, not stop words) and CJK segments of >= 2 chars. */
export function contentWords(text, lang = "en") {
  const out = [];
  const seg = new Intl.Segmenter(lang.startsWith("zh") ? "zh" : lang, { granularity: "word" });
  for (const { segment, isWordLike } of seg.segment(text)) {
    if (!isWordLike) continue;
    if (isCJK(segment)) {
      if ([...segment].length >= 2) out.push(segment);
    } else {
      const w = segment.toLowerCase().replace(/['’]s$/, "");
      if (w.length >= 3 && !STOP.has(w) && !/^\d/.test(w)) out.push(w);
    }
  }
  return out;
}

const stem = (w) => w.replace(/(ies)$/, "y").replace(/(es|s)$/, "");

/** Content words of `text` that do not occur in `sourceText` (case-insensitive, plural-tolerant). */
export function missingWords(text, sourceText, { lang = "en", exempt = [] } = {}) {
  const src = String(sourceText ?? "").toLowerCase();
  const ex = new Set(exempt.flatMap((e) => contentWords(e, lang)));
  return contentWords(text, lang).filter((w) => {
    if (ex.has(w)) return false;
    if (isCJK(w)) return !src.includes(w);
    return !(src.includes(w) || src.includes(stem(w)));
  });
}

// Keys whose string values never reach the screen as text (colours, asset refs, enums).
const NON_DISPLAY_KEYS = new Set(["color", "dot", "icon", "image", "from", "status", "done_at_beat"]);

/** All on-screen strings inside rebuilt component data (numeric arrays such as bars are skipped). */
export function collectStrings(v, out = [], key = "") {
  if (NON_DISPLAY_KEYS.has(key)) return out;
  if (typeof v === "string") { if (!/^#[0-9A-Fa-f]{3,8}$/.test(v) && !/^(research|media|builtin|user):/.test(v)) out.push(v); }
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, out, key));
  else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => collectStrings(x, out, k));
  return out;
}
