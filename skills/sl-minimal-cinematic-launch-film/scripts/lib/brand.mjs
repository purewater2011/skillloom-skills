// Brand evidence for research.mjs, kept free of I/O so it can be unit-tested: the accent colour (what the page
// actually paints beats what its stylesheet declares), the product name (independent sources that agree), which
// files are logos and which are social banners, data: URIs and image sniffing, and the page's language (the one
// research captured and the others the site offers).

// ---------------------------------------------------------------- colours
/** "#rgb" / "#rrggbb" / "#rrggbbaa" / "rgb()" / "rgba()" (comma or space syntax) → [r, g, b, a] or null */
export function parseColor(s) {
  const t = String(s ?? "").trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(t);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return [...v, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(t);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (p, scale) => (p.endsWith("%") ? (parseFloat(p) / 100) * scale : parseFloat(p));
  const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255));
  const a = parts[3] != null ? num(parts[3], 1) : 1;
  return [r, g, b, a].every(Number.isFinite) ? [r, g, b, a] : null;
}

export const toHex = (c) => `#${c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
/** HSV saturation, 0..1 */
export const sat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
/** perceived lightness, 0..1 (the same weights research has always used for its thresholds) */
export const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
export const colorDistance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Saturated and mid-luminance: what can be an accent. Grey, near-white and near-black never can. */
export const accentable = (c) => !!c && sat(c) > 0.35 && lum(c) > 0.12 && lum(c) < 0.85;

/**
 * Every colour token in a CSS value such as a computed background-image gradient:
 * "linear-gradient(to right, rgb(20, 184, 166), oklch(0.6 0.1 185) 60%)" → ["rgb(20, 184, 166)", "oklch(0.6 0.1 185)"].
 * Self-contained: research also runs it inside the page.
 */
export function colorTokens(s) {
  const out = [];
  const re = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\)|#[0-9a-fA-F]{3,8}\b/g;
  for (const m of String(s || "").matchAll(re)) out.push(m[0]);
  return out;
}

/** CSS custom properties that belong to a framework or to focus / shadow plumbing, not to the brand. */
export function frameworkVar(name) {
  return /^--(?:tw|bs|chakra|mantine|radix|mui|el|ant|vp|docsearch|un|wp--preset|swiper|toastify|rdp|plyr|fa)-/i.test(name)
    || /ring|focus|outline|shadow|selection|scrollbar|placeholder|caret|highlight/i.test(name)
    || /^--color-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|grey|zinc|neutral|stone|black|white)(?:-\d+)?$/i.test(name);
}
/** brand / accent / primary in a variable's name make it stronger evidence among variables (still weak overall). */
export const varWeight = (name) => (/brand/i.test(name) ? 6 : /accent/i.test(name) ? 5 : /primary/i.test(name) ? 2 : 1);

/**
 * Accentable colours in a decoded screenshot (rgb24, w×h), as shares of the pixels outside `masks` (rects
 * [x, y, w, h] in the same pixel grid, e.g. photos and videos). Pixels are bucketed at 5 bits per channel, buckets
 * closer than `distance` are merged (largest first); a cluster is represented by its most frequent bucket.
 * @returns [{ hex, rgb, share }] largest first
 */
export function foldColours(buf, w, h, masks = [], { distance = 48, minShare = 0.002 } = {}) {
  const buckets = new Map();
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (masks.length && masks.some(([mx, my, mw, mh]) => x >= mx && x < mx + mw && y >= my && y < my + mh)) continue;
      total++;
      const i = (y * w + x) * 3;
      const c = [buf[i], buf[i + 1], buf[i + 2]];
      if (!accentable(c)) continue;
      const k = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
      const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++; e.r += c[0]; e.g += c[1]; e.b += c[2];
      buckets.set(k, e);
    }
  }
  if (!total) return [];
  const clusters = [];
  for (const e of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const rgb = [e.r / e.n, e.g / e.n, e.b / e.n];
    const hit = clusters.find((c) => colorDistance(c.seed, rgb) < distance);
    if (hit) hit.n += e.n;
    else clusters.push({ seed: rgb, n: e.n });
  }
  return clusters.map((c) => ({ hex: toHex(c.seed), rgb: c.seed.map(Math.round), share: c.n / total }))
    .filter((c) => c.share >= minShare).sort((a, b) => b.share - a.share).slice(0, 8);
}

// Rendered evidence and how much each kind counts. A CSS variable is not evidence that anything is painted with
// the colour (Tailwind's --tw-ring-color is on every Tailwind page), so it only breaks ties and only wins when
// nothing rendered is saturated at all.
export const ACCENT_KINDS = {
  cta: { weight: 0.35, label: "CTA button" },
  screenshot: { weight: 0.25, label: "fold screenshot" },
  theme: { weight: 0.2, label: "theme-color" },
  link: { weight: 0.12, label: "link text" },
  text: { weight: 0.08, label: "coloured text" },
  button: { weight: 0.05, label: "button below the fold" },
  var: { weight: 0, label: "css var" },
};

/**
 * Rank accent candidates.
 * @param evidence [{ rgb: [r, g, b], kind: keyof ACCENT_KINDS, weight > 0, label?: string, share?: number }]
 *   rgb of DOM evidence is exact (a computed colour); screenshot colours are approximations and only represent a
 *   cluster that has no DOM colour.
 * @returns [{ hex, where, count, score, sources, rendered }] best first; only accentable colours, close colours
 *   (RGB distance < `distance`) merged and represented by their most frequent exact hex.
 */
export function rankAccents(evidence, { distance = 48 } = {}) {
  const items = evidence.filter((e) => e && e.rgb && e.weight > 0 && ACCENT_KINDS[e.kind] && accentable(e.rgb));
  const totals = {};
  for (const e of items) totals[e.kind] = (totals[e.kind] ?? 0) + e.weight;
  const rendered = Object.keys(ACCENT_KINDS).filter((k) => k !== "var" && totals[k] > 0);
  const denom = rendered.reduce((s, k) => s + ACCENT_KINDS[k].weight, 0);
  const strength = (e) => (e.kind === "var" ? 0 : ACCENT_KINDS[e.kind].weight) * (e.weight / totals[e.kind]);
  // strongest rendered evidence seeds the clusters; variables join them or trail
  const order = [...items].sort((a, b) => (a.kind === "var") - (b.kind === "var") || strength(b) - strength(a) || b.weight - a.weight);
  const clusters = [];
  for (const e of order) {
    const c = clusters.find((x) => colorDistance(x.seed, e.rgb) < distance);
    if (c) c.items.push(e);
    else clusters.push({ seed: e.rgb, items: [e] });
  }
  const out = clusters.map((c) => {
    // a kind's evidence is shared out among its colours; the screenshot counts by area instead (3% of the fold or
    // more is full credit), so a speck of colour is not "the screenshot's colour" just because nothing else is saturated
    const share = (k) => (k === "screenshot"
      ? Math.min(1, c.items.filter((e) => e.kind === k).reduce((s, e) => s + (e.share ?? e.weight), 0) / 0.03)
      : c.items.filter((e) => e.kind === k).reduce((s, e) => s + e.weight, 0) / (totals[k] || 1));
    const isRendered = c.items.some((e) => e.kind !== "var");
    const renderedScore = denom ? rendered.reduce((s, k) => s + ACCENT_KINDS[k].weight * share(k), 0) / denom : 0;
    const score = isRendered ? 0.9 * renderedScore + 0.1 * share("var") : 0.1 * share("var");
    // representative: the exact (DOM) hex with the most evidence (a CTA's colour outweighs chip text in a darker
    // shade), then the one seen most often; screenshot colours only as a last resort
    const exact = new Map();
    for (const e of c.items.filter((x) => x.kind !== "screenshot")) {
      const h = toHex(e.rgb);
      const v = exact.get(h) ?? { n: 0, s: 0 };
      v.n += e.count ?? 1; v.s += strength(e) + (e.kind === "var" ? e.weight * 1e-6 : 0);
      exact.set(h, v);
    }
    const hex = [...exact.entries()].sort((a, b) => b[1].s - a[1].s || b[1].n - a[1].n)[0]?.[0] ?? toHex(c.seed);
    const sources = [];
    for (const k of Object.keys(ACCENT_KINDS)) {
      const of = c.items.filter((e) => e.kind === k);
      if (!of.length) continue;
      const labels = [...new Set(of.map((e) => e.label).filter(Boolean))];
      if (k === "screenshot") sources.push(`fold screenshot ${(of.reduce((s, e) => s + (e.share ?? 0), 0) * 100).toFixed(1)}%`);
      else if (k === "cta") { const n = new Set(of.map((e, i) => e.ref ?? `#${i}`)).size; sources.push(`CTA button${n > 1 ? `s ×${n}` : ""}${labels.length ? ` (${labels.slice(0, 3).join(", ")})` : ""}`); }
      else if (k === "var") sources.push(`css var ${labels.slice(0, 2).join(", ")} (weak)`);
      else if (k === "theme") sources.push("theme-color");
      else if (k === "button") sources.push(`${ACCENT_KINDS[k].label} ×${new Set(of.map((e, i) => e.ref ?? `#${i}`)).size}`);
      else sources.push(`${ACCENT_KINDS[k].label} ×${of.length}`);
    }
    return { hex, where: sources.slice(0, 2).join("; "), count: c.items.reduce((s, e) => s + (e.count ?? 1), 0), score: Math.round(score * 100) / 100, sources, rendered: isRendered };
  });
  return out.sort((a, b) => b.rendered - a.rendered || b.score - a.score || b.count - a.count);
}

