// divider — dark canvas, "New" + a vertical word list that rolls to this chapter's word.
// Layout: lead + 200px + longest list word, centred as a group; focus baseline y=585,
// pitch 200px, 148px; rows coloured by distance to the focus (d0..d2), rows 3+ away transparent.
import { bgHTML, esc, lineItem, measuredAttr, r3, W, SAFE_W } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";

const SIZE = 148, PITCH = 200, BASELINE = 585, GAP = 200;

export function dividerWords(sb) {
  return sb.divider_list ?? sb.chapters.map((c) => c.word);
}

export function measures(shot, ctx) {
  const words = dividerWords(ctx.sb);
  const lead = shot.lead ?? "New";
  return [
    lineItem(`${shot.id}:lead`, lead, { size: SIZE, lineHeight: 1, lang: ctx.lang, extraTokens: [{ text: lead, core: lead }] }),
    ...words.map((w, i) => lineItem(`${shot.id}:w${i}`, w, { size: SIZE, lineHeight: 1, lang: ctx.lang, extraTokens: tokenize(w, ctx.lang).length ? [{ text: w, core: w }] : [] })),
  ];
}

/** The lead word, the 200px gap and the longest list word must fit the safe width (sizes are fixed). */
export function fitProblems(shot, ctx) {
  const words = dividerWords(ctx.sb);
  const lead = ctx.M.get(`${shot.id}:lead`);
  const ws = words.map((_, i) => ctx.M.get(`${shot.id}:w${i}`)?.width ?? 0);
  if (!lead) return [];
  const need = lead.width + GAP + Math.max(0, ...ws);
  if (need <= SAFE_W + 0.5) return [];
  const longest = words[ws.indexOf(Math.max(...ws))];
  return [`shot ${shot.id}.lead: "${shot.lead ?? "New"}" + the list word "${longest}" need ${Math.round(need)}px at ${SIZE}px, ${SAFE_W}px available — use a shorter lead or chapter word`];
}

// Only the focus and two rows either side are drawn. Rows three or more away sit across the frame edge (baselines at
// −15 px and 1185 px): drawn, they read as words cut off by the frame, so they are the d3 colour at zero alpha and
// fade in or out as the list rolls past them.
const clear = (hex) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, 0)`;
const colorAt = (pal, d) => (Math.abs(d) >= 3 ? clear(pal.divider.d3) : [pal.divider.focus, pal.divider.d1, pal.divider.d2][Math.abs(d)]);

export function render(shot, ctx) {
  const { anim, t0, pal, sb } = ctx;
  const words = dividerWords(sb);
  const chapter = sb.chapters.find((c) => c.id === shot.chapter);
  const target = words.indexOf(chapter.word);
  // where the list was before this cut: the previous divider's word; the first divider starts one
  // row above its target (target 0 starts from the blank row before the list)
  const from = ctx.prevDividerIndex ?? target - 1;
  const lead = shot.lead ?? "New";
  const mLead = ctx.M.get(`${shot.id}:lead`);
  const widths = words.map((_, i) => ctx.M.get(`${shot.id}:w${i}`).width);
  const group = mLead.width + GAP + Math.max(...widths);
  const leadX = (W - group) / 2;
  const listX = leadX + mLead.width + GAP;
  const base = mLead.baseline; // same font/line-height for all rows
  const rowTop = (i, focus) => BASELINE - base + (i - focus) * PITCH;
  const id = shot.id;
  // every word in the size it was measured with (CJK words at 0.92×), on the fixed 148px line / 200px pitch
  const rows = words.map((w, i) => {
    const d = i - from;
    const decor = Math.abs(i - target) >= 2 ? ' data-qa="decor"' : "";
    const m = ctx.M.get(`${shot.id}:w${i}`);
    return `<div id="${id}-r${i}" class="drow txt"${decor}${measuredAttr(m)} style="left:0;top:${rowTop(i, 0)}px;font-size:${r3(m.size)}px;line-height:${SIZE}px;color:${colorAt(pal, d)}">${esc(w)}</div>`;
  }).join("");
  const html = `${bgHTML("dark", ctx)}
  <div id="${id}-lead" class="txt"${measuredAttr(mLead)} style="position:absolute;left:${leadX}px;top:${BASELINE - base}px;font-size:${r3(mLead.size)}px;line-height:${SIZE}px;color:${pal.accentDark}">${esc(lead)}</div>
  <div id="${id}-list" class="dlist" data-layout-allow-overflow style="left:${listX}px;top:0">${rows}</div>`;
  const n = Math.abs(target - from);
  const dur = n === 0 ? 0.001 : Math.min(0.25 * n, 0.5);
  anim.to(`#${id}-list`, "y", -from * PITCH, -target * PITCH, t0, dur, "power3.out");
  words.forEach((_, i) => anim.to(`#${id}-r${i}`, "color", colorAt(pal, i - from), colorAt(pal, i - target), t0, dur, "power3.out"));
  ctx.prevDividerIndex = target;
  return { html, settled: t0 + dur };
}
