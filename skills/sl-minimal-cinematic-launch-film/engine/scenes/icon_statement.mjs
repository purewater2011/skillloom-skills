// icon_statement — a row of 64px icons in rounded tiles (32px apart) popping in one by one (back.out, 0.06s apart)
// and a 56px line below. The focus (the icon on a white shadowed tile at 1.25×) follows the line: when the line has
// one phrase per icon ("IDE plugins. CLI tools. Scripts." with three icons) the phrases reveal one beat apart and the
// focus moves with them; otherwise it steps along the row, one icon per beat. `focus_index: n` pins it on one icon,
// `focus_index: [i, j, …]` names the icon for each phrase.
import { bgHTML, centreShift, colourTween, iconSVG, layoutBlock, lineHTML, lineItem, wordReveal, W, SAFE_W, WORD_IN, STAGGER } from "./_kit.mjs";
import { phraseStarts, tokenize } from "../../scripts/lib/words.mjs";

const ICON = 64, TILE = 112, GAP = 32, LINE = 56;
const TILE_BG = "rgba(0,0,0,0.04)", FOCUS_BG = "rgba(255,255,255,1)";
const SHADOW_OFF = "0 0px 0px rgba(0,0,0,0)", SHADOW_ON = "0 14px 36px rgba(0,0,0,0.14)";

export const measures = (shot, ctx) => [lineItem(`${shot.id}:l0`, shot.line.text, { size: LINE, weight: 500, lang: ctx.lang, fit: { maxWidth: SAFE_W, minScale: 0.8, where: `shot ${shot.id}.line` } })];

/**
 * How the focus moves. @returns { mode: "pinned"|"phrases"|"sweep"|"none", steps: [{ icon, phrase? }] , phrases: token start indices }
 */