// ---------------------------------------------------------------- product name
// Words a page title or a nav label carries that are never the product's name.
const GENERIC = new Set(["home", "homepage", "welcome", "index", "dashboard", "login", "signin", "signup", "register", "logout",
  "blog", "untitled", "app", "main", "start", "landing", "landingpage", "official", "officialsite", "officialwebsite", "website",
  "site", "page", "default", "document", "newtab", "loading", "reactapp", "viteapp", "vitereact", "vitereactts", "createnextapp",
  "pricing", "features", "about", "aboutus", "contact", "contactus", "docs", "documentation", "product", "products", "overview",
  "getstarted", "menu", "search", "english", "en", "logo", "brand",
  "首页", "主页", "欢迎", "登录", "注册", "官网", "官方网站", "网站", "首頁", "博客", "文档", "定价", "产品"]);

/** Lower-case letters and digits only (any script): "Relay-Box Pro" → "relayboxpro". */
export const normName = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const cleanName = (s) => String(s ?? "").replace(/\s+/g, " ").trim().replace(/^["'“”‘’«»(\[]+|["'“”‘’«»)\].,;!]+$/g, "").trim();
export const isGenericName = (s) => GENERIC.has(normName(s));

/** "Home - Relaybox | Docs" → ["Home", "Relaybox", "Docs"] (split on | – — : · • » and " - ") */
export function titleParts(s) {
  return String(s ?? "").split(/\s+-\s+|\s*[|–—·•»]\s*|:\s+/).map(cleanName).filter(Boolean);
}

/** The name in a footer line such as "© 2026 Relaybox. All rights reserved." → "Relaybox" */
export function copyrightName(line) {
  const m = /(?:©|\(c\)|copyright)\s*(?:©\s*)?(?:(?:19|20)\d{2}(?:\s*[-–—]\s*(?:19|20)?\d{2,4})?)?\s*,?\s*([^\n.,|·•©]{2,60}?)(?=\s*(?:[.,|·•]|all rights|inc\b|llc\b|ltd\b|gmbh\b|limited\b|corp\b|版权所有|保留所有权利|$))/i.exec(String(line ?? ""));
  const name = m ? cleanName(m[1]) : "";
  return /^(?:19|20)\d{2}$/.test(name) ? "" : name;
}

/** Registrable domain label: "www.relaybox.io" → "relaybox", "shop.example.co.uk" → "example", "me.github.io" → "me". */
export function registrableLabel(host) {
  const h = String(host ?? "").toLowerCase().replace(/^www\d?\./, "").replace(/\.$/, "");
  if (!h || h === "localhost" || /^[\d.]+$/.test(h) || h.includes(":")) return null;
  const parts = h.split(".");
  if (parts.length < 2) return null;
  const last2 = parts.slice(-2).join(".");
  const HOSTED = new Set(["github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "web.app", "firebaseapp.com", "herokuapp.com",
    "fly.dev", "onrender.com", "railway.app", "surge.sh", "glitch.me", "replit.app", "framer.website", "framer.app", "webflow.io",
    "notion.site", "carrd.co", "wixsite.com", "myshopify.com", "azurewebsites.net", "appspot.com", "deno.dev", "workers.dev"]);
  const secondLevel = /^(?:co|com|org|net|ac|gov|edu|ne|or|gob|nic|ltd|plc)$/;
  if (parts.length >= 3 && (HOSTED.has(last2) || (secondLevel.test(parts.at(-2)) && parts.at(-1).length === 2))) return parts.at(-3);
  return parts.at(-2);
}

// display preference when the same name comes from several places
const NAME_SOURCES = ["og:site_name", "application-name", "logo alt", "header text", "apple-mobile-web-app-title", "footer ©", "title", "og:title", "domain"];

/**
 * Rank product-name candidates. Each source contributes once; the score is the number of independent sources
 * that agree on a name (compared lower-case, letters and digits only) plus a bonus when it is the domain's label.
 * Generic words (Home, Welcome, Dashboard, 首页 …) never win; long taglines rank low.
 * @param s { site_name, application_name, apple_title, title, og_title, header_texts[], logo_labels[], footer[] }
 * @param domain registrable domain label (registrableLabel) or null
 * @returns { name, candidates: [{ name, sources }] (top 5), check } — check: not well supported (fewer than two
 *   agreeing sources and no domain match, a close runner-up, or nothing but the domain)
 */
export function rankNames(s = {}, domain = null) {
  const entries = [];
  const push = (text, source) => { const t = cleanName(text).slice(0, 80); if (t) entries.push({ display: t, key: normName(t), source }); };
  push(s.site_name, "og:site_name");
  push(s.application_name, "application-name");
  push(s.apple_title, "apple-mobile-web-app-title");
  for (const t of s.header_texts ?? []) push(t, "header text");
  for (const t of s.logo_labels ?? []) push(t, "logo alt");
  for (const p of titleParts(s.title)) push(p, "title");
  if (cleanName(s.og_title) !== cleanName(s.title)) for (const p of titleParts(s.og_title)) push(p, "og:title"); // the same string twice is one source
  for (const f of s.footer ?? []) push(copyrightName(f), "footer ©");
  const dom = domain ? normName(domain) : "";
  const groups = new Map();
  for (const e of entries) {
    if (!e.key || GENERIC.has(e.key) || e.key.length > 48 || /^\d+$/.test(e.key)) continue;
    const g = groups.get(e.key) ?? { key: e.key, displays: [], sources: new Set() };
    g.displays.push(e); g.sources.add(e.source);
    groups.set(e.key, g);
  }
  const domainMatch = (k) => (!dom ? 0 : k === dom ? 1 : k.length >= 4 && dom.length >= 4 && (dom.includes(k) || k.includes(dom)) ? 0.5 : 0);
  if (dom && ![...groups.keys()].some((k) => domainMatch(k) > 0)) groups.set(dom, { key: dom, displays: [{ display: domain, source: "domain" }], sources: new Set(["domain"]) });
  const scored = [...groups.values()].map((g) => {
    const display = pickDisplay(g.displays);
    const long = display.split(/\s+/).length > 4 || g.key.length > 24;
    const dm = domainMatch(g.key);
    const own = [...g.sources].filter((x) => x !== "domain").length;
    // the bare domain label is a fallback, below any name the page itself states
    const score = own ? own + 1.5 * dm - (long ? 0.75 : 0) : 0.75;
    const sources = NAME_SOURCES.filter((x) => g.sources.has(x) || (x === "domain" && dm === 1));
    return { name: display, key: g.key, sources, own, dm, score };
  }).sort((a, b) => b.score - a.score || a.key.length - b.key.length);
  const best = scored[0];
  if (!best) return { name: "", candidates: [], check: true };
  const second = scored[1];
  const check = (best.own < 2 && best.dm < 1) || best.own === 0 || (!!second && second.score >= best.score - 0.5);
  return { name: best.name, candidates: scored.slice(0, 5).map(({ name, sources }) => ({ name, sources })), check };
}

function pickDisplay(list) {
  const count = new Map();
  for (const e of list) count.set(e.display, (count.get(e.display) ?? 0) + 1);
  const rank = (d) => Math.min(...list.filter((e) => e.display === d).map((e) => NAME_SOURCES.indexOf(e.source)));
  // the most frequent spelling; a spelling with capitals beats an all-lower-case one (a domain label)
  return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || (/[A-Z]/.test(b) - /[A-Z]/.test(a)) || rank(a) - rank(b))[0];
}

// ---------------------------------------------------------------- logos and banners
/** Characters of text an SVG draws with <text> (a social banner carries a headline; a logo a short word at most). */
export function svgTextChars(svg) {
  let n = 0;
  for (const m of String(svg ?? "").matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)) n += m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().length;
  return n;
}

