// plate_cards — plate + white title (~96px, baseline y≈170) + frosted glass cards.
// Layouts: pair_flow (2 cards ~650×335 — left: icon + text, right: dot + text — and an arrow, swapping every few
// beats with 2 back layers), list (one card, ≤6 rows: icon or dot + text), stat (icon? + label / big value / text /
// bars proportional to their values — only when the values are comparable, see scripts/lib/stat-bars.mjs), checklist
// (rows tick one per beat: check + icon? + text). The cards are laid out at a base size and then scaled (at most
// 1.2–1.45×, or down when they would not fit) to fill the safe area under the title: a short list never floats in
// the middle of an empty plate, a long one never runs past the bottom edge.
import { esc, iconSVG, layoutBlock, lineHTML, lineItem, measuredAttr, pickTitle, plateHTML, r3, titleItems, wordReveal, W, H, SAFE, SAFE_W } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";
import { statBars } from "../../scripts/lib/stat-bars.mjs";
import { accentAgainst, contrast, over, relLuminance } from "../../scripts/lib/tokens.mjs";

const TITLE = 96, CENTRE_Y = 230, TITLE_W = W - 2 * 120;
const CARD_IN = { y: 40, blur: 8, s: 0.4, stagger: 0.15 };
const FONT = 44; // card text at the base size
// base geometry (canvas px before the body is scaled)
const PAIR = { w: 650, h: 335, gap: 150, pad: 48, icon: 56, dot: 28, lead: 28 };
const LIST = { w: 760, row: 92, pad: 36, padX: 48, dot: 28, icon: 44, lead: 28 };
const CHECK = { w: 860, row: 104, pad: 40, padX: 48, box: 52, icon: 40, lead: 28 };
const STAT = { w: 860, padX: 56, text: 32, textLine: 40, bar: 30, row: 52, track: 12, gap: 24, label: 34, value: 150, icon: 48 };
// how far the body may grow to fill the area under the title (a list or checklist is as narrow as its rows, so short
// rows grow larger instead of floating small)
const GROW = { pair_flow: 1.2, list: 1.8, checklist: 1.8, stat: 1.3 };

const one = (key, text, size, weight, ctx, fit) => lineItem(key, text, { size, weight, lang: ctx.lang, extraTokens: [{ text, core: text }], ...(fit ? { fit } : {}) });

/** Room for a card's text at the base size (pair_flow text may wrap onto a second line). */
function textRoom(shot, card, side) {
  if (shot.layout === "pair_flow") return 2 * 0.92 * (PAIR.w - 2 * PAIR.pad - (side === 0 ? (card.icon ? PAIR.icon : 0) : PAIR.dot) - PAIR.lead);
  if (shot.layout === "list") return LIST.w - 2 * LIST.padX - (card.icon ? LIST.icon : LIST.dot) - LIST.lead;
  return CHECK.w - 2 * CHECK.padX - CHECK.box - CHECK.lead - (card.icon ? CHECK.icon + 20 : 0);
}

