// Rebuilt UI components. Drawn inside a 1600×900 window at canvas (160, 90), in
// 1920×1080 canvas px, brand-tinted, every font >= 28px. Each returns { html, animate(anim, ctx, id) }.
// Fixed anchors the storyboard can target (canvas px):
//   chat:       input box (620, 880, 1120, 80)
//   prompt_box: input box (420, 520, 1080, 80)
//   dashboard:  run button (1380, 300, 160, 48)
//   agent_list, checklist: centred blocks that depend on the number of rows — agentListLayout / checklistLayout
//               (validate prints them as info: title, row i)
import { esc, iconSVG } from "../scenes/_kit.mjs";

const OX = 160, OY = 90; // window origin on the canvas
const avatar = (color, size = 52) => `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};flex:none"></div>`;
const reveal = (anim, sel, at, dy = 14) => {
  anim.to(sel, "opacity", 0, 1, at, 0.35, "power2.out");
  anim.to(sel, "y", dy, 0, at, 0.35, "power2.out");
};

function chat(d, ctx, id) {
  const acc = ctx.pal.accent;
  const side = (d.sidebar ?? []).map((s, i) => `<div style="position:absolute;left:24px;top:${112 + i * 108}px;width:392px;height:96px;border-radius:18px;display:flex;align-items:center;gap:20px;padding:0 18px;${s.name === d.title ? "background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.06)" : ""}">
      ${avatar(s.color ?? acc)}<div style="min-width:0"><div style="font-size:30px;font-weight:600;white-space:nowrap">${esc(s.name)}</div><div style="font-size:28px;color:#6B6B76;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:290px">${esc(s.preview ?? "")}</div></div></div>`).join("");
  let y = 140;
  const msgs = (d.messages ?? []).map((m, i) => {
    const user = m.from === "user";
    const status = m.status === "done" ? `<span style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;background:#22A06B;margin-left:12px;vertical-align:middle"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`
      : m.status === "working" ? `<span style="margin-left:12px;color:${acc};font-weight:600">•••</span>` : "";
    const top = y;
    const lines = Math.ceil(m.text.length / 46);
    y += 70 + lines * 42 + (m.name ? 40 : 0);
    return `<div id="${id}-m${i}" style="position:absolute;top:${top}px;${user ? "right:40px" : "left:40px"};max-width:860px;opacity:0">
      ${m.name && !user ? `<div style="font-size:28px;color:#6B6B76;margin:0 0 8px 6px;font-weight:500">${esc(m.name)}${status}</div>` : ""}
      <div style="font-size:32px;line-height:42px;padding:18px 26px;border-radius:24px;${user ? `background:${acc};color:#fff` : "background:#F2F3F7"}">${esc(m.text)}</div></div>`;
  }).join("");
  const html = `<div class="cmp">
    <div style="position:absolute;left:0;top:0;bottom:0;width:440px;background:#F7F7FA;border-right:1px solid #ECECF1">
      <div style="position:absolute;left:24px;top:30px;display:flex;gap:10px">${["#FF5F57", "#FEBC2E", "#28C840"].map((c) => `<div style="width:16px;height:16px;border-radius:50%;background:${c}"></div>`).join("")}</div>${side}</div>
    <div style="position:absolute;left:440px;top:0;right:0;height:96px;border-bottom:1px solid #ECECF1;display:flex;align-items:center;padding-left:40px;font-size:34px;font-weight:600">${esc(d.title ?? "")}</div>
    <div style="position:absolute;left:440px;top:0;right:0;bottom:0">${msgs}</div>
    <div style="position:absolute;left:${620 - OX}px;top:${880 - OY}px;width:1120px;height:80px;border-radius:40px;border:2px solid #E4E4EA;display:flex;align-items:center;padding:0 30px;font-size:30px;color:#9A9AA6">${esc(d.input_placeholder ?? "")}</div>
  </div>`;
  return { html, animate: (anim, t0) => (d.messages ?? []).forEach((_, i) => reveal(anim, `#${id}-m${i}`, t0 + 0.3 + i * 0.45)) };
}

/**
 * checklist geometry: title + one row per item as a block centred in the window and scaled to fill about 70% of its
 * height (at most 1.5×) — like agent_list, never a small column in the top-left corner.
 * @returns { s, font, box, titleFont, block, title, rows } canvas px
 */
export function checklistLayout(d) {
  const items = d.items ?? [];
  const n = Math.max(1, items.length);
  const PITCH = 110, BOX = 56, FONT = 38, GAP = 30, TITLE_H = d.title ? 120 : 0, TITLE_FONT = 44;
  const textW = Math.max(0, ...items.map((it) => [...(it.text ?? "")].length * 0.56 * FONT));
  const titleW = d.title ? [...d.title].length * 0.58 * TITLE_FONT : 0;
  const w0 = Math.max(BOX + GAP + textW, titleW, 420), h0 = TITLE_H + n * PITCH;
  const s = Math.min(1.5, (900 * 0.7) / h0, (1600 - 2 * 120) / w0);
  const w = w0 * s, h = h0 * s;
  const x = 160 + (1600 - w) / 2, y = 90 + (900 - h) / 2;
  const r = (v) => Math.round(v);
  return {
    s, font: FONT * s, box: BOX * s, gap: GAP * s, titleFont: TITLE_FONT * s,
    block: [r(x), r(y), r(w), r(h)],
    title: d.title ? [r(x), r(y), r(w), r(TITLE_H * s)] : null,
    rows: Array.from({ length: items.length }, (_, i) => [r(x), r(y + (TITLE_H + i * PITCH) * s), r(w), r(PITCH * s)]),
  };
}