/** A wide, large image (a 1200×630 og:image) or an SVG carrying a lot of text is a banner, never a logo. */
export function isBanner({ w = 0, h = 0, kind = "", textChars = 0 } = {}) {
  return (w >= 600 && h >= 300 && w / h >= 1.5) || (kind === "svg" && textChars >= 20);
}

/**
 * Base score of a logo candidate before its visibility is measured.
 * origin: "home" (inside the home link), "header" (page header / top-left), "header-bg" (a CSS background in the
 * header), "manifest", "apple-touch-icon", "mask-icon", "icon" (<link rel=icon>).
 * A label (alt / aria-label / title) naming the product ranks a header logo higher; tiny raster favicons rank last.
 */
export function logoBaseScore({ origin, kind, w = 0, h = 0, labels = [] } = {}, product = "") {
  const key = normName(product);
  const named = !!key && labels.some((l) => { const k = normName(l); return k.length >= 3 && (k === key || k.includes(key) || key.includes(k)); });
  const small = Math.min(w || 0, h || 0) < 64;
  let s;
  switch (origin) {
    case "home": s = 0.9; break;
    case "header": s = 0.84; break;
    case "header-bg": s = 0.78; break;
    case "manifest": s = 0.72; break;
    case "apple-touch-icon": s = 0.7; break;
    case "mask-icon": s = 0.62; break;
    default: s = kind === "svg" ? 0.66 : small ? 0.3 : 0.6;
  }
  if (named && /^(home|header|header-bg)$/.test(origin)) s += 0.06;
  if (kind !== "svg" && small && origin !== "icon") s -= 0.1;
  return Math.round(Math.max(0, Math.min(1, s)) * 100) / 100;
}

