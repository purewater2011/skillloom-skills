// research/copy.md — every copy fragment with its id and full text (never truncated), plus the elements, sections,
// images (with the copy next to each) and brand files that can be framed, pointed at or shown. research.summary.md is
// a short overview (summaryMarkdown); when a storyboard cites a source, the agent looks the text up in copy.md
// instead of in the large research.json.
import { factLine, numericFacts } from "./facts.mjs";
import { localeFor } from "./brand.mjs";

const rect = (r) => (r ? `[${r.map((v) => Math.round(v)).join(", ")}]` : "");
const one = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const cell = (s, n) => one(s, n).replace(/\|/g, "/");
const size = (o) => (o?.w && o?.h ? `${o.w}×${o.h}` : "");
const visibility = (v) => (v ? `visible ${(v.opaque * 100).toFixed(0)}% · contrast ${v.on_light} on light / ${v.on_dark} on dark` : "");

/** "img:3" → its near copy as "copy:12 Heading text" (the first one, shortened) */
function nearCopy(research, img, n = 40) {
  const byId = new Map((research.copy ?? []).map((c) => [c.id, c]));
  const first = (img.near_copy ?? []).find((id) => byId.has(id));
  return first ? `${first} ${one(byId.get(first).text, n)}` : "";
}

/** One line per logo candidate: path · source (alt) · size · visible · contrast */
export function logoLine(l) {
  const parts = [`research:${l.path}`, `${l.source}${l.alt ? `, alt "${one(l.alt, 40)}"` : ""}`, size(l), visibility(l.visibility)].filter(Boolean);
  const dead = l.visibility && l.visibility.opaque < 0.02 ? " — draws nothing as an image, do not use" : "";
  return `- ${parts.join(" · ")}${dead}`;
}

/**
 * The lines under a logo candidate: the rounded corners research cut out, the plate it carries, and its silhouettes
 * ("  - on dark: research:brand/logo0-on-dark.png (white silhouette)").
 */
export function logoDetails(l) {
  const out = [];
  if (l.mask === "rounded") out.push("  - rounded corners as the page shows them (transparent outside)");
  const p = l.visibility?.plate;
  if (p) out.push(`  - its own plate ${p.hex} (${Math.round(p.share * 100)}% of the logo), mark contrast ${p.mark_contrast} on it${p.mark_contrast >= 3 ? ": reads on light and dark" : ""}`);
  for (const v of l.variants ?? []) out.push(`  - on ${v.for}: research:${v.path} (${v.for === "dark" ? "white" : "ink"} ${v.kind})`);
  return out;
}

/** "Languages: en (this research) · zh (…: re-run with --locale zh-CN) · ja (hreflang https://…)" and what to do. */
export function languageLines(research) {
  const langs = research?.languages ?? [];
  if (!langs.length) return [];
  const what = (l) => {
    if (l.current) return "this research";
    if (l.via === "browser") return `the site follows the browser language: re-run with --locale ${localeFor(l.code) || l.code}${l.url ? `; also ${l.url}` : ""}`;
    if (l.via === "hreflang") return `hreflang ${l.url ?? ""}`.trim();
    return `language switcher${l.label ? ` "${one(l.label, 24)}"` : ""}${l.url ? ` → ${l.url}` : ""}`;
  };
  const out = [`Languages: ${langs.map((l) => `${l.code} (${what(l)})`).join(" · ")}`];
  if (langs.length > 1) out.push("For a film in another language, re-run research with --locale <code> (on the language's own URL where one is listed) into a separate folder: copy, screenshots and ids must be in the film's language.");
  return out;
}

