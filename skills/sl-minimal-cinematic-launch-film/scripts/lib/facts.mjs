// Numeric facts for the research summary: short, quotable numbers — prices, percentages, counts, numbers with a
// unit — each with the copy id it comes from. A long paragraph that merely contains a digit never appears whole
// (only its numeric phrase does), and a name that ends in a number ("Studio Max 4.6", "Image 2") is a name.

const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const SUFFIX = String.raw`(?:\s?[kKmMbB](?![A-Za-z]))`;
const CUR_PRE = String.raw`(?:US\$|[A-Z]{1,2}\$|[$€£¥₹₩₽₺₴₦฿]|\b(?:USD|EUR|GBP|CNY|RMB|JPY|INR|AUD|CAD|CHF)\s?)`;
const CUR_POST = String.raw`\s?(?:USD|EUR|GBP|CNY|RMB|JPY|元|美元|円|dollars?|euros?)(?![A-Za-z])`;
const PERIOD = String.raw`(?:\s*(?:\/|per\b|a\b)\s*(?:month|mo|year|yr|annum|week|day|hour|user|seat|member|editor|image|images|video|request|requests|call|credit|run|1M tokens|M tokens|million tokens|1K tokens|K tokens|tokens?|GB|license|project|site|team)(?![A-Za-z])|\s*\/\s*(?:月|年|次|张|人))?`;
const UNITS = String.raw`minutes?|mins?|seconds?|secs?|hours?|hrs?|days?|weeks?|months?|years?|ms|GB|MB|TB|KB|fps|px|K|times`;
// words after a number that make it a count ("319 results") are nouns; these are not
const NOT_NOUNS = new Set(["and", "or", "the", "for", "of", "to", "in", "on", "at", "by", "with", "from", "as", "is", "are", "was",
  "were", "be", "it", "its", "our", "your", "you", "we", "they", "this", "that", "these", "those", "than", "per", "vs", "via", "into",
  "out", "up", "off", "not", "no", "all", "can", "will", "has", "have", "had", "more", "less", "plus", "then", "also", "only"]);

const PATTERNS = [
  ["currency", new RegExp(String.raw`(?:${CUR_PRE}\s?(?:${NUM})${SUFFIX}?|(?<![\w.])(?:${NUM})${SUFFIX}?${CUR_POST})${PERIOD}`, "g")],
  ["percent", new RegExp(String.raw`(?<![\w.])[+\-−]?(?:${NUM})\s?%(?:\s(?:off|faster|cheaper|less|more|lower|higher|uptime|savings?|discount|accuracy))?`, "g")],
  ["other", new RegExp(String.raw`(?<![\w.])(?:${NUM})(?:[-\s]?(?:${UNITS})(?![A-Za-z])|\s?[x×](?![A-Za-z]))|\b24\/7\b|\b(?:16|9|4|3|21|1|2):(?:9|16|3|4|1|2)\b`, "g")],
  ["count", new RegExp(String.raw`(?<![\w.$€£¥-])(?:${NUM})${SUFFIX}?\+?\s(?:[a-z][a-z-]{2,})(?:\s[a-z][a-z-]{2,})?`, "g")],
];
export const FACT_ORDER = ["currency", "percent", "count", "other"];
const LABEL_COUNT = /^([A-Z][\w&+.'-]*(?:\s[A-Z][\w&+.'-]*){0,2})\s(\d{1,3}(?:,\d{3})+|\d{2,})(\+?)$/;
const BARE = new RegExp(String.raw`^[+\-−]?(?:${NUM})${SUFFIX}?\+?\s?%?$`);
const PERIOD_ITEM = /^(?:\/|per\b)\s*\S.{0,22}$/i;
const isLabel = (t) => { const s = String(t ?? "").trim(); return !!s && s.length <= 32 && !/\d/.test(s) && s.split(/\s+/).length <= 4; };

/** A number right after a capitalised word that is a version (has a decimal point) or a single digit names a thing. */
function namePart(text, index, numText) {
  const prev = /([A-Za-z][\w.-]*)\s*$/.exec(text.slice(0, index));
  if (!prev || !/^[A-Z]/.test(prev[1])) return false;
  const n = numText.replace(/,/g, "");
  return /\.\d/.test(n) || (+n < 10 && !/[kKmMbB+]/.test(numText));
}

