// pill_burst — a white pill pops in (spring), its text steps every beat with an elastic width
// change, tilts −8° (+2.5b), flips to black (+3b), then characters burst out from behind on two
// seeded ellipses and float. Off-frame characters are marked decor and, like the end card's, show at least 70% of
// themselves.
import { bgHTML, esc, float, lineItem, mulberry32, shotSeed, r3, W, H, SAFE_W, measuredAttr } from "./_kit.mjs";
import { DECOR_AIM, decorQuad, insideShare } from "./end_card.mjs";

const PH = 174, FS = 96, PAD = 64;
const SPRING = { fn: "spring", k: 180, c: 14, m: 1, span: 1.2 };

export const measures = (shot, ctx) => shot.steps.map((s, i) => lineItem(`${shot.id}:s${i}`, s, {
  size: FS, weight: 600, lineHeight: 1, lang: ctx.lang, extraTokens: [{ text: s, core: s }],
  fit: { maxWidth: SAFE_W - 2 * PAD, minScale: 0.75, group: `${shot.id}:steps`, where: `shot ${shot.id}.steps[${i}]` },
}));

export function render(shot, ctx) {
  const { anim, t0, t1, pal } = ctx;
  const id = shot.id;
  const widths = shot.steps.map((_, i) => ctx.M.get(`${id}:s${i}`).width + 2 * PAD);
  const rnd = mulberry32(shotSeed(ctx.seed, id));
  const n = shot.burst.length;
  // two ellipses around the pill; angles evenly spread with seeded jitter
  const items = shot.burst.map((ref, i) => {
    const ring = i % 2, ang = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const rx = ring ? 860 : 600, ry = ring ? 470 : 330;
    const size = ring ? 150 + rnd() * 60 : 190 + rnd() * 70;
    let x = W / 2 + Math.cos(ang) * rx - size / 2, y = H / 2 + Math.sin(ang) * ry - size / 2;
    const rot = (rnd() - 0.5) * 40, d = ctx.assetSize?.(ref), aspect = d && d.h ? d.w / d.h : 1;
    // like the end card's decor, a character hanging off the frame still shows most of itself (never a fragment)
    for (let k = 0; k < 200 && insideShare(decorQuad({ x, y, size, rot }, aspect)) < DECOR_AIM; k++) {
      x += Math.sign(W / 2 - size / 2 - x) * 4; y += Math.sign(H / 2 - size / 2 - y) * 4;
    }
    const off = x < 0 || y < 0 || x + size > W || y + size > H;
    return { ref, src: ctx.asset(ref), x, y, size, rot, off, phase: rnd(), aspect };
  });
  const burstHTML = items.map((it, i) => `<div id="${id}-b${i}" class="decor"${it.off ? ` data-qa="decor" data-aspect="${r3(it.src ? it.aspect : 1)}"` : ""} data-layout-allow-overflow style="left:${r3(it.x)}px;top:${r3(it.y)}px;width:${r3(it.size)}px;height:${r3(it.size)}px"><div class="decor-r" style="transform:rotate(${r3(it.rot)}deg)"><div id="${id}-b${i}f" class="decor-f" style="opacity:0">${it.src ? `<img src="${it.src}" style="width:100%;height:100%;object-fit:contain" alt="">` : `<div class="tile" style="background:${pal.accent}"></div>`}</div></div></div>`).join("");
  // each step in the size and weight it was measured with (CJK steps are measured at 0.92× like every line)
  const texts = shot.steps.map((s, i) => { const m = ctx.M.get(`${id}:s${i}`); return `<div id="${id}-t${i}" class="pill-t"${measuredAttr(m)} style="opacity:${i === 0 ? 1 : 0};color:#111;font-size:${r3(m.size)}px;font-weight:${m.weight}">${esc(s)}</div>`; }).join("");
  const html = `${bgHTML(ctx.bgFor(shot), ctx)}${burstHTML}
  <div id="${id}-pill" class="pill" data-qa-bg="#111111" style="left:${W / 2}px;top:${H / 2}px;opacity:0">
    <div id="${id}-pbg" class="pill-bg" style="width:${r3(widths[0])}px;height:${PH}px;left:${r3(-widths[0] / 2)}px;top:${-PH / 2}px;border-radius:${PH / 2}px;background:#FFFFFF"></div>
    ${texts}
  </div>`;
  const P = `#${id}-pill`, BG = `#${id}-pbg`;
  anim.to(P, "opacity", 0, 1, t0, 0.08, "none");
  anim.to(P, "scale", 0.6, 1, t0, 0.8, SPRING);
  // steps: every beat the text swaps and the pill width springs to the new size
  shot.steps.forEach((_, i) => {
    if (i === 0) return;
    const at = ctx.tb(i);
    anim.to(`#${id}-t${i - 1}`, "opacity", 1, 0, at, 0.12, "none");
    anim.to(`#${id}-t${i}`, "opacity", 0, 1, at + 0.06, 0.15, "none");
    anim.to(BG, "width", widths[i - 1], widths[i], at, 0.55, "back.out(1.6)");
    anim.to(BG, "x", -(widths[i - 1] - widths[0]) / 2, -(widths[i] - widths[0]) / 2, at, 0.55, "back.out(1.6)");
  });
  const last = shot.steps.length - 1;
  const tilt = ctx.tb(2.5), flip = ctx.tb(3), burst = ctx.tb(3.25);
  anim.to(P, "rotation", 0, -8, tilt, 0.35, "back.out(2)");
  anim.to(BG, "backgroundColor", "#FFFFFF", "#111111", flip, 0.15, "none");
  anim.to(`#${id}-t${last}`, "color", "#111111", "#FFFFFF", flip, 0.15, "none");
  items.forEach((it, i) => {
    const at = burst + i * 0.03;
    anim.to(`#${id}-b${i}f`, "opacity", 0, 1, at, 0.12, "none");
    anim.to(`#${id}-b${i}f`, "scale", 0, 1, at, 0.9, SPRING);
    anim.to(`#${id}-b${i}`, "x", W / 2 - it.x - it.size / 2, 0, at, 0.6, "power3.out");
    anim.to(`#${id}-b${i}`, "y", H / 2 - it.y - it.size / 2, 0, at, 0.6, "power3.out");
    float(anim, `#${id}-b${i}`, { from: at + 0.6, until: t1, amp: 6, period: 2.6, phase: it.phase });
  });
  return { html, settled: Math.min(t1 - 0.05, burst + n * 0.03 + 0.9) };
}