export function copyListMarkdown(research) {
  const out = [];
  const name = research.brand?.name ?? "";
  out.push(`# ${name} — copy list`, "");
  out.push("Every copy fragment, complete and in page order. Cite the ids in `source_ids`; numbers must be quoted verbatim.");
  out.push("This file is long: search it rather than reading it whole, e.g. `grep -n \"words\" research/copy.md` (one fragment per line: id, [kind], full text).");
  if ((research.elements ?? []).length || (research.sections ?? []).length) {
    out.push("Elements (el:N) and sections (sec:N) follow the copy: rect_css is document CSS px; use them as camera `target`,");
    out.push("cursor or highlight targets (`node scripts/rect.mjs <film> --id el:N` prints the rect and a framing preview).");
  }
  out.push("");
  const pages = research.pages?.length ? research.pages : [{ id: null, url: research.url, title: "" }];
  for (const p of pages) {
    const items = (research.copy ?? []).filter((c) => p.id == null || c.page === p.id);
    if (!items.length) continue;
    out.push(`## ${p.id ? `${p.id} ` : ""}${p.url ?? ""}${p.title ? ` — ${p.title}` : ""}`, "");
    for (const c of items) out.push(`- ${c.id} [${c.kind}] ${c.text}${c.rect_css ? `  · rect_css ${rect(c.rect_css)}` : ""}`);
    out.push("");
  }
  if ((research.elements ?? []).length) {
    out.push("## Elements", "");
    for (const e of research.elements) out.push(`- ${e.id} ${e.page} ${e.role}${e.text ? ` "${e.text}"` : ""} · rect_css ${rect(e.rect_css)}${e.painted ? " · painted" : ""}${e.selector ? ` · ${e.selector}` : ""}`);
    out.push("");
  }
  if ((research.sections ?? []).length) {
    out.push("## Sections", "");
    for (const s of research.sections) out.push(`- ${s.id} ${s.page}${s.heading_copy ? ` heading ${s.heading_copy}` : ""} · rect_css ${rect(s.rect_css)} · crop research:${s.crop.path}`);
    out.push("");
  }
  if ((research.images ?? []).length) {
    const byId = new Map((research.copy ?? []).map((c) => [c.id, c]));
    out.push("## Images", "", "Each image with the copy next to it on the page (the card or caption it sits in), so a shot can pair them.", "");
    for (const i of research.images) {
      const near = (i.near_copy ?? []).filter((id) => byId.has(id)).map((id) => `${id} "${one(byId.get(id).text, 60)}"`);
      out.push(`- ${i.id} ${i.page} research:${i.path} ${size(i)} ${i.kind}${i.transparent ? " (transparent)" : ""}${i.alt ? ` · alt "${i.alt}"` : ""}${i.rect_css ? ` · rect_css ${rect(i.rect_css)}` : ""} · near ${near.length ? near.join(", ") : "none recorded"}`);
    }
    out.push("");
  }
  const brand = research.brand ?? {};
  if ((brand.logo_candidates ?? []).length || (brand.social_images ?? []).length) {
    out.push("## Brand files", "");
    if ((brand.logo_candidates ?? []).length) {
      out.push("Logo candidates, best first (path · source · size · visible · contrast on light / dark):");
      for (const l of brand.logo_candidates) out.push(logoLine(l), ...logoDetails(l));
    }
    if ((brand.social_images ?? []).length) {
      out.push("Social banners (og:image / twitter:image — not logos):");
      for (const s of brand.social_images) out.push(`- research:${s.path} · ${s.source} · ${size(s)}`);
    }
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}

/** Cut a summary at a line boundary, pointing at the complete list instead of ending mid-sentence. */
export function capSummary(md, max = 4000) {
  if (md.length <= max) return md;
  const note = "\n… (summary shortened — every copy fragment, element and section is in research/copy.md)\n";
  const cut = md.lastIndexOf("\n", max - note.length);
  return md.slice(0, cut > 0 ? cut : max - note.length) + note;
}

// ---------------------------------------------------------------- research.summary.md
function nameLine(b) {
  const cands = b.name_candidates ?? [];
  if (b.name_check && cands.length) return `Product name: not certain — check: ${cands.slice(0, 3).map((c) => `"${c.name}" (${c.sources.join(", ")})`).join(" · ")}`;
  const own = cands.find((c) => c.name === b.name);
  return `Product name: ${b.name ?? ""}${own ? ` (${own.sources.join(", ")})` : ""}`;
}

function accentLines(b, pages) {
  const c = b.colors ?? {};
  // one entry per colour (older research files list a colour once per place it was seen)
  const cands = [];
  for (const x of (c.accent_candidates ?? []).filter((y) => y.hex)) {
    const same = cands.find((y) => y.hex === x.hex);
    if (!same) cands.push({ ...x, sources: x.sources ?? (x.where ? [x.where] : []) });
    else if (!x.sources) same.sources = [...new Set([...same.sources, x.where].filter(Boolean))];
  }
  const fold = pages[0]?.desktop_fold?.path;
  const src = (x) => (x.sources.length ? x.sources.join("; ") : x.where ?? "");
  const top = cands.find((x) => x.hex === c.accent);
  const lines = [`Accent (auto-detected — check it): ${c.accent ?? "none"}${top ? ` — ${src(top)}` : cands.length ? "" : " — no saturated colour found on the page (default)"}`];
  if (cands.length) lines.push(`Accent candidates: ${cands.slice(0, 3).map((x, i) => `${i + 1}. ${x.hex}${x.score != null ? ` score ${x.score}` : ""} (${src(x)})`).join(" · ")}`);
  const swatch = c.swatches ? `research:${c.swatches} (the top 3 as swatches)` : "the accent";
  lines.push(`Accent check: compare ${swatch} with the fold screenshot ${fold ? `research:${fold}` : "of the page"} before using it; if the page's own brand colour is a different one, use that.`);
  return lines;
}

function logoLines(b) {
  const logos = b.logo_candidates ?? [];
  const usable = logos.filter((l) => !l.visibility || l.visibility.opaque >= 0.02);
  const lines = [];
  if (!usable.length) lines.push("Logo candidates: none usable — ask the user for a transparent PNG or SVG of the logo and reference it as user:/absolute/path/logo.png");
  if (logos.length) {
    lines.push("Logo candidates, best first (path · source · size · visible · contrast on light / dark):");
    for (const l of logos.slice(0, 4)) lines.push(logoLine(l), ...logoDetails(l));
  }
  const social = b.social_images ?? [];
  if (social.length) lines.push(`Social banners (not logos): ${social.slice(0, 3).map((s) => `research:${s.path} (${s.source}${size(s) ? `, ${size(s)}` : ""})`).join(" · ")}`);
  return lines;
}

/**
 * research.summary.md from research.json — pure, so a summary can be regenerated from any research file (older
 * files without the newer optional fields included). At most `max` characters: the long lists (supporting copy,
 * images, headlines …) give up lines before anything is cut.
 */
export function summaryMarkdown(research, { max = 4000 } = {}) {
  const R = research ?? {};
  const b = R.brand ?? {};
  const pages = R.pages ?? [];
  const copy = R.copy ?? [];
  const images = R.images ?? [];
  const sections = R.sections ?? [];
  const head = [
    `# ${b.name ?? ""} — research summary`, "",
    `URL: ${R.final_url ?? R.url ?? ""} · language: ${R.language ?? ""} · scheme ${b.colors?.scheme ?? ""}`,
    ...languageLines(R),
    `pages: ${pages.length} · copy: ${copy.length} · elements: ${(R.elements ?? []).length} · images: ${images.length} · sections: ${sections.length} · full copy list (ids + complete text): research/copy.md`,
    nameLine(b),
    ...accentLines(b, pages),
    ...logoLines(b),
  ];
  // the footer's column titles and links are page chrome: in copy.md, not in the overview
  const footers = (R.elements ?? []).filter((e) => e.role === "footer");
  const inFooter = (x) => x.rect_css && footers.some((f) => f.page === x.page && x.rect_css[1] >= f.rect_css[1] - 1);
  const listed = new Set();
  const pick = (kinds) => copy.filter((x) => kinds.includes(x.kind) && !inFooter(x) && !listed.has(x.text) && listed.add(x.text)).map((x) => `- ${x.id} [${x.kind}] ${one(x.text, 140)}`);
  // labels (ui_label) are many and short: they fill the numbers only where the page's own copy leaves room
  const facts = numericFacts(copy.filter((x) => x.kind !== "ui_label"), { max: 16 });
  if (facts.length < 16) {
    const have = new Set(facts.map((f) => f.phrase.toLowerCase()));
    facts.push(...numericFacts(copy.filter((x) => x.kind === "ui_label"), { max: 16 }).filter((f) => !have.has(f.phrase.toLowerCase())).slice(0, 16 - facts.length));
  }
  const screens = pages.map((p) => `- ${p.id} ${p.url}: research:${p.desktop_fold.path} (${p.desktop_fold.size_px.join("×")}), mobile research:${p.mobile_fold.path}`);
  if (sections.length) {
    const ends = sections.length > 1 ? `${sections[0].id}→research:${sections[0].crop.path} … ${sections.at(-1).id}→research:${sections.at(-1).crop.path}` : `${sections[0].id}→research:${sections[0].crop.path}`;
    screens.push(`- sections: ${sections.length} crop${sections.length > 1 ? "s" : ""} of the pages' blocks, ${ends} (sec:N → screens/pP-secN@2x.png; heading and rect of each in copy.md)`);
  }
  const imageRows = images.map((i) => `| ${i.id} | ${i.path} | ${size(i)} | ${cell(i.alt, 32)} | ${i.page} | ${cell(nearCopy(R, i), 44) || "—"} |`);
  // [title, lines, shown, minimum, give-up order (lower gives up lines first), footer when shortened]
  const lists = [
    { title: "## Headlines", lines: pick(["title", "meta", "h1", "h2"]), show: 18, min: 8, order: 1 },
    { title: "## Supporting copy", lines: pick(["h3", "p", "li"]), show: 22, min: 4, order: 0 },
    { title: "## Numbers (quote verbatim only)", lines: facts.map(factLine), show: 16, min: 8, order: 4, empty: "- none" },
    { title: "## Screens", lines: screens, show: screens.length, min: screens.length, order: 2 },
    { title: "## Images", lines: imageRows, show: 12, min: 5, order: 3, empty: "- none", table: "| id | file | size | alt | page | near copy |\n|---|---|---|---|---|---|" },
  ];
  const render = () => {
    const parts = [head.join("\n")];
    for (const l of lists) {
      const shown = l.lines.slice(0, l.show);
      const more = l.lines.length - shown.length;
      const body = shown.length ? `${l.table ? `${l.table}\n` : ""}${shown.join("\n")}` : l.empty ?? "- none";
      const title = l.table && l.lines.length ? `${l.title} (${shown.length} of ${l.lines.length}; every image with its near copy: research/copy.md)` : l.title;
      parts.push(`${title}\n${body}${more > 0 && !l.table ? `\n- … ${more} more in research/copy.md` : ""}`);
    }
    return `${parts.join("\n\n")}\n`;
  };
  let md = render();
  while (md.length > max) {
    const l = lists.filter((x) => Math.min(x.show, x.lines.length) > x.min).sort((a, b2) => a.order - b2.order)[0];
    if (!l) break;
    l.show = Math.min(l.show, l.lines.length) - 1;
    md = render();
  }
  return capSummary(md, max);
}