function checklist(d, ctx, id) {
  const acc = ctx.pal.accent;
  const L = checklistLayout(d);
  const b = L.box, tick = Math.round(32 * L.s);
  const rows = d.items.map((it, i) => {
    const [x, y, , h] = L.rows[i];
    return `<div style="position:absolute;left:${x - OX}px;top:${y - OY}px;height:${h}px;display:flex;align-items:center;gap:${L.gap}px">
    <div style="width:${b}px;height:${b}px;border-radius:50%;border:${3 * L.s}px solid #D0D0D8;position:relative;flex:none"><div id="${id}-k${i}" style="position:absolute;inset:${-3 * L.s}px;border-radius:50%;background:${acc};display:flex;align-items:center;justify-content:center;opacity:0"><svg width="${tick}" height="${tick}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div></div>
    <div id="${id}-x${i}" style="font-size:${L.font}px;font-weight:500;opacity:.5;white-space:nowrap">${esc(it.text)}</div></div>`;
  }).join("");
  const title = L.title ? `<div style="position:absolute;left:${L.title[0] - OX}px;top:${L.title[1] - OY}px;height:${L.title[3]}px;display:flex;align-items:center;font-size:${L.titleFont}px;font-weight:600;white-space:nowrap">${esc(d.title)}</div>` : "";
  const html = `<div class="cmp">${title}${rows}</div>`;
  return {
    html, animate: (anim) => d.items.forEach((it, i) => {
      const at = ctx.tb(it.done_at_beat ?? i + 1);
      anim.to(`#${id}-k${i}`, "opacity", 0, 1, at, 0.2, "power1.out");
      anim.to(`#${id}-k${i}`, "scale", 0.4, 1, at, 0.35, "back.out(2.2)");
      anim.to(`#${id}-x${i}`, "opacity", 0.5, 1, at, 0.25, "power1.out");
    }),
  };
}

function taskCard(d, ctx, id) {
  const img = d.image ? ctx.asset(d.image) : null;
  const html = `<div class="cmp"><div id="${id}-card" style="position:absolute;left:300px;top:230px;width:1000px;height:440px;border-radius:32px;background:#F7F7FA;box-shadow:0 10px 40px rgba(0,0,0,.06);display:flex;gap:44px;align-items:center;padding:0 56px">
    ${img ? `<img src="${img}" style="width:300px;height:300px;object-fit:cover;border-radius:24px" alt="">` : `<div style="width:120px;height:120px;border-radius:30px;background:${ctx.pal.accent}"></div>`}
    <div><div style="font-size:46px;font-weight:600;line-height:1.15">${esc(d.title)}</div><div style="font-size:32px;color:#6B6B76;margin-top:14px">${esc(d.subtitle ?? "")}</div>
    <div style="display:inline-block;margin-top:28px;font-size:28px;font-weight:600;color:#fff;background:${ctx.pal.accent};padding:10px 24px;border-radius:24px">${esc(d.status_label ?? "")}</div></div></div></div>`;
  return { html, animate: (anim, t0) => reveal(anim, `#${id}-card`, t0 + 0.2, 24) };
}

function dashboard(d, ctx, id) {
  const acc = ctx.pal.accent;
  const max = Math.max(...(d.bars ?? [1]), 1);
  const bars = (d.bars ?? []).map((b, i) => `<div style="position:absolute;left:${120 + i * 92}px;bottom:150px;width:60px;height:${Math.round((b / max) * 420)}px;border-radius:14px;background:${i === d.bars.length - 1 ? acc : ctx.pal.accentSoft};transform-origin:50% 100%" id="${id}-b${i}"></div>`).join("");
  const rows = (d.rows ?? []).map((r, i) => `<div style="position:absolute;left:1000px;top:${330 + i * 96}px;display:flex;gap:22px;align-items:center;font-size:34px;font-weight:500"><div style="width:22px;height:22px;border-radius:50%;background:${acc}"></div>${esc(r)}</div>`).join("");
  const html = `<div class="cmp"><div style="position:absolute;left:120px;top:90px;font-size:48px;font-weight:600">${esc(d.title ?? "")}</div>
    <div style="position:absolute;left:${1380 - OX}px;top:${300 - OY}px;width:160px;height:48px;border-radius:24px;background:${acc};display:flex;align-items:center;justify-content:center"><svg width="26" height="26" viewBox="0 0 24 24" fill="#fff"><path d="M7 4.5v15l13-7.5z"/></svg></div>
    <div style="position:absolute;left:100px;right:700px;bottom:148px;height:2px;background:#ECECF1"></div>${bars}${rows}</div>`;
  return { html, animate: (anim, t0) => (d.bars ?? []).forEach((_, i) => anim.to(`#${id}-b${i}`, "scaleY", 0, 1, t0 + 0.25 + i * 0.06, 0.6, "power3.out")) };
}