function matchesIn(text) {
  const found = [];
  for (const [kind, re] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const phrase = m[0].trim();
      const start = m.index + (m[0].length - m[0].trimStart().length);
      const end = start + phrase.length;
      if (found.some((f) => start < f.end && end > f.start)) continue; // an earlier (stronger) kind has it
      const num = (/[\d,.]+/.exec(phrase) || [""])[0];
      if (kind === "count") {
        const words = phrase.slice(phrase.search(/\s[a-z]/) + 1).split(/\s+/);
        if (NOT_NOUNS.has(words[0])) continue;
        if (/^(?:19|20)\d{2}$/.test(num)) continue; // a year
        if (/\.\d/.test(num) && !/\d\s?[kKmMbB]/.test(phrase)) continue; // "the 5.6 line": a version, not a count
        if (namePart(text, start, num)) continue;
        if (words.length > 1 && NOT_NOUNS.has(words[1])) { found.push({ kind, start, end: start + phrase.length - words[1].length - 1 }); continue; }
      }
      if (kind === "other" && namePart(text, start, num)) continue;
      found.push({ kind, start, end });
    }
  }
  // "1K / 2K / 4K", "$9 to $29": neighbours of one kind joined by a separator are one phrase
  found.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const f of found) {
    const last = merged.at(-1);
    if (last && last.kind === f.kind && /^\s*(?:[/,&]|to|-|–|or|and)\s*$/.test(text.slice(last.end, f.start))) last.end = f.end;
    else merged.push({ ...f });
  }
  return merged.map((f) => ({ kind: f.kind, phrase: text.slice(f.start, f.end), start: f.start, end: f.end }));
}

/** Up to `words` words of context on each side of [start, end), verbatim, with … where the item goes on. */
function excerpt(text, start, end, words = 3) {
  const before = text.slice(0, start).split(/(\s+)/);
  const after = text.slice(end).split(/(\s+)/);
  const pre = before.slice(Math.max(0, before.length - words * 2)).join("").trimStart();
  const post = after.slice(0, words * 2).join("").trimEnd();
  return `${before.length > words * 2 ? "…" : ""}${pre}${text.slice(start, end)}${post}${after.length > words * 2 ? "…" : ""}`;
}

/**
 * @param copy research copy items [{ id, page, kind, text }]
 * @returns [{ id, kind, phrase, display, partial, next?: { id, text }, members?: [{ id, text }], also: [ids] }]
 *   currency first, then percentages, counts and numbers with units; within a kind, counts of a noun ("319 results")
 *   before runs of labelled counts ("Web 103", "Video 90" … one entry per run) and single-digit counts; visible copy
 *   before title/meta, then page order; one entry per phrase.
 */