export function focusPlan(shot, lang = "en") {
  const n = shot.icons.length;
  const starts = phraseStarts(tokenize(shot.line.text, lang));
  const f = shot.focus_index;
  if (typeof f === "number") return { mode: f < n ? "pinned" : "none", steps: f < n ? [{ icon: f }] : [], phrases: starts };
  if (Array.isArray(f)) return { mode: "phrases", steps: f.map((icon, k) => ({ icon, phrase: k })).filter((s) => s.icon < n && s.phrase < starts.length), phrases: starts };
  if (n > 1 && starts.length === n) return { mode: "phrases", steps: starts.map((_, k) => ({ icon: k, phrase: k })), phrases: starts };
  return { mode: n > 1 ? "sweep" : "pinned", steps: n > 1 ? Array.from({ length: n }, (_, k) => ({ icon: k })) : [{ icon: 0 }], phrases: starts };
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const id = shot.id;
  const n = shot.icons.length;
  const rowW = n * TILE + (n - 1) * GAP;
  const x0 = (W - rowW) / 2, y = 400;
  const tiles = shot.icons.map((ref, i) => {
    const src = ref.startsWith("builtin:icon/") ? null : ctx.asset(ref);
    const inner = src ? `<img src="${src}" style="width:${ICON}px;height:${ICON}px;object-fit:contain" alt="">` : iconSVG(ctx, ref, { size: ICON, color: pal.ink });
    return `<div id="${id}-ic${i}" class="icon-tile" style="left:${x0 + i * (TILE + GAP)}px;top:${y}px;width:${TILE}px;height:${TILE}px;background:${TILE_BG};opacity:0">${inner}</div>`;
  }).join("");
  const [line] = layoutBlock(ctx, [{ key: `${id}:l0`, text: shot.line.text, accent: shot.line.accent, tokens: tokenize(shot.line.text, ctx.lang) }], { cy: 640 });
  const lineId = `${id}-l0`;
  const html = `${bgHTML(ctx.bgFor(shot), ctx)}${tiles}${lineHTML(line, lineId, { color: pal.pre, weight: 500 })}`;
  const popEnd = [];
  shot.icons.forEach((_, i) => {
    anim.to(`#${id}-ic${i}`, "opacity", 0, 1, t0 + 0.05 + i * 0.06, 0.15, "none");
    anim.to(`#${id}-ic${i}`, "scale", 0.3, 1, t0 + 0.05 + i * 0.06, 0.45, "back.out(2.2)");
    popEnd.push(t0 + 0.05 + i * 0.06 + 0.45);
  });
  const plan = focusPlan(shot, ctx.lang);
  const revealAt = t0 + 0.25 + n * 0.06;
  let end;
  // when, for each step, the focus arrives
  const arrive = [];
  if (plan.mode === "phrases") {
    // phrases one beat apart, each word by word; the line stays centred on what is visible (as wordReveal does)
    const starts = plan.phrases;
    const times = [];
    let t = revealAt;
    starts.forEach((s, k) => {
      const at = k === 0 ? revealAt : Math.max(t, revealAt + (ctx.tb(k) - ctx.tb(0)));
      const stop = starts[k + 1] ?? line.tokens.length;
      for (let j = s; j < stop; j++) times[j] = at + (j - s) * STAGGER;
      t = at + (stop - s) * STAGGER;
      const step = plan.steps.find((x) => x.phrase === k);
      if (step) arrive.push({ icon: step.icon, at });
    });
    end = revealAt;
    line.tokens.forEach((tok, j) => {
      const sel = `#${lineId}-t${j}`, tt = times[j];
      anim.to(sel, "opacity", 0, 1, tt, WORD_IN, "power2.out");
      anim.to(sel, "y", 12, 0, tt, WORD_IN, "power2.out");
      anim.to(sel, "filter", "blur(6px)", "blur(0px)", tt, WORD_IN, "power2.out");
      colourTween(anim, sel, tok, { pre: pal.pre, ink: pal.ink, accent: pal.accent, at: tt });
      end = Math.max(end, tt + WORD_IN);
      if (j === 0) return;
      // recentring: linear while a phrase is being read, eased into the pause after its last word
      const next = times[j + 1];
      const inPhrase = next != null && next - tt <= STAGGER + 1e-6;
      const dur = next == null ? WORD_IN : inPhrase ? STAGGER : Math.min(WORD_IN, next - tt);
      anim.to(`#${lineId}`, "x", centreShift(line, j - 1), centreShift(line, j), tt, dur, inPhrase ? "none" : "power2.out");
    });
  } else {
    end = wordReveal(anim, [line], [lineId], { at: revealAt, pre: pal.pre, ink: pal.ink, accent: pal.accent });
    if (plan.mode === "pinned") arrive.push({ icon: plan.steps[0].icon, at: ctx.tb(1) });
    if (plan.mode === "sweep") plan.steps.forEach((s, k) => arrive.push({ icon: s.icon, at: ctx.tb(1) + (ctx.tb(1 + k) - ctx.tb(1)) }));
  }
  // focus chain per tile: on when it arrives, off when the next one arrives (never before the tile has popped in)
  let last = null;
  arrive.forEach((a, k) => {
    const on = Math.max(a.at, popEnd[a.icon]);
    if (last && last.icon !== a.icon) {
      const off = Math.max(on, last.on + 0.36);
      anim.to(`#${id}-ic${last.icon}`, "scale", 1.25, 1, off, 0.3, "power2.inOut");
      anim.to(`#${id}-ic${last.icon}`, "backgroundColor", FOCUS_BG, TILE_BG, off, 0.3, "none");
      anim.to(`#${id}-ic${last.icon}`, "boxShadow", SHADOW_ON, SHADOW_OFF, off, 0.3, "none");
    }
    if (last && last.icon === a.icon) return;
    const at = last ? Math.max(on, last.on + 0.36) : on;
    anim.to(`#${id}-ic${a.icon}`, "scale", 1, 1.25, at, 0.35, "back.out(2)");
    anim.to(`#${id}-ic${a.icon}`, "backgroundColor", TILE_BG, FOCUS_BG, at, 0.3, "none");
    anim.to(`#${id}-ic${a.icon}`, "boxShadow", SHADOW_OFF, SHADOW_ON, at, 0.3, "none");
    last = { icon: a.icon, on: at };
    end = Math.max(end, at + 0.35);
    void k;
  });
  return { html, settled: Math.max(end, ctx.tb(1) + 0.4) };
}
