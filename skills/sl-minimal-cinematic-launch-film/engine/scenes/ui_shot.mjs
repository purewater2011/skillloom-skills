// ui_shot — a real screenshot in a window/browser frame, or a rebuilt component, under a camera
// that pushes in on regions (interpolated in (cx, cy, log S)), plus a cursor that travels and
// clicks, typed text (with optional cover block), highlights and badges.
//
// Coordinates: screenshot sources use the screenshot's own device px; rebuilt sources use the
// 1920×1080 canvas. Research targets (el:N, copy:N, sec:N) are converted from rect_css: (x − offset) × dpr.
// A camera key frames `rect` (or `target`, converted here) at S = min(1600/w, 900/h), centred: the frame shows the
// source region of 1920/S × 1080/S around the rect's centre (scripts/lib/framing.mjs).
import { bgHTML, esc, lineItem, measuredAttr, r3 } from "./_kit.mjs";
import { renderComponent } from "../components/index.mjs";
import { cssToPx, fitScale, rectCentre as centre, researchBoxes, researchItem, targetRect as frameTarget } from "../../scripts/lib/framing.mjs";

/** Default gap between a highlight and its target: about this many px of the 1080p frame. */
export const HIGHLIGHT_GAP = 8;

/**
 * Gap on each side of a highlight (source px): HIGHLIGHT_GAP screen px at camera scale S, reduced where a neighbouring
 * research box (another line, a button …) is closer, so the outline neither bites the target's first and last letters
 * nor reaches over the next line. An explicit `expand` is used as written on every side.
 * @returns [left, top, right, bottom]
 */
export function highlightGaps(r, { expand, S = 1, stroke = 3, boxes = [], targetId = null } = {}) {
  if (expand != null) return [expand, expand, expand, expand];
  const want = HIGHLIGHT_GAP / S;
  const [x0, y0, x1, y1] = [r[0], r[1], r[0] + r[2], r[1] + r[3]];
  const gaps = [want, want, want, want];
  for (const b of boxes) {
    if (targetId && b.id === targetId) continue;
    const [bx0, by0, bx1, by1] = b.box;
    if (bx0 >= x0 - 0.5 && by0 >= y0 - 0.5 && bx1 <= x1 + 0.5 && by1 <= y1 + 0.5) continue; // inside the target
    const overlapsY = by0 < y1 + want + stroke && by1 > y0 - want - stroke;
    const overlapsX = bx0 < x1 + want + stroke && bx1 > x0 - want - stroke;
    // room before the outline would reach the neighbour (its stroke and 1 px included)
    if (overlapsY && bx1 <= x0 + 0.5) gaps[0] = Math.min(gaps[0], x0 - bx1 - stroke - 1);
    if (overlapsY && bx0 >= x1 - 0.5) gaps[2] = Math.min(gaps[2], bx0 - x1 - stroke - 1);
    if (overlapsX && by1 <= y0 + 0.5) gaps[1] = Math.min(gaps[1], y0 - by1 - stroke - 1);
    if (overlapsX && by0 >= y1 - 0.5) gaps[3] = Math.min(gaps[3], by0 - y1 - stroke - 1);
  }
  return gaps.map((g) => Math.max(0, g));
}

const CURSOR_SVG = `<svg width="30" height="44" viewBox="0 0 30 44" style="display:block;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))"><path d="M2 2 L2 34 L10 26.5 L15.5 39.5 L21 37 L15.6 24.5 L26 24.5 Z" fill="#111" stroke="#fff" stroke-width="2.4" stroke-linejoin="round"/></svg>`;

/** Source geometry: size, dpr, and how to map research rect_css → source px. */
function sourceInfo(shot, ctx) {
  if (shot.source.kind === "rebuilt") return { size: [1920, 1080], dpr: 1, toPx: null, defaultRect: [160, 90, 1600, 900] };
  const rel = shot.source.image.replace(/^research:/, "");
  const info = ctx.ix.shotSizes.get(rel);
  const dim = info?.size ?? (() => { const d = ctx.assetSize(shot.source.image); return [d.w, d.h]; })();
  const dpr = info?.dpr ?? 1, off = info?.offset ?? [0, 0];
  const toPx = (r) => cssToPx(r, { dpr, offset: off });
  return { size: dim, dpr, offset: off, toPx, defaultRect: [0, 0, dim[0], dim[1]], page: info?.page };
}