export const measures = (shot, ctx) => {
  const id = shot.id;
  const items = titleItems(`${id}:title`, shot.title.text, { size: TITLE, weight: 500, lang: ctx.lang, maxWidth: TITLE_W, minScale: 0.75, where: `shot ${id}.title` });
  if (shot.layout === "stat") {
    const c = shot.cards[0];
    const inner = STAT.w - 2 * STAT.padX;
    if (c.label) items.push(one(`${id}:stat-label`, c.label, STAT.label, 500, ctx, { maxWidth: inner - (c.icon ? STAT.icon + 16 : 0), minScale: 0.8, where: `shot ${id}.card[0].label` }));
    if (c.value) items.push(one(`${id}:stat-value`, c.value, STAT.value, 600, ctx, { maxWidth: inner, minScale: 0.55, where: `shot ${id}.card[0].value` }));
    items.push(one(`${id}:stat-text`, c.text, STAT.text, 500, ctx));
    statBars(c).bars.forEach((b, i) => items.push(one(`${id}:bl${i}`, b.label, STAT.bar, 500, ctx), one(`${id}:bv${i}`, b.value, STAT.bar, 600, ctx)));
    return items;
  }
  // every card text (swaps included) at one size: the group shrinks together when one is too long
  const sets = [shot.cards, ...(shot.swaps ?? []).map((w) => w.cards)];
  cardKeys(shot).forEach((keys, k) => keys.forEach((n, side) => {
    const c = sets[k][side];
    const where = k === 0 ? `shot ${id}.cards[${side}]` : `shot ${id}.swaps[${k - 1}].cards[${side}]`;
    items.push(one(`${id}:card${n}`, c.text, FONT, 500, ctx, { maxWidth: textRoom(shot, c, shot.layout === "pair_flow" ? side : 0), minScale: 0.8, group: `${id}:cards`, where }));
  }));
  return items;
};

/** A card icon: a lucide icon (builtin:icon/…) in the accent colour, or an image file. */
function cardIcon(ctx, ref, size) {
  if (ref.startsWith("builtin:icon/")) return iconSVG(ctx, ref, { size, color: ctx.pal.accent });
  const src = ctx.asset(ref);
  return src ? `<img src="${src}" style="width:${size}px;height:${size}px;object-fit:contain;display:block" alt="">` : "";
}

/** Card text div in the size it was measured (and fitted) at. */
function cardText(ctx, key, text, extra = "") {
  const m = ctx.M.get(key);
  return `<div${m ? measuredAttr(m) : ""} style="font-size:${r3(m?.size ?? FONT)}px;font-weight:500;${extra}">${esc(text)}</div>`;
}

/**
 * The accent for large text on a glass card: the brand hue at a lightness that reads at 3:1 against the glass as it
 * looks over the plate (the card's fill over the plate's colour behind it — the image's centre, or the offline
 * gradient's centre and edge, whichever is harder). QA measures the rendered frame and warns when it still does not.
 */
export function glassAccent(ctx, plate) {
  const { pal } = ctx;
  const fill = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(String(pal.glass?.fill ?? "rgba(255,255,255,0.72)"));
  const glassHex = fill ? `#${fill.slice(1, 4).map((v) => Math.round(+v).toString(16).padStart(2, "0")).join("")}` : "#FFFFFF";
  const alpha = fill ? +fill[4] : 0.72;
  const behind = [ctx.meanColour?.(plate, [0.25, 0.25, 0.75, 0.85])].filter(Boolean);
  if (!behind.length) behind.push(pal.plate.centre, pal.plate.edge);
  const bgs = behind.map((b) => over(glassHex, alpha, b)).sort((a, b) => relLuminance(a) - relLuminance(b));
  // the binding background is the one the accent is closest to in luminance
  // aim at 3.3:1 — the card's backdrop blur and saturation shift the glass a little from this estimate
  let pick = accentAgainst(pal.accent, bgs[0], 3.3);
  for (const bg of bgs.slice(1)) if (contrast(pick.hex, bg) < 3.3) pick = accentAgainst(pick.hex, bg, 3.3);
  return pick.hex;
}

const glassStyle = (ctx) => {
  const g = ctx.pal.glass;
  return `background:${g.fill};backdrop-filter:${g.backdrop};-webkit-backdrop-filter:${g.backdrop};border:${g.border};border-radius:${g.radius_px}px;box-shadow:${g.shadow};color:${g.text.value ?? g.text}`;
};

function cardEnter(anim, sel, at) {
  anim.to(sel, "opacity", 0, 1, at, CARD_IN.s, "power2.out");
  anim.to(sel, "y", CARD_IN.y, 0, at, CARD_IN.s, "power3.out");
  anim.to(sel, "filter", `blur(${CARD_IN.blur}px)`, "blur(0px)", at, CARD_IN.s, "power2.out");
}