/**
 * agent_list geometry: the title and one row per agent as a block centred in the window and scaled to fill about
 * 70% of its height (at most 1.5×), so the list never sits small in a corner and a camera push-in frames all of it.
 * @returns { s, block: [x, y, w, h], title: [x, y, w, h] | null, rows: [[x, y, w, h], …] } canvas px
 */
export function agentListLayout(d) {
  const agents = d.agents ?? [];
  const n = Math.max(1, agents.length);
  const PITCH = 112, ICON = 72, FONT = 38, GAP = 30, TITLE_H = d.title ? 110 : 0, TITLE_FONT = 46;
  // width of the widest row / the title at the base size (Inter averages ~0.56 em a character at these weights)
  const nameW = Math.max(0, ...agents.map((a) => [...(a.name ?? "")].length * 0.56 * FONT));
  const titleW = d.title ? [...d.title].length * 0.58 * TITLE_FONT : 0;
  const w0 = Math.max(ICON + GAP + nameW, titleW, 420), h0 = TITLE_H + n * PITCH;
  const s = Math.min(1.5, (900 * 0.7) / h0, (1600 - 2 * 120) / w0);
  const w = w0 * s, h = h0 * s;
  const x = 160 + (1600 - w) / 2, y = 90 + (900 - h) / 2;
  const r = (v) => Math.round(v);
  return {
    s, font: FONT * s, icon: ICON * s, gap: GAP * s, titleFont: TITLE_FONT * s,
    block: [r(x), r(y), r(w), r(h)],
    title: d.title ? [r(x), r(y), r(w), r(TITLE_H * s)] : null,
    rows: Array.from({ length: agents.length }, (_, i) => [r(x), r(y + (TITLE_H + i * PITCH) * s), r(w), r(PITCH * s)]),
  };
}

function agentList(d, ctx, id) {
  const L = agentListLayout(d);
  const rows = (d.agents ?? []).map((a, i) => {
    const src = a.icon?.startsWith("builtin:icon/") ? null : ctx.asset(a.icon);
    const isz = L.icon, rad = 20 * L.s;
    const icon = src ? `<img src="${src}" style="width:${isz}px;height:${isz}px;border-radius:${rad}px;object-fit:cover;flex:none" alt="">`
      : `<div style="width:${isz}px;height:${isz}px;border-radius:${rad}px;background:${ctx.pal.accentSoft};display:flex;align-items:center;justify-content:center;flex:none">${iconSVG(ctx, a.icon, { size: Math.round(40 * L.s), color: ctx.pal.accent })}</div>`;
    const [x, y, , h] = L.rows[i];
    return `<div id="${id}-a${i}" style="position:absolute;left:${x - OX}px;top:${y - OY}px;height:${h}px;display:flex;align-items:center;gap:${L.gap}px;opacity:0">${icon}<div style="font-size:${L.font}px;font-weight:500;white-space:nowrap">${esc(a.name)}</div></div>`;
  }).join("");
  const title = L.title ? `<div style="position:absolute;left:${L.title[0] - OX}px;top:${L.title[1] - OY}px;height:${L.title[3]}px;display:flex;align-items:center;font-size:${L.titleFont}px;font-weight:600;white-space:nowrap">${esc(d.title)}</div>` : "";
  const html = `<div class="cmp">${title}${rows}</div>`;
  return { html, animate: (anim, t0) => (d.agents ?? []).forEach((_, i) => reveal(anim, `#${id}-a${i}`, t0 + 0.25 + i * 0.12)) };
}

function promptBox(d, ctx, id) {
  const html = `<div class="cmp" style="background:#FBFBFD">
    <div style="position:absolute;left:${420 - OX}px;top:${430 - OY}px;font-size:34px;font-weight:500;color:#6B6B76">${esc(d.label ?? "")}</div>
    <div style="position:absolute;left:${420 - OX}px;top:${520 - OY}px;width:1080px;height:80px;border-radius:22px;background:#fff;border:2px solid #E4E4EA;box-shadow:0 8px 30px rgba(0,0,0,.05);display:flex;align-items:center;padding:0 28px;font-size:32px;color:#9A9AA6">${esc(d.text ?? "")}</div>
  </div>`;
  return { html, animate: () => {} };
}

const COMPONENTS = { chat, checklist, task_card: taskCard, dashboard, agent_list: agentList, prompt_box: promptBox };

export function renderComponent(name, data, ctx, id) {
  const f = COMPONENTS[name];
  if (!f) throw new Error(`unknown component ${name}`);
  return f(data ?? {}, ctx, id);
}