/** "rect:x,y,w,h" or a research item (el:N, copy:N, sec:N) → source px. */
function targetRect(target, shot, ctx, src) {
  if (!target) return null;
  if (target.startsWith("rect:")) return target.slice(5).split(",").map(Number);
  if (/^(el|copy|sec):/.test(target)) {
    const it = researchItem(ctx.ix, target);
    if (!it || !src.toPx) throw new Error(`shot ${shot.id}: cannot resolve ${target}`);
    return src.toPx(it.rect_css);
  }
  throw new Error(`shot ${shot.id}: bad target ${target}`);
}

function overlayRect(o, shot, ctx, src) {
  return o.rect ?? targetRect(o.target, shot, ctx, src);
}

/**
 * Camera keys with every `target` converted to a rect (validate reports unresolvable targets first); a target key also
 * carries `subject`, what it frames (the items and what the framing took in whole), screenshot px.
 */
export function cameraKeys(shot, ctx, src = sourceInfo(shot, ctx)) {
  return (shot.camera ?? []).map((k) => {
    if (!k.target) return k;
    const { rect, errors, subject, items } = frameTarget(ctx.ix, k.target, { size: src.size, dpr: src.dpr, offset: src.offset, page: src.page, frame: shot.source.frame ?? "window" }, { pad: k.pad ?? 24 });
    if (!rect) throw new Error(`shot ${shot.id}: camera target ${[k.target].flat().join(", ")}: ${errors.join("; ")}`);
    return { ...k, rect, subject, items };
  });
}

/** Typed text is set at most this many times the field's own font size (research font_px): it must look typed there. */
export const TYPE_MAX = 1.25;
/** Without research's font size, a field taller than this (CSS px) is a multi-line box (a textarea): one line is this tall. */
const TALL_CSS = 48;

/**
 * How type_text sets its text in a field (source px): the font size — the field's own (research font_px of the target
 * element) at most TYPE_MAX ×, never more than 0.42 × one line of the field —, where the text starts (the field's
 * padding; a multi-line box is typed into from its top line) and how wide it may run (the field's inner width).
 * @param r    the field, source px
 * @param item the research element (el:N) the overlay targets, or null
 * @returns { size, padL, padT, maxWidth, tall, radius }
 */
export function typeTextBox(r, item, dpr = 1, { rebuilt = false } = {}) {
  const page = item?.font_px ? item.font_px * dpr : null;
  const line = item?.line_px ? item.line_px * dpr : page ? page * 1.25 : null;
  // rebuilt components draw one-line inputs at canvas scale; a screenshot's field is multi-line when it is taller than two lines
  const tall = !rebuilt && (line ? r[3] > 2.2 * line : r[3] > TALL_CSS * dpr * 1.4);
  const lineBox = tall ? (line ? line * 1.6 : TALL_CSS * dpr) : r[3];
  const size = Math.max(8, Math.round(Math.min(0.42 * lineBox, page ? TYPE_MAX * page : Infinity)));
  const pad = item?.pad_css?.length === 4 ? item.pad_css.map((v) => v * dpr) : null;
  const padL = pad ? Math.max(pad[3], 2 * dpr) : lineBox * 0.32, padR = pad ? Math.max(pad[1], 2 * dpr) : lineBox * 0.32;
  const padT = tall ? (pad ? pad[0] : (lineBox - size * 1.2) / 2) : null; // null: centred on the field
  return { size, padL, padT, maxWidth: Math.max(1, r[2] - padL - padR - Math.max(2, size / 14)), tall, radius: tall ? Math.min(r[3] / 2.6, 12 * dpr) : r[3] / 2.6 };
}