/** Index of each card of each set in allCards() order: sets[k][side]. */
function cardKeys(shot) {
  let n = 0;
  return [shot.cards, ...(shot.swaps ?? []).map((w) => w.cards)].map((set) => set.map(() => n++));
}

function pairFlow(shot, ctx, top) {
  const { anim, t0 } = ctx;
  const id = shot.id, { w: cw, h: ch, gap } = PAIR;
  const x0 = (W - (2 * cw + gap)) / 2, y = top;
  const sets = [shot.cards, ...(shot.swaps ?? []).map((s) => s.cards)];
  const keys = cardKeys(shot);
  const content = (side, card, k, key) => {
    const lead = side === 0
      ? (card.icon ? `<div class="gc-icon">${cardIcon(ctx, card.icon, PAIR.icon)}</div>` : "")
      : `<div class="gc-dot" style="background:${card.dot ?? ctx.pal.accent}"></div>`;
    return `<div id="${id}-c${side}-${k}" class="gc-content" style="opacity:0">${lead}<div class="gc-text">${cardText(ctx, `${id}:card${key}`, card.text)}</div></div>`;
  };
  let html = "";
  for (const side of [0, 1]) {
    const x = x0 + side * (cw + gap);
    const backs = [2, 1].map((b) => `<div id="${id}-b${side}-${b}" class="glass" style="${glassStyle(ctx)};left:${x + b * 10}px;top:${y + b * 10}px;width:${cw}px;height:${ch}px;opacity:0"></div>`).join("");
    html += `${backs}<div id="${id}-card${side}" class="glass" style="${glassStyle(ctx)};left:${x}px;top:${y}px;width:${cw}px;height:${ch}px;opacity:0">${sets.map((set, k) => content(side, set[side] ?? set[0], k, keys[k][set[side] ? side : 0])).join("")}</div>`;
  }
  html += `<div id="${id}-arrow" class="gc-arrow" style="left:${x0 + cw + gap / 2 - 36}px;top:${y + ch / 2 - 36}px;opacity:0;background:${ctx.pal.accent}"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div>`;
  const inAt = t0 + 0.35;
  cardEnter(anim, `#${id}-card0`, inAt);
  cardEnter(anim, `#${id}-card1`, inAt + CARD_IN.stagger);
  anim.to(`#${id}-arrow`, "opacity", 0, 1, inAt + 0.3, 0.3, "power1.out");
  anim.to(`#${id}-arrow`, "scale", 0.5, 1, inAt + 0.3, 0.4, "back.out(2)");
  for (const side of [0, 1]) anim.to(`#${id}-c${side}-0`, "opacity", 0, 1, inAt + side * CARD_IN.stagger, CARD_IN.s, "power2.out");
  let last = inAt + 0.6;
  (shot.swaps ?? []).forEach((sw, k) => {
    const at = ctx.tb(sw.at_beat);
    for (const side of [0, 1]) {
      const prev = `#${id}-c${side}-${k}`, next = `#${id}-c${side}-${k + 1}`;
      anim.to(prev, "opacity", 1, 0, at, 0.2, "power1.in");
      anim.to(prev, "y", 0, -8, at, 0.2, "power1.in");
      anim.to(next, "opacity", 0, 1, at + 0.15, 0.35, "power2.out");
      anim.to(next, "y", 8, 0, at + 0.15, 0.35, "power2.out");
      if (k === 0) {
        anim.to(`#${id}-b${side}-1`, "opacity", 0, 0.5, at, 0.35, "power2.out");
        anim.to(`#${id}-b${side}-2`, "opacity", 0, 0.3, at + 0.08, 0.35, "power2.out");
      }
    }
    last = at + 0.5;
  });
  return { html, end: last, box: [x0, y, 2 * cw + gap + 20, ch + 20] };
}

/**
 * Width of a one-column card (list, checklist): as wide as its longest row (lead + text) plus padding, never narrower
 * than `min` (its padding and 200 px) nor wider than the base width — short rows on a wide card would leave its right
 * half empty.
 */
