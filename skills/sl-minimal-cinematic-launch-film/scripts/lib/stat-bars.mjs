// Bars of a stat card. A bar is only drawn when it means something: every value is a number in the same unit
// ("103", "45%", "$12", "1.2k"), so its length can be proportional to the value. Anything else draws no bars —
// bars never decorate, because a bar that contradicts its number is an invented fact.
// Shared by the plate_cards scene (drawing) and validate (reporting).

// value = optional currency prefix, number (thousands separators allowed), optional unit suffix
const VALUE_RE = /^([$€£¥]?)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s?(%|[kKmMbB]|ms|s|h|x|×|[A-Za-z]{2,5})?$/;
const SEPARATORS = /\s+[·•|]\s+|\s*[;；]\s*|,\s+|\s*·\s*|\s*•\s*|\s*｜\s*|、/;

/** "1,234.5k" → { n: 1234.5, unit: "k", prefix: "" } or null when it is not a plain number with an optional unit. */
export function parseStatValue(s) {
  const m = VALUE_RE.exec(String(s ?? "").trim());
  if (!m) return null;
  const n = Number(`${m[2].replace(/,/g, "")}${m[3] ? `.${m[3]}` : ""}`);
  return Number.isFinite(n) ? { n, prefix: m[1], unit: (m[4] ?? "").toLowerCase() } : null;
}

/**
 * "Docs 64 · Video 57" → [{ label: "Docs", value: "64" }, …]; null unless every segment is "<label> <value>" with a
 * distinct label. Deliberately strict, because the bars must not invent a comparison: value-first lists ("12 agents ·
 * 9 skills" count different things), years ("Founded 2019"), ranks and versions ("Top 10", "v2") and signed values
 * draw nothing — write card.bars for anything else.
 */
export function barsFromText(text) {
  const parts = String(text ?? "").trim().replace(/[.。]$/, "").split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 6) return null;
  const out = [];
  for (const p of parts) {
    // "Web 103", "网页 103", "网页103"
    const m = /^(\D*?[^\d\s$€£¥])\s*([$€£¥]?\d[\d,.]*\s?(?:%|[kKmMbB]|ms|s|h|x|×)?)$/.exec(p);
    if (!m) return null;
    const [label, value] = [m[1].trim(), m[2].trim()];
    if (/[-+−±#№]$/.test(label) || /\b(top|rank|no|nr|v|ver|version|step|phase|level|tier|series|gen|generation|since|founded|est|year|in)\.?$/i.test(label)) return null;
    if (/^(19|20)\d\d$/.test(value)) return null; // a year, not a quantity
    if (!parseStatValue(value)) return null;
    out.push({ label, value });
  }
  if (new Set(out.map((b) => b.label.toLowerCase())).size !== out.length) return null;
  return out;
}

/**
 * The bars a stat card draws.
 * @returns { bars: [{ label, value, n, frac }], from: "bars" | "text" | null, reason?: string }
 *   frac = value / largest value (0–1); bars is empty with a reason when nothing comparable was found.
 */
export function statBars(card) {
  const from = card?.bars?.length ? "bars" : "text";
  const list = from === "bars" ? card.bars : barsFromText(card?.text);
  if (!list) return { bars: [], from: null, reason: "text is not a list of \"<label> <number>\" items" };
  const parsed = list.map((b) => ({ ...b, v: parseStatValue(b.value) }));
  const bad = parsed.find((b) => !b.v);
  if (bad) return { bars: [], from: null, reason: `"${bad.value}" is not a number with an optional unit` };
  const units = new Set(parsed.map((b) => `${b.v.prefix}|${b.v.unit}`));
  if (units.size > 1) return { bars: [], from: null, reason: `values are not in one unit (${parsed.map((b) => b.value).join(", ")})` };
  const max = Math.max(...parsed.map((b) => b.v.n));
  if (!(max > 0)) return { bars: [], from: null, reason: "no value above zero" };
  return { bars: parsed.map((b) => ({ label: b.label, value: b.value, n: b.v.n, frac: b.v.n / max })), from };
}