// ---------------------------------------------------------------- data: URIs and file types
/** data:[mime][;params][;base64],payload → { mime, buf } (decoded locally, never fetched) or null */
export function decodeDataUri(uri) {
  const m = /^data:([^;,]*)((?:;[^;,=]+=[^;,]*)*)(;base64)?,([\s\S]*)$/i.exec(String(uri ?? ""));
  if (!m) return null;
  const mime = (m[1] || "text/plain").trim().toLowerCase();
  try {
    if (m[3]) return { mime, buf: Buffer.from(m[4].replace(/\s+/g, ""), "base64") };
    const bytes = m[4].split(/(%[0-9A-Fa-f]{2})/).map((p) => (/^%[0-9A-Fa-f]{2}$/.test(p) ? Buffer.from([parseInt(p.slice(1), 16)]) : Buffer.from(p, "utf8")));
    return { mime, buf: Buffer.concat(bytes) };
  } catch { return null; }
}

/** File type from the bytes: png, jpg, gif, webp, svg, ico, avif, bmp or null. */
export function sniffImage(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  if (buf.toString("ascii", 0, 3) === "GIF") return "gif";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return "ico";
  if (buf.length >= 12 && /^ftypavi[fs]$/.test(buf.toString("ascii", 4, 12))) return "avif";
  if (buf.toString("ascii", 0, 2) === "BM") return "bmp";
  const head = buf.toString("utf8", 0, Math.min(buf.length, 4096)).replace(/^﻿/, "");
  if (/<svg[\s>]/i.test(head) && /^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(head)) return "svg";
  return null;
}