export function rowCardWidth(shot, ctx, { base, padX, lead, min = 2 * padX + 200 }) {
  const widest = Math.max(0, ...shot.cards.map((c, i) => (ctx.M.get(`${shot.id}:card${i}`)?.width ?? 0) + lead(c)));
  return Math.round(Math.min(base, Math.max(min, widest + 2 * padX)));
}

function listCard(shot, ctx, top) {
  const { anim, t0 } = ctx;
  const id = shot.id, { row: rowH, pad } = LIST;
  const cw = rowCardWidth(shot, ctx, { base: LIST.w, padX: LIST.padX, lead: (c) => (c.icon ? LIST.icon : LIST.dot) + LIST.lead });
  const ch = pad * 2 + rowH * shot.cards.length;
  const x = (W - cw) / 2;
  const rows = shot.cards.map((c, i) => {
    const lead = c.icon ? `<div class="gc-icon">${cardIcon(ctx, c.icon, LIST.icon)}</div>` : `<div class="gc-dot" style="background:${c.dot ?? ctx.pal.accent}"></div>`;
    return `<div id="${id}-row${i}" class="gl-row" style="top:${pad + i * rowH}px;height:${rowH}px;opacity:0">${lead}${cardText(ctx, `${id}:card${i}`, c.text, "white-space:nowrap")}</div>`;
  }).join("");
  const html = `<div id="${id}-card" class="glass" style="${glassStyle(ctx)};left:${x}px;top:${top}px;width:${cw}px;height:${ch}px;opacity:0">${rows}</div>`;
  const inAt = t0 + 0.35;
  cardEnter(anim, `#${id}-card`, inAt);
  shot.cards.forEach((_, i) => {
    anim.to(`#${id}-row${i}`, "opacity", 0, 1, inAt + 0.2 + i * 0.12, 0.3, "power2.out");
    anim.to(`#${id}-row${i}`, "x", -16, 0, inAt + 0.2 + i * 0.12, 0.3, "power2.out");
  });
  return { html, end: inAt + 0.5 + shot.cards.length * 0.12, box: [x, top, cw, ch] };
}