/** The research element a type_text overlay targets (el:N / copy:N), for its font size and padding. */
const typeTarget = (o, ctx) => (/^(el|copy):/.test(o.target ?? "") ? ctx.ix?.ids?.get(o.target) ?? null : null);

export function measures(shot, ctx) {
  const src = sourceInfo(shot, ctx);
  return (shot.overlays ?? []).flatMap((o, k) => {
    if (o.kind !== "type_text" || !o.text) return [];
    const r = overlayRect(o, shot, ctx, src);
    const T = typeTextBox(r, typeTarget(o, ctx), src.dpr, { rebuilt: shot.source.kind === "rebuilt" });
    // the typed line must stay inside the field: a little too long shrinks (down to 0.8×), longer is an error
    return [lineItem(`${shot.id}:ov${k}`, o.text, { size: T.size, lineHeight: 1.2, lang: ctx.lang, chars: true, extraTokens: [{ text: o.text, core: o.text }],
      fit: { maxWidth: T.maxWidth, minScale: 0.8, where: `shot ${shot.id}.overlays[${k}] (type_text in a ${Math.round(r[2])}×${Math.round(r[3])} field)` } })];
  });
}

/** Window or browser chrome around a screenshot (source px). */
function frameHTML(shot, ctx, src, img) {
  const [w, h] = src.size;
  const d = src.dpr;
  const kind = shot.source.frame ?? "window";
  const radius = 12 * d;
  if (kind === "none") return `<div class="win" style="left:0;top:0;width:${w}px;height:${h}px;border-radius:${radius}px;box-shadow:0 ${30 * d}px ${90 * d}px rgba(16,24,40,.22)"><img src="${img}" style="display:block;width:${w}px;height:${h}px" alt=""></div>`;
  const bar = (kind === "browser" ? 44 : 30) * d;
  const dots = ["#FF5F57", "#FEBC2E", "#28C840"].map((c) => `<div class="win-dot" style="width:${12 * d}px;height:${12 * d}px;background:${c}"></div>`).join("");
  // browser chrome: the address field is part of the window frame and scales with the screenshot (like the
  // screenshot's own text), so QA exempts it from the 28px rule (data-qa="chrome")
  const url = kind === "browser" ? `<div data-qa="chrome" style="margin-left:${40 * d}px;height:${26 * d}px;flex:1;max-width:${w * 0.5}px;border-radius:${13 * d}px;background:#fff;display:flex;align-items:center;padding:0 ${14 * d}px;font-size:${13 * d}px;color:#6B6B76">${esc(new URL(ctx.sb.meta.source_url).host)}</div>` : "";
  return `<div class="win" style="left:0;top:${-bar}px;width:${w}px;height:${h + bar}px;border-radius:${radius}px;box-shadow:0 ${30 * d}px ${90 * d}px rgba(16,24,40,.22),0 0 0 ${d}px rgba(16,24,40,.08)">
    <div class="win-bar" style="height:${bar}px;padding-left:${16 * d}px;gap:${8 * d}px">${dots}${url}</div>
    <img src="${img}" style="position:absolute;left:0;top:${bar}px;display:block;width:${w}px;height:${h}px" alt=""></div>`;
}