const MIME_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico", "image/avif": "avif", "image/bmp": "bmp" };
export const typeFromMime = (mime) => MIME_TYPES[String(mime ?? "").split(";")[0].trim().toLowerCase()] ?? null;

/**
 * Whether an image file can carry transparency: SVG, PNG with an alpha channel or a tRNS chunk, WebP with its alpha
 * flag, GIF with a transparent colour. (A file that can is not always see-through; decode it to know.)
 */
export function canBeTransparent(buf, type) {
  if (!buf || buf.length < 16) return false;
  if (type === "svg") return true;
  if (type === "png") {
    if (buf[25] === 4 || buf[25] === 6) return true;
    for (let i = 8; i + 8 <= buf.length;) {
      const len = buf.readUInt32BE(i), t = buf.toString("ascii", i + 4, i + 8);
      if (t === "tRNS") return true;
      if (t === "IDAT" || t === "IEND") return false;
      i += 12 + len;
    }
    return false;
  }
  if (type === "webp" && buf.length >= 25) {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X") return !!(buf[20] & 0x10);
    if (chunk === "VP8L") return !!((buf.readUInt32LE(21) >>> 28) & 1);
    return false;
  }
  if (type === "gif") {
    for (let i = 13; i + 3 < Math.min(buf.length, 8192); i++) if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 4) return !!(buf[i + 3] & 1);
    return false;
  }
  return false;
}

// ---------------------------------------------------------------- language
// research captures a site in one language: a --locale, else the site's own (its <html lang>, or the dominant script
// of its text when the attribute is missing or contradicts the text). The others it offers come from hreflang
// alternates, language-switcher links and buttons, and the browser language (the start page loaded with a
// contrasting locale renders another language).

/** A BCP-47 tag tidied ("zh_cn" → "zh-CN", "EN" → "en", "zh-hans" → "zh-Hans"); "" when it is not a language tag. */
export function normLang(tag) {
  const parts = String(tag ?? "").trim().replace(/_/g, "-").split("-").filter(Boolean);
  if (!parts.length || !/^[a-z]{2,3}$/i.test(parts[0])) return "";
  const out = [parts[0].toLowerCase()];
  for (const p of parts.slice(1)) {
    if (/^[a-z]{4}$/i.test(p)) out.push(p[0].toUpperCase() + p.slice(1).toLowerCase());
    else if (/^(?:[a-z]{2}|\d{3})$/i.test(p)) out.push(p.toUpperCase());
    else break;
  }
  return out.join("-");
}

/** The language a tag names, for telling two apart: "zh-CN" and "zh" are one, "zh-TW" (Traditional) is another. */
export function langFamily(tag) {
  const t = normLang(tag);
  if (!t) return "";
  if (t.split("-")[0] === "zh") return /^zh-(?:Hant|TW|HK|MO)\b/.test(t) ? "zh-Hant" : "zh";
  return t.split("-")[0];
}