function statCard(shot, ctx, top) {
  const { anim, t0 } = ctx;
  const id = shot.id, { w: cw, padX } = STAT;
  const c = shot.cards[0];
  const inner = cw - 2 * padX;
  const { bars, from } = statBars(c);
  const ml = ctx.M.get(`${id}:stat-label`), mv = ctx.M.get(`${id}:stat-value`);
  // bars read from the text show the same facts, drawn: the text line is replaced by the labelled bars
  const showText = from !== "text";
  let y = 262;
  let textHTML = "";
  if (showText) {
    const mt = ctx.M.get(`${id}:stat-text`);
    const lines = Math.max(1, Math.ceil(mt.width / (inner * 0.92)));
    textHTML = `<div${measuredAttr(mt)} style="position:absolute;left:${padX}px;top:${y}px;width:${inner}px;font-size:${r3(mt.size)}px;line-height:${STAT.textLine}px;font-weight:${mt.weight};opacity:.8">${esc(c.text)}</div>`;
    y += lines * STAT.textLine + (bars.length ? STAT.gap : 0);
  }
  let barsHTML = "";
  if (bars.length) {
    const bl = bars.map((_, i) => ctx.M.get(`${id}:bl${i}`)), bv = bars.map((_, i) => ctx.M.get(`${id}:bv${i}`));
    const lw = Math.max(...bl.map((m) => m.width)), vw = Math.max(...bv.map((m) => m.width));
    const track = inner - lw - vw - 2 * STAT.gap;
    if (track < 200) throw new Error(`text-fit: stat bar labels of shot ${id} are too long (${Math.round(lw)}px) to leave room for the bars — shorten them`);
    barsHTML = bars.map((b, i) => {
      const rowTop = y + i * STAT.row;
      const fill = Math.max(4, track * b.frac);
      return `<div class="stat-row" style="position:absolute;left:${padX}px;top:${rowTop}px;width:${inner}px;height:${STAT.row}px">
      <div${measuredAttr(bl[i])} style="position:absolute;left:0;top:0;width:${r3(lw)}px;line-height:${STAT.row}px;font-size:${r3(bl[i].size)}px;font-weight:${bl[i].weight};opacity:.8;white-space:nowrap">${esc(b.label)}</div>
      <div style="position:absolute;left:${r3(lw + STAT.gap)}px;top:${(STAT.row - STAT.track) / 2}px;width:${r3(track)}px;height:${STAT.track}px;border-radius:${STAT.track / 2}px;background:rgba(28,28,36,.08)"><div id="${id}-bar${i}" data-value="${esc(b.value)}" style="position:absolute;left:0;top:0;height:${STAT.track}px;width:${r3(fill)}px;border-radius:${STAT.track / 2}px;background:${ctx.pal.accent};transform-origin:0 50%;transform:scaleX(0)"></div></div>
      <div${measuredAttr(bv[i])} style="position:absolute;right:0;top:0;width:${r3(vw)}px;line-height:${STAT.row}px;font-size:${r3(bv[i].size)}px;font-weight:${bv[i].weight};text-align:right;white-space:nowrap">${esc(b.value)}</div></div>`;
    }).join("");
    y += bars.length * STAT.row;
  }
  const ch = Math.max(y + 48, 400);
  const x = (W - cw) / 2;
  const iconHTML = c.icon ? `<div style="position:absolute;left:${padX}px;top:44px;width:${STAT.icon}px;height:${STAT.icon}px;display:flex">${cardIcon(ctx, c.icon, STAT.icon)}</div>` : "";
  const labelX = padX + (c.icon ? STAT.icon + 16 : 0);
  const html = `<div id="${id}-card" class="glass" style="${glassStyle(ctx)};left:${x}px;top:${top}px;width:${cw}px;height:${ch}px;opacity:0">
    ${iconHTML}${c.label ? `<div${measuredAttr(ml)} style="position:absolute;left:${labelX}px;top:48px;font-size:${r3(ml.size)}px;font-weight:500;opacity:.7;white-space:nowrap">${esc(c.label)}</div>` : ""}
    <div id="${id}-val"${mv ? measuredAttr(mv) : ""} style="position:absolute;left:52px;top:92px;font-size:${r3(mv?.size ?? STAT.value)}px;font-weight:600;color:${glassAccent(ctx, shot.plate)};line-height:1;white-space:nowrap">${esc(c.value ?? "")}</div>
    ${textHTML}${barsHTML}
  </div>`;
  const inAt = t0 + 0.35;
  cardEnter(anim, `#${id}-card`, inAt);
  bars.forEach((_, i) => anim.to(`#${id}-bar${i}`, "scaleX", 0, 1, inAt + 0.4 + i * 0.1, 0.7, "power3.out"));
  return { html, end: inAt + (bars.length ? 0.4 + (bars.length - 1) * 0.1 + 0.7 : 0.6), box: [x, top, cw, ch] };
}