export function numericFacts(copy, { max = 16, short = 60 } = {}) {
  const items = copy ?? [];
  const facts = [];
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    const text = String(c.text ?? "");
    if (!/\d/.test(text)) continue;
    const nextItem = items[i + 1] && items[i + 1].page === c.page ? items[i + 1] : null;
    const base = { id: c.id, page: c.page, visible: !/^(title|meta)$/.test(c.kind), order: i };
    let found = matchesIn(text);
    // a whole short item "Label 103" (a category count); a single digit or a version after a name stays a name
    const lc = LABEL_COUNT.exec(text);
    if (!found.length && lc && !/^(?:19|20)\d{2}$/.test(lc[2])) { facts.push({ ...base, kind: "count", phrase: text, display: text, partial: false, label: true }); continue; }
    // a bare number whose label is the next copy item ("10,000+" then "teams"), or a bare price whose unit is ("0.04"
    // then "/ image": the currency sign is often a separate one-character element)
    if (!found.length && BARE.test(text.trim())) {
      const t = text.trim();
      if (nextItem && PERIOD_ITEM.test(nextItem.text.trim()) && !t.endsWith("%")) { facts.push({ ...base, kind: "currency", phrase: t, display: t, partial: false, next: { id: nextItem.id, text: nextItem.text.trim() } }); continue; }
      // only stat-like numbers ("10,000+", "2M", "99.9%"): a plain "103" is as often the count of the label before it
      const kind = t.endsWith("%") ? "percent" : /[kKmMbB+]$|^\d{1,3}(?:,\d{3})+$/.test(t) ? "count" : null;
      if (kind && nextItem && isLabel(nextItem.text)) facts.push({ ...base, kind, phrase: t, display: t, partial: false, next: { id: nextItem.id, text: nextItem.text } });
      continue;
    }
    const whole = text.length <= short;
    for (const f of found.slice(0, whole ? 2 : 1)) { // a long item gives its first fact (the excerpt shows the rest)
      const fact = { ...base, kind: f.kind, phrase: f.phrase, display: whole ? text : excerpt(text, f.start, f.end), partial: !whole };
      if (f.kind === "count" && +(/[\d,.]+/.exec(f.phrase)?.[0] ?? "0").replace(/,/g, "") < 10 && !/[kKmMbB+]/.test(f.phrase)) fact.weak = true;
      // "$9.99" with its period in the next item ("/ month"); "99.9%" with its label ("uptime")
      if (f.kind === "currency" && f.phrase === text.trim() && nextItem && PERIOD_ITEM.test(nextItem.text.trim())) fact.next = { id: nextItem.id, text: nextItem.text.trim() };
      if (f.kind === "percent" && f.phrase === text.trim() && nextItem && isLabel(nextItem.text)) fact.next = { id: nextItem.id, text: nextItem.text.trim() };
      facts.push(fact);
    }
  }
  // runs of labelled counts on adjacent items (a filter list: "Web 103", "Slides 45" …) are one entry
  const merged = [];
  for (const f of facts) {
    const last = merged.at(-1);
    if (f.label && last?.label && last.page === f.page && f.order === last.lastOrder + 1) { last.members.push({ id: f.id, text: f.display }); last.lastOrder = f.order; continue; }
    merged.push(f.label ? { ...f, members: [{ id: f.id, text: f.display }], lastOrder: f.order } : f);
  }
  // "¥ 0.04 / image" and the bare "0.04" + "/ image" are one price: the form with its currency sign is kept
  const signed = (f) => (f.kind === "currency" && !/[^\d\s.,/]/.test(f.phrase.replace(/[kKmMbB]$/, "")) ? 1 : 0);
  const rank = (f) => (f.weak ? 3 : f.label ? 2 : signed(f));
  const byPhrase = new Map();
  for (const f of merged.sort((a, b) => FACT_ORDER.indexOf(a.kind) - FACT_ORDER.indexOf(b.kind) || rank(a) - rank(b) || b.visible - a.visible || a.order - b.order)) {
    const key = f.members ? f.members.map((m) => m.text).join("|").toLowerCase() : `${f.phrase}${f.next ? ` ${f.next.text}` : ""}`.toLowerCase().replace(/[$€£¥₹₩]|us\$/g, "").replace(/\s+/g, "");
    const seen = byPhrase.get(key);
    if (seen) { if (seen.also.length < 3 && seen.id !== f.id) seen.also.push(f.id); continue; }
    byPhrase.set(key, { id: f.id, kind: f.kind, phrase: f.phrase, display: f.display, partial: f.partial, ...(f.next ? { next: f.next } : {}), ...(f.members && f.members.length > 1 ? { members: f.members } : {}), also: [] });
  }
  return [...byPhrase.values()].slice(0, max);
}

/** One summary line: "- copy:150 $9.99 + copy:151 / month", "- copy:43 "…a 30% cheaper route…" (part of a longer item)" */
export function factLine(f) {
  const also = f.also?.length ? ` (also ${f.also.join(", ")})` : "";
  if (f.members) return `- ${f.members.slice(0, 6).map((m) => `${m.id} ${m.text}`).join(" · ")}${f.members.length > 6 ? ` · … ${f.members.length - 6} more` : ""}`;
  if (f.next) return `- ${f.id} ${f.display} + ${f.next.id} ${f.next.text}${also}`;
  return f.partial ? `- ${f.id} "${f.display}" (part of a longer item; quote only this part)${also}` : `- ${f.id} ${f.display}${also}`;
}