const LOCALES = { en: "en-US", zh: "zh-CN", "zh-Hant": "zh-TW", ja: "ja-JP", ko: "ko-KR", es: "es-ES", fr: "fr-FR", de: "de-DE", pt: "pt-BR",
  it: "it-IT", ru: "ru-RU", nl: "nl-NL", pl: "pl-PL", tr: "tr-TR", vi: "vi-VN", th: "th-TH", id: "id-ID", ar: "ar-SA", he: "he-IL", hi: "hi-IN",
  uk: "uk-UA", sv: "sv-SE", da: "da-DK", fi: "fi-FI", nb: "nb-NO", no: "nb-NO", cs: "cs-CZ", el: "el-GR", hu: "hu-HU", ro: "ro-RO", ms: "ms-MY" };
/** The browser locale for a language: "zh" → "zh-CN", "zh-Hant" → "zh-TW", "en" → "en-US", "pt-BR" stays; "" for none. */
export function localeFor(code) {
  const t = normLang(code);
  if (!t) return "";
  if (/^[a-z]{2,3}-(?:[A-Z]{2}|\d{3})$/.test(t)) return t;
  return LOCALES[langFamily(t)] ?? LOCALES[t.split("-")[0]] ?? t;
}

/** The Accept-Language header for a locale: "zh-CN" → "zh-CN,zh;q=0.9", "en" → "en". */
export function acceptLanguage(locale) {
  const t = normLang(locale) || "en-US";
  const base = t.split("-")[0];
  return base === t ? t : `${t},${base};q=0.9`;
}

// writing systems: CJK scripts count one unit per character, alphabets one per word
const SCRIPTS = [
  ["Han", /\p{Script=Han}/gu], ["Kana", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu], ["Hangul", /\p{Script=Hangul}/gu],
  ["Latin", /\p{Script=Latin}+/gu], ["Cyrillic", /\p{Script=Cyrillic}+/gu], ["Greek", /\p{Script=Greek}+/gu],
  ["Arabic", /\p{Script=Arabic}+/gu], ["Hebrew", /\p{Script=Hebrew}+/gu], ["Devanagari", /\p{Script=Devanagari}+/gu],
  ["Thai", /\p{Script=Thai}{1,4}/gu],
];
const SCRIPT_LANG = { Han: "zh", Kana: "ja", Hangul: "ko", Cyrillic: "ru", Greek: "el", Arabic: "ar", Hebrew: "he", Devanagari: "hi", Thai: "th" };
const LANG_SCRIPT = { zh: "Han", ja: "Kana", ko: "Hangul", ru: "Cyrillic", uk: "Cyrillic", bg: "Cyrillic", sr: "Cyrillic", mk: "Cyrillic",
  be: "Cyrillic", kk: "Cyrillic", el: "Greek", ar: "Arabic", fa: "Arabic", ur: "Arabic", he: "Hebrew", yi: "Hebrew", hi: "Devanagari",
  mr: "Devanagari", ne: "Devanagari", th: "Thai" };

/**
 * The script most of a text is written in: { script, share } — "Han", "Kana" (Japanese: kana among kanji), "Hangul",
 * "Latin", "Cyrillic" …; null when there is too little text to tell (fewer than 12 units).
 */
