// plate_title — landscape plate drifting 1.00→1.06 (linear) under a white ~146px title whose words
// go from translucent to white; block centre y≈470.
import { layoutBlock, lineHTML, pickTitle, plateHTML, titleItems, wordReveal, W } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";

const SIZE = 146, CY = 470, MAX_W = W - 2 * 120;
const SHADOW = "0 2px 24px rgba(0,0,0,.25)";

export const measures = (shot, ctx) => titleItems(`${shot.id}:title`, shot.title.text, { size: SIZE, weight: 500, lang: ctx.lang, maxWidth: MAX_W, minScale: 0.75, where: `shot ${shot.id}.title` });

export function render(shot, ctx) {
  const { anim, t0, t1 } = ctx;
  const id = shot.id;
  const picked = pickTitle(ctx, `${id}:title`, shot.title.text, MAX_W);
  const lines = layoutBlock(ctx, picked.map((p) => ({ ...p, accent: [], tokens: tokenize(p.text, ctx.lang) })), { cy: CY });
  const ids = lines.map((_, i) => `${id}-l${i}`);
  const html = `${plateHTML(ctx, shot.plate, `${id}-plate`)}
  <div style="position:absolute;inset:0;text-shadow:${SHADOW}">${lines.map((l, i) => lineHTML(l, ids[i], { color: "rgba(255,255,255,0.4)", weight: 500 })).join("")}</div>`;
  anim.to(`#${id}-plate`, "scale", 1, 1.06, t0, t1 - t0, "none");
  const end = wordReveal(anim, lines, ids, { at: t0 + 0.1, pre: "rgba(255,255,255,0.4)", ink: "#FFFFFF", accent: "#FFFFFF", blur: 4 });
  return { html, settled: end };
}