export function render(shot, ctx) {
  const { anim, t0, t1, pal } = ctx;
  const id = shot.id;
  const src = sourceInfo(shot, ctx);
  const dark = shot.background === "dark";
  let content, cmpAnim = null;
  if (shot.source.kind === "rebuilt") {
    const c = renderComponent(shot.source.component, shot.source.data, ctx, id);
    content = c.html;
    cmpAnim = c.animate;
  } else content = frameHTML(shot, ctx, src, ctx.asset(shot.source.image));

  // ---- camera ----
  const keys = (shot.camera?.length ? cameraKeys(shot, ctx, src) : [{ at_beat: 0, rect: src.defaultRect }]).slice().sort((a, b) => a.at_beat - b.at_beat);
  const segs = [];
  let cur = { c: centre(keys[0].rect), S: fitScale(keys[0].rect), at: t0 };
  const start = cur;
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    const a = ctx.tb(k.at_beat), dur = ctx.tb(k.at_beat + (k.duration_beats ?? 2)) - a;
    const next = { c: centre(k.rect), S: fitScale(k.rect), at: a + dur };
    segs.push({ from: cur, to: next, at: a, dur, ease: k.ease ?? "sine.inOut" });
    cur = next;
  }
  const P = `#${id}-camp`, Sx = `#${id}-cams`;
  anim.to(P, "x", -start.c[0], -start.c[0], t0, 0.001);
  anim.to(P, "y", -start.c[1], -start.c[1], t0, 0.001);
  anim.to(Sx, "scale", start.S, start.S, t0, 0.001);
  for (const s of segs) {
    anim.to(P, "x", -s.from.c[0], -s.to.c[0], s.at, s.dur, s.ease);
    anim.to(P, "y", -s.from.c[1], -s.to.c[1], s.at, s.dur, s.ease);
    anim.to(Sx, "scale", s.from.S, s.to.S, s.at, s.dur, { fn: "logScale", base: s.ease, r: s.to.S / s.from.S });
  }
  /** camera scale at absolute time t (exact at key ends; geometric mean inside a move). */
  const scaleAt = (t) => {
    let S = start.S;
    for (const s of segs) { if (t >= s.at + s.dur) S = s.to.S; else if (t > s.at) return Math.sqrt(s.from.S * s.to.S); }
    return S;
  };

  // ---- overlays (in camera space) ----
  const overlays = [];
  (shot.overlays ?? []).forEach((ov, k) => {
    let o = ov;
    const r = overlayRect(o, shot, ctx, src);
    const at = ctx.tb(o.at_beat);
    const oid = `${id}-ov${k}`;
    if (o.kind === "type_text") {
      // rebuilt inputs already show a placeholder: cover it unless the storyboard chose a colour
      if (!o.cover && shot.source.kind === "rebuilt") o = { ...o, cover: "#FFFFFF" };
      const m = ctx.M.get(`${id}:ov${k}`);
      const fs = m.size; // measured size (CJK at 0.92×): the characters sit at measured offsets
      const T = typeTextBox(r, typeTarget(o, ctx), src.dpr, { rebuilt: shot.source.kind === "rebuilt" });
      const top = r[1] + (T.padT ?? (r[3] - m.height) / 2);
      const chars = [...o.text];
      // the field (QA: the typed text stays inside it and inside the frame)
      const field = `<div id="${oid}-box" class="ov" data-qa-box style="left:${r3(r[0])}px;top:${r3(r[1])}px;width:${r3(r[2])}px;height:${r3(r[3])}px;visibility:hidden"></div>`;
      const cover = o.cover ? `<div id="${oid}-cv" class="ov" style="left:${r[0]}px;top:${r[1]}px;width:${r[2]}px;height:${r[3]}px;border-radius:${r3(T.radius)}px;background:${o.cover};opacity:0"></div>` : "";
      const spans = chars.map((c, i) => `<span id="${oid}-c${i}" class="ov-ch" style="left:${r3(m.chars[i])}px;opacity:0">${esc(c)}</span>`).join("");
      const caretH = fs * 1.15;
      overlays.push(`${field}${cover}<div class="ov" data-qa-in="${oid}-box"${measuredAttr(m)} style="left:${r3(r[0] + T.padL)}px;top:${r3(top)}px;height:${m.height}px;font-size:${fs}px;font-weight:${m.weight};line-height:${m.height}px;color:#1C1C24">${spans}
        <div id="${oid}-caret" class="ov" style="left:0;top:${(m.height - caretH) / 2}px;width:${Math.max(2, fs / 14)}px;height:${caretH}px;background:${pal.accent};opacity:0"></div></div>`);
      if (o.cover) anim.to(`#${oid}-cv`, "opacity", 0, 1, at - 0.15, 0.15, "power1.out");
      const cps = o.chars_per_second ?? 32;
      let x = m.chars[0];
      anim.to(`#${oid}-caret`, "x", x, x, at, 0.001);
      chars.forEach((_, i) => {
        const tc = at + i / cps;
        anim.to(`#${oid}-c${i}`, "opacity", 0, 1, tc, 0.001);
        anim.to(`#${oid}-caret`, "x", x, m.chars[i + 1], tc + 0.002, 0.001);
        x = m.chars[i + 1];
      });
      // caret: solid while typing, then blinks (finite segments up to the shot end)
      const typedEnd = at + chars.length / cps;
      anim.to(`#${oid}-caret`, "opacity", 0, 1, at, 0.001);
      let blinkT = typedEnd + 0.25, on = true;
      while (blinkT + 0.5 < t1) { anim.to(`#${oid}-caret`, "opacity", on ? 1 : 0, on ? 0 : 1, blinkT, 0.001); on = !on; blinkT += 0.5; }
    } else if (o.kind === "highlight") {
      // a little air by default (HIGHLIGHT_GAP px of the frame at this camera scale), less on a side where research
      // knows a neighbouring line or element, so the outline neither touches the target's letters nor covers the next
      // line; `expand` sets the gap (rect units) on every side
      const bw = 3 * src.dpr;
      const shotInfo = shot.source.kind === "screenshot" ? { size: src.size, dpr: src.dpr, offset: src.offset, page: src.page } : null;
      const boxes = shotInfo && o.expand == null ? researchBoxes(ctx.ix, shotInfo) : [];
      const [gl, gt, gr, gb] = highlightGaps(r, { expand: o.expand, S: scaleAt(at), stroke: bw, boxes, targetId: /^(el|copy):/.test(o.target ?? "") ? o.target : null });
      const box = [r[0] - gl - bw, r[1] - gt - bw, r[2] + gl + gr + 2 * bw, r[3] + gt + gb + 2 * bw];
      const radius = Math.min(18 * src.dpr, box[3] / 2, box[2] / 2);
      const ex = Math.min(gl, gt, gr, gb);
      const glow = ex > 0 ? `0 0 ${Math.min(24 * src.dpr, Math.max(gl, gt, gr, gb))}px ${pal.accent}66` : "none";
      overlays.push(`<div id="${oid}" class="ov hl" data-rect="${box.map(r3).join(",")}" data-gaps="${[gl, gt, gr, gb].map(r3).join(",")}" style="left:${r3(box[0])}px;top:${r3(box[1])}px;width:${r3(box[2])}px;height:${r3(box[3])}px;border:${bw}px solid ${pal.accent};border-radius:${r3(radius)}px;box-shadow:${glow};opacity:0;transform-origin:50% 50%"></div>`);
      anim.to(`#${oid}`, "opacity", 0, 1, at, 0.3, "power2.out");
      // settle inwards (1.04 → 1) only when there is room outside; a tight box grows into place from inside
      anim.to(`#${oid}`, "scale", ex > 0 ? 1.04 : 0.96, 1, at, 0.3, "power2.out");
    } else if (o.kind === "badge") {
      const S = scaleAt(at);
      const h = 44 / S, f = 22 / S;
      overlays.push(`<div id="${oid}" class="ov" data-qa-in="frame" style="left:${r[0] + r[2] + 8 / S}px;top:${r[1] - h - 8 / S}px;height:${h}px;padding:0 ${16 / S}px;border-radius:${h / 2}px;background:#fff;box-shadow:0 ${6 / S}px ${18 / S}px rgba(0,0,0,.18);font-size:${f}px;font-weight:600;line-height:${h}px;white-space:nowrap;color:#1C1C24;opacity:0;transform-origin:0 100%">${esc(o.text ?? "")}</div>`);
      anim.to(`#${oid}`, "opacity", 0, 1, at, 0.15, "power1.out");
      anim.to(`#${oid}`, "scale", 0.5, 1, at, 0.4, "back.out(2)");
    }
  });

  // ---- cursor (in camera space, counter-scaled so it keeps a constant on-screen size) ----
  let cursorHTML = "";
  const ck = (shot.cursor ?? []).slice().sort((a, b) => a.at_beat - b.at_beat);
  if (ck.length) {
    const C = `#${id}-cur`, CS = `#${id}-curs`, CK = `#${id}-curk`;
    anim.to(CS, "scale", 1 / start.S, 1 / start.S, t0, 0.001);
    for (const s of segs) anim.to(CS, "scale", 1 / s.from.S, 1 / s.to.S, s.at, s.dur, { fn: "logScale", base: s.ease, r: s.from.S / s.to.S });
    const first = centre(targetRect(ck[0].target, shot, ctx, src));
    const arrive0 = ctx.tb(ck[0].at_beat);
    const S0 = scaleAt(Math.max(t0, arrive0 - 0.8));
    let pos = [first[0] + 300 / S0, first[1] + 220 / S0];
    let free = t0;
    const appear = Math.max(t0, arrive0 - 1.0);
    anim.to(C, "opacity", 0, 1, appear, 0.2, "power1.out");
    const ripples = [];
    ck.forEach((k, i) => {
      const tgt = centre(targetRect(k.target, shot, ctx, src));
      const arrive = ctx.tb(k.at_beat);
      const begin = Math.max(free, arrive - 0.7, appear);
      const dur = Math.max(0.15, arrive - begin);
      anim.to(C, "x", pos[0], tgt[0], begin, dur, "power2.inOut");
      anim.to(C, "y", pos[1], tgt[1], begin, dur, "power3.inOut");
      pos = tgt;
      free = arrive + 0.05;
      if (k.click) {
        anim.to(CK, "scale", 1, 0.86, arrive, 0.08, "power1.out");
        anim.to(CK, "scale", 0.86, 1, arrive + 0.08, 0.14, "power1.out");
        const S = scaleAt(arrive), R = 46 / S, rid = `${id}-rp${i}`;
        ripples.push(`<div id="${rid}" class="ripple" style="left:${tgt[0] - R}px;top:${tgt[1] - R}px;width:${2 * R}px;height:${2 * R}px;border:${4 / S}px solid ${pal.accent};opacity:0"></div>`);
        anim.to(`#${rid}`, "opacity", 0.75, 0, arrive, 0.35, "power1.out");
        anim.to(`#${rid}`, "scale", 0.2, 1, arrive, 0.35, "power2.out");
        free = arrive + 0.25;
      }
    });
    // park the cursor before its first move
    anim.to(C, "x", pos === first ? first[0] : first[0] + 300 / S0, first[0] + 300 / S0, t0, 0.001);
    cursorHTML = `${ripples.join("")}<div id="${id}-cur" class="cursor" style="opacity:0"><div id="${id}-curs" class="cursor-s"><div id="${id}-curk" class="cursor-k">${CURSOR_SVG}</div></div></div>`;
    void cursorHTML;
  }

  if (cmpAnim) cmpAnim(anim, t0);
  const bg = shot.background === "brand_gradient" ? "brand_gradient" : dark ? "dark" : ctx.bgFor(shot);
  const html = `${bgHTML(bg, ctx)}
  <div class="cam"><div id="${id}-cams" class="cam-s"><div id="${id}-camp" class="cam-p">
    <div style="position:absolute;left:0;top:0">${content}</div>${overlays.join("")}${cursorHTML}
  </div></div></div>`;
  const lastMove = Math.max(t0, ...segs.slice(0, 2).map((s) => s.at + s.dur));
  // where the camera rests (QA judges a frame of each hold like validate judges the key): from the end of one move to
  // the start of the next, with the key's rect and what it frames
  const holds = [];
  let from = t0;
  keys.forEach((k, i) => {
    const seg = segs[i]; // the move away from key i
    const to = seg ? seg.at : t1;
    if (to - from > 1e-3) holds.push({ from: r3(from), to: r3(to), key: i, rect: k.rect, ...(k.target ? { target: [k.target].flat(), items: k.items.map(r3), subject: k.subject.map(r3) } : {}) });
    if (seg) from = seg.at + seg.dur;
  });
  return { html, settled: Math.min(t1 - 0.1, lastMove + 0.1), ...(shot.source.kind === "screenshot" ? { holds } : {}) };
}