export function dominantScript(text) {
  const t = String(text ?? "");
  const n = Object.fromEntries(SCRIPTS.map(([s, re]) => [s, (t.match(re) ?? []).length]));
  if (n.Kana && n.Kana >= 0.1 * (n.Kana + n.Han)) { n.Kana += n.Han; n.Han = 0; } // Japanese writes kana between its kanji
  const total = Object.values(n).reduce((a, b) => a + b, 0);
  if (total < 12) return null;
  const [script, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return { script, share: Math.round((count / total) * 100) / 100 };
}

/**
 * The language a page was captured in: its <html lang> when the text agrees (or is too short to tell), else the
 * language of the text's dominant script ("zh" for Han, "ja" for kana …). Latin text without a fitting attribute
 * is "en" (the attribute cannot be trusted and the alphabet does not say which language it is).
 */
export function detectLanguage(htmlLang, text) {
  const h = normLang(htmlLang);
  const d = dominantScript(text);
  if (!d) return h || "en";
  const want = h ? LANG_SCRIPT[h.split("-")[0]] ?? "Latin" : null;
  if (want && (want === d.script || (want === "Kana" && d.script === "Han"))) return h;
  return d.script === "Latin" ? "en" : SCRIPT_LANG[d.script] ?? (h || "en");
}

// what a language switcher shows: endonyms, English and Chinese names, upper-case codes, flags
const LANG_NAMES = {
  zh: ["中文", "简体中文", "簡體中文", "中文简体", "中文（简体）", "中文(简体)", "简体", "简中", "汉语", "漢語", "华语", "中", "简", "chinese", "chinese (simplified)", "simplified chinese", "chinese simplified"],
  "zh-TW": ["繁體中文", "繁体中文", "中文（繁體）", "中文(繁體)", "正體中文", "繁體", "繁体", "繁中", "chinese (traditional)", "traditional chinese", "chinese traditional"],
  en: ["english", "英文", "英语", "英語", "eng"],
  ja: ["日本語", "japanese", "日文", "日语", "日語"],
  ko: ["한국어", "korean", "韩文", "韓文", "韩语", "韓語"],
  es: ["español", "espanol", "spanish"], fr: ["français", "francais", "french"], de: ["deutsch", "german"],
  pt: ["português", "portugues", "portuguese"], "pt-BR": ["português (brasil)", "português do brasil", "portuguese (brazil)"],
  it: ["italiano", "italian"], ru: ["русский", "russian"], nl: ["nederlands", "dutch"], pl: ["polski", "polish"],
  tr: ["türkçe", "turkce", "turkish"], vi: ["tiếng việt", "tieng viet", "vietnamese"], th: ["ไทย", "ภาษาไทย", "thai"],
  id: ["bahasa indonesia", "indonesian"], ms: ["bahasa melayu", "malay"], ar: ["العربية", "arabic"], he: ["עברית", "hebrew"],
  hi: ["हिन्दी", "hindi"], uk: ["українська", "ukrainian"], sv: ["svenska", "swedish"], da: ["dansk", "danish"], fi: ["suomi", "finnish"],
  nb: ["norsk", "norwegian"], cs: ["čeština", "czech"], el: ["ελληνικά", "greek"], hu: ["magyar", "hungarian"], ro: ["română", "romanian"],
};
const NAME_CODE = new Map(Object.entries(LANG_NAMES).flatMap(([code, names]) => names.map((n) => [n.normalize("NFC").toLowerCase(), code])));
// two-letter labels ("EN", "中 / EN"); IT and ID stay out: as a label they are as often words as languages
const BARE = { EN: "en", ZH: "zh", CN: "zh", TW: "zh-TW", HK: "zh-HK", JA: "ja", JP: "ja", KO: "ko", KR: "ko", ES: "es", FR: "fr", DE: "de",
  PT: "pt", BR: "pt-BR", RU: "ru", VI: "vi", VN: "vi", TH: "th", AR: "ar", TR: "tr", NL: "nl", PL: "pl", UA: "uk" };
const FLAGS = { CN: "zh", TW: "zh-TW", HK: "zh-HK", US: "en", GB: "en", AU: "en", CA: "en", JP: "ja", KR: "ko", ES: "es", MX: "es", FR: "fr",
  DE: "de", BR: "pt-BR", PT: "pt", IT: "it", RU: "ru", NL: "nl", PL: "pl", TR: "tr", VN: "vi", TH: "th", ID: "id", SA: "ar", IL: "he", IN: "hi",
  UA: "uk", SE: "sv", DK: "da", FI: "fi", NO: "nb", CZ: "cs", GR: "el", HU: "hu", RO: "ro", MY: "ms" };
const KNOWN = new Set([...Object.keys(LANG_NAMES).map((c) => c.split("-")[0]), "no"]);
const PATH_WORDS = new Set(["id", "no", "uk"]); // as the first segment of a path these are words more often than languages

/** The language one part of a switcher label names ("中文", "English (US)", "🇯🇵", "EN"), or "". */
function partLanguage(part, control) {
  let p = String(part ?? "").trim();
  let flag = "";
  const ri = /[\u{1F1E6}-\u{1F1FF}]{2}/u.exec(p);
  if (ri) {
    flag = FLAGS[[...ri[0]].map((ch) => String.fromCharCode(ch.codePointAt(0) - 0x1f1e6 + 65)).join("")] ?? "";
    p = p.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "").trim();
  }
  if (!p) return flag;
  const key = p.normalize("NFC").toLowerCase();
  const named = NAME_CODE.get(key) ?? NAME_CODE.get(key.replace(/\s*[(（][^)）]*[)）]$/, ""));
  if (named) return named;
  if (/^[A-Za-z]{2}$/.test(p) && (p === p.toUpperCase() || control || flag) && BARE[p.toUpperCase()]) return BARE[p.toUpperCase()];
  if (control && /^[a-z]{2}[-_][a-z]{2,4}$/i.test(p)) { const t = normLang(p); if (KNOWN.has(t.split("-")[0])) return t; }
  return flag;
}