function checklistCard(shot, ctx, top) {
  const { anim, t0 } = ctx;
  const id = shot.id, { row: rowH, pad } = CHECK;
  const cw = rowCardWidth(shot, ctx, { base: CHECK.w, padX: CHECK.padX, lead: (c) => CHECK.box + CHECK.lead + (c.icon ? CHECK.icon + 20 : 0) });
  const ch = pad * 2 + rowH * shot.cards.length;
  const x = (W - cw) / 2;
  const rows = shot.cards.map((c, i) => `<div class="gl-row" style="top:${pad + i * rowH}px;height:${rowH}px">
    <div class="ck" style="border-color:rgba(28,28,36,.25)"><div id="${id}-ck${i}" class="ck-fill" style="background:${ctx.pal.accent};opacity:0"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div></div>
    ${c.icon ? `<div class="gc-icon" style="margin-right:-8px">${cardIcon(ctx, c.icon, CHECK.icon)}</div>` : ""}<div id="${id}-tx${i}" style="opacity:.45">${cardText(ctx, `${id}:card${i}`, c.text, "white-space:nowrap")}</div></div>`).join("");
  const html = `<div id="${id}-card" class="glass" style="${glassStyle(ctx)};left:${x}px;top:${top}px;width:${cw}px;height:${ch}px;opacity:0">${rows}</div>`;
  const inAt = t0 + 0.35;
  cardEnter(anim, `#${id}-card`, inAt);
  let end = inAt + 0.5;
  shot.cards.forEach((_, i) => {
    const at = ctx.tb(1 + i);
    anim.to(`#${id}-ck${i}`, "opacity", 0, 1, at, 0.2, "power1.out");
    anim.to(`#${id}-ck${i}`, "scale", 0.4, 1, at, 0.35, "back.out(2.2)");
    anim.to(`#${id}-tx${i}`, "opacity", 0.45, 1, at, 0.25, "power1.out");
    end = at + 0.35;
  });
  return { html, end, box: [x, top, cw, ch] };
}

/**
 * Scale for the card body so it fills the area between the title and the bottom safe edge: grow up to GROW[layout],
 * shrink when it would not fit. @returns { s, tx, ty, origin } for transform: translate(tx, ty) scale(s)
 */
export function bodyTransform(layout, box, top) {
  const [x, y, w, h] = box;
  const areaH = H - SAFE - top;
  const s = Math.min(GROW[layout] ?? 1, SAFE_W / w, areaH / h);
  const cx = x + w / 2, cy = y + h / 2;
  return { s, tx: W / 2 - cx, ty: top + areaH / 2 - cy, origin: [cx, cy] };
}

export function render(shot, ctx) {
  const { anim, t0, t1 } = ctx;
  const id = shot.id;
  const picked = pickTitle(ctx, `${id}:title`, shot.title.text, TITLE_W);
  const lines = layoutBlock(ctx, picked.map((p) => ({ ...p, accent: [], tokens: tokenize(p.text, ctx.lang) })));
  const blockH = lines.reduce((h, l) => h + l.height, 0);
  lines.forEach((l, i) => { l.top = CENTRE_Y - blockH / 2 + i * l.height; });
  const ids = lines.map((_, i) => `${id}-l${i}`);
  const titleBottom = lines.at(-1).top + lines.at(-1).height;
  const top = Math.max(titleBottom + 60, 300);
  const body = { pair_flow: pairFlow, list: listCard, stat: statCard, checklist: checklistCard }[shot.layout](shot, ctx, top);
  const T = bodyTransform(shot.layout, body.box, top);
  const html = `${plateHTML(ctx, shot.plate, `${id}-plate`)}
  <div style="position:absolute;inset:0;text-shadow:0 2px 24px rgba(0,0,0,.25)">${lines.map((l, i) => lineHTML(l, ids[i], { color: "rgba(255,255,255,0.4)", weight: 500 })).join("")}</div>
  <div id="${id}-body" class="pc-body" data-qa-subject style="position:absolute;inset:0;transform-origin:${r3(T.origin[0])}px ${r3(T.origin[1])}px;transform:translate(${r3(T.tx)}px,${r3(T.ty)}px) scale(${r3(T.s)})">${body.html}</div>`;
  anim.to(`#${id}-plate`, "scale", 1, 1.06, t0, t1 - t0, "none");
  const tEnd = wordReveal(anim, lines, ids, { at: t0 + 0.05, pre: "rgba(255,255,255,0.4)", ink: "#FFFFFF", accent: "#FFFFFF", blur: 4 });
  return { html, settled: Math.max(tEnd, body.end) };
}
