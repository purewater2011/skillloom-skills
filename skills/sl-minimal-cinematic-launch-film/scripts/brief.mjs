#!/usr/bin/env node
// brief.mjs <brief.md> --out <filmDir>/research — turn a written product brief into research.json, for products
// without a website to crawl (or when the site blocks research.mjs). The film then cites the brief exactly as
// it would cite a site: every on-screen line needs a copy:N id from here.
//
// Brief format (Markdown): an optional front-matter block, then the copy in reading order.
//   ---
//   product: Ordinly                 (required)
//   title: Ordinly — one clear place (optional page title → copy:0)
//   url: https://ordinly.example/    (optional; used as meta.source_url)
//   language: en                     (optional, default en)
//   accent: "#0E7C66"                (optional brand colour)
//   logo: logo.svg                   (optional, relative to the brief; svg / png / jpg / webp)
//   date: 2026-10-17                 (optional, recorded as fetched_at)
//   ---
//   # Headline            → h1        ## Section → h2        ### Sub → h3
//   Paragraph text        → p         - item / * item → li
//   Nav: A · B · C        → nav       UI: interface text → ui_text (rebuilt UI may show it)
//   Button: Get started   → button    Quote: "…" — Name → quote      Note: … → meta (never shown)
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { schemaErrors } from "./lib/schema.mjs";
import { parseArgs } from "./lib/util.mjs";
import { copyListMarkdown } from "./lib/copy-list.mjs";

const args = parseArgs();
const file = args._[0];
const out = args.out;
if (!file || !out) { console.error("usage: node scripts/brief.mjs <brief.md> --out <filmDir>/research"); process.exit(2); }
if (!existsSync(file)) { console.error(`✗ ${file} not found`); process.exit(2); }

const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const fm = {};
let body = src;
const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
if (m) {
  body = src.slice(m[0].length);
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) fm[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
}
const product = fm.product;
if (!product) { console.error("✗ the brief needs `product: <name>` in its front matter"); process.exit(1); }
const accent = /^#[0-9A-Fa-f]{6}$/.test(fm.accent ?? "") ? fm.accent.toUpperCase() : "#4484F4";
const url = /^https?:\/\//.test(fm.url ?? "") ? fm.url : `https://${product.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product"}.example/`;

const copy = [];
const add = (kind, text) => {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return;
  if (t.length > 600) { console.error(`✗ copy too long (> 600 chars): "${t.slice(0, 60)}…" — split it`); process.exit(1); }
  copy.push({ id: `copy:${copy.length}`, page: "page:0", kind, text: t, ...(/\d/.test(t) ? { has_number: true } : {}) });
};
if (fm.title) add("title", fm.title);
const PREFIX = { "nav:": "nav", "ui:": "ui_text", "button:": "button", "quote:": "quote", "note:": "meta", "meta:": "meta" };
let para = [];
const flush = () => { if (para.length) add("p", para.join(" ")); para = []; };
for (const raw of body.split("\n")) {
  const line = raw.trim();
  if (!line || /^<!--.*-->$/.test(line)) { flush(); continue; }
  const h = /^(#{1,3})\s+(.*)$/.exec(line);
  if (h) { flush(); add(`h${h[1].length}`, h[2]); continue; }
  const li = /^[-*]\s+(.*)$/.exec(line);
  if (li) { flush(); add("li", li[1]); continue; }
  const pre = Object.keys(PREFIX).find((p) => line.toLowerCase().startsWith(p));
  if (pre) { flush(); add(PREFIX[pre], line.slice(pre.length)); continue; }
  para.push(line);
}
flush();
if (!copy.length) { console.error("✗ the brief has no copy"); process.exit(1); }

const OUT = resolve(out);
mkdirSync(OUT, { recursive: true });
const logos = [];
if (fm.logo) {
  const lp = resolve(dirname(file), fm.logo);
  const ext = extname(lp).slice(1).toLowerCase().replace("jpeg", "jpg");
  if (!existsSync(lp) || !["svg", "png", "jpg", "webp"].includes(ext)) { console.error(`✗ logo ${fm.logo} not found or not svg/png/jpg/webp`); process.exit(1); }
  mkdirSync(join(OUT, "brand"), { recursive: true });
  copyFileSync(lp, join(OUT, "brand", `logo.${ext}`));
  logos.push({ id: "img:logo0", path: `brand/logo.${ext}`, kind: ext, source: `brief: ${basename(lp)}`, score: 1 });
}

const research = {
  version: 1, source: "brief", url, final_url: url, fetched_at: /^\d{4}-\d{2}-\d{2}$/.test(fm.date ?? "") ? `${fm.date}T00:00:00Z` : "1970-01-01T00:00:00Z", language: fm.language || "en",
  pages: [],
  brand: {
    name: product, logo_candidates: logos,
    colors: { accent, accent_candidates: [{ hex: accent, where: "brief", count: 1 }], background: "#FFFFFF", text: "#111111", scheme: "light" },
    fonts: { heading: "Inter", body: "Inter" },
  },
  copy, elements: [], images: [], sections: [],
  warnings: ["written from a product brief, not crawled: there are no screenshots, so use rebuilt UI (ui_shot source.kind \"rebuilt\") instead of screenshot ui_shots, montages and device shots"],
};
const errs = schemaErrors("research", research);
if (errs.length) { console.error(errs.join("\n")); console.error("✗ research.json does not match spec/research.schema.json"); process.exit(1); }
writeFileSync(join(OUT, "research.json"), JSON.stringify(research, null, 2) + "\n");

const list = (kinds) => copy.filter((c) => kinds.includes(c.kind)).map((c) => `- ${c.id} [${c.kind}] ${c.text}`).join("\n") || "- none";
writeFileSync(join(OUT, "research.summary.md"), `# ${product} — brief summary

Source: product brief ${basename(file)} · url ${url} · language ${research.language} · accent ${accent}
Logo: ${logos[0] ? `research:${logos[0].path}` : "none"} · copy: ${copy.length} · screenshots: none (use rebuilt UI) · full copy list: research/copy.md

## Headlines
${list(["title", "h1", "h2", "h3"])}

## Supporting copy
${list(["p", "li", "quote", "button", "nav"])}

## Interface text (for rebuilt UI)
${list(["ui_text"])}

## Numbers (quote verbatim only)
${copy.filter((c) => c.has_number && c.kind !== "meta").map((c) => `- ${c.id} ${c.text}`).join("\n") || "- none"}
`);
writeFileSync(join(OUT, "copy.md"), copyListMarkdown(research));
console.log(`✓ brief → ${join(OUT, "research.json")} (${copy.length} copy items${logos.length ? ", logo" : ""}; full copy list: ${join(OUT, "copy.md")})`);