/** The language a URL selects: a lang / locale / hl … query parameter, or a first path segment (/zh/, /en-us/). */
export function urlLanguage(href) {
  let u;
  try { u = new URL(href); } catch { return ""; }
  for (const k of ["lang", "locale", "hl", "language", "lng", "lc"]) {
    const t = normLang(u.searchParams.get(k));
    if (t && KNOWN.has(t.split("-")[0])) return t;
  }
  const seg = u.pathname.split("/").filter(Boolean)[0] ?? "";
  if (/^[a-z]{2}(?:[-_][a-z]{2,4})?$/i.test(seg) && !PATH_WORDS.has(seg.toLowerCase())) {
    const t = normLang(seg);
    if (t && KNOWN.has(t.split("-")[0])) return t;
  }
  return "";
}

/**
 * Languages a page's switcher offers: links, buttons and options whose label names a language ("中文", "English",
 * "🇯🇵 日本語", "EN", a "中 / EN" toggle), whose hreflang / lang attribute does, or whose URL selects one (/zh/, ?lang=zh).
 * @param cands [{ tag, text, aria, lang, hreflang, href, value }] as collected in the page
 * @returns [{ code, url?, label? }] (several per control for a toggle that names two)
 */
export function switcherLanguages(cands, pageUrl = "") {
  const out = [];
  let site = "";
  try { site = registrableLabel(new URL(pageUrl).hostname) ?? new URL(pageUrl).hostname; } catch { /* no page URL */ }
  for (const c of cands ?? []) {
    const text = String(c.text ?? "").replace(/\s+/g, " ").trim();
    const interactive = /^(a|button|option|li|span|div)$/.test(c.tag ?? "") || !c.tag;
    const attr = normLang(c.hreflang) || (interactive && text.length <= 30 ? normLang(c.lang) : "");
    const control = !!attr || /language|\blang\b|locale|语言|語言|言語|언어|idioma|langue|sprache/i.test(String(c.aria ?? ""));
    let url = "";
    if (c.href && !/^(?:javascript|mailto|tel):/i.test(c.href)) {
      try { const u = new URL(c.href, pageUrl || undefined); const own = registrableLabel(u.hostname) ?? u.hostname; if (/^https?:$/.test(u.protocol) && (!site || own === site)) url = u.href; } catch { /* not a URL */ }
    }
    const byUrl = url ? urlLanguage(url) : "";
    const parts = text && text.length <= 30 ? text.split(/\s*[/|·•,]\s*/).filter(Boolean) : [];
    const valued = c.tag === "option" && c.value ? partLanguage(c.value, true) : "";
    const named = [...new Set([...parts.map((p) => partLanguage(p, control || !!byUrl)), valued].filter(Boolean))];
    const label = text.slice(0, 30) || undefined;
    if (attr && named.length <= 1) out.push({ code: attr, ...(url ? { url } : {}), ...(label ? { label } : {}) });
    else if (named.length === 1) out.push({ code: named[0], ...(url ? { url } : {}), ...(label ? { label } : {}) });
    else if (named.length > 1) for (const [i, code] of named.entries()) out.push({ code, ...(parts[i] ? { label: parts[i] } : {}) });
    else if (byUrl && (control || text.split(/\s+/).length <= 3)) out.push({ code: byUrl, url, ...(label ? { label } : {}) });
  }
  return out;
}

/** hreflang alternates ([{ hreflang, href }]) → [{ code, url }] (x-default is not a language). */
export function hreflangLanguages(links) {
  return (links ?? []).map((l) => ({ code: normLang(l.hreflang), url: l.href })).filter((l) => l.code && l.url);
}

/**
 * The language list of research.json: the captured one first (current, via "html"), then one entry per other
 * language, from the most actionable source — the browser language (re-running with --locale renders it), an hreflang
 * alternate, a switcher control — with a URL or label taken from the others when the chosen one has none.
 * @param found [{ code, via: "browser"|"hreflang"|"switcher", url?, label? }]
 */
export function mergeLanguages(current, found = []) {
  const rank = { browser: 0, hreflang: 1, switcher: 2 };
  const out = [{ code: normLang(current) || "en", current: true, via: "html" }];
  for (const f of [...found].filter((x) => x && langFamily(x.code)).sort((a, b) => (rank[a.via] ?? 3) - (rank[b.via] ?? 3))) {
    const same = out.find((o) => langFamily(o.code) === langFamily(f.code));
    if (same) {
      if (!same.current && !same.url && f.url) same.url = f.url;
      if (!same.current && !same.label && f.label) same.label = f.label;
      continue;
    }
    out.push({ code: normLang(f.code), via: f.via, ...(f.url ? { url: f.url } : {}), ...(f.label ? { label: f.label } : {}) });
  }
  return out.slice(0, 12);
}
