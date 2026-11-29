// broll_caption — full-bleed b-roll <video> (a direct child of the composition root, as HyperFrames
// requires) with a slow push-in; left-aligned captions at x=153: line 1 white, line 2 (+1 beat)
// in the dark-background accent; a 0→35% black gradient keeps them readable.
import { layoutBlock, lineHTML, lineItem, wordReveal, W, SAFE, WORD_IN } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";
import { accentAgainst, mix } from "../../scripts/lib/tokens.mjs";

const SIZE = 104, X = 153, BASE1 = 520, PITCH = 122;

/** Caption lines; `maxWidth` = room from x = 153 to whatever sits on their right (the safe edge, a phone …). */
export const captionMeasures = (shot, ctx, maxWidth = W - SAFE - X) => shot.lines.map((l, i) => lineItem(`${shot.id}:l${i}`, l.text, {
  size: SIZE, weight: 500, lineHeight: 1.1, lang: ctx.lang,
  fit: { maxWidth, minScale: 0.8, group: `${shot.id}:lines`, where: `shot ${shot.id}.lines[${i}]` },
}));
export const measures = (shot, ctx) => captionMeasures(shot, ctx);

/** Caption block shared with device_on_plate. */
export function captions(shot, ctx, { at1, at2, x = X, base1 = BASE1, bg = null }) {
  const { anim, pal } = ctx;
  // line 2 is in the accent for dark backgrounds; over a known background it keeps the hue at a lightness that reads at 3:1
  const accent2 = bg ? accentAgainst(pal.accentDark, bg, 3).hex : pal.accentDark;
  const lines = layoutBlock(ctx, shot.lines.map((l, i) => ({ key: `${shot.id}:l${i}`, text: l.text, accent: [], tokens: tokenize(l.text, ctx.lang) })), { align: "left", left: x });
  lines.forEach((l, i) => { l.top = base1 + i * PITCH - l.baseline; });
  const ids = lines.map((_, i) => `${shot.id}-l${i}`);
  const html = lines.map((l, i) => lineHTML(l, ids[i], { color: "#9A9AA0", weight: 500 })).join("");
  let end = wordReveal(anim, [lines[0]], [ids[0]], { at: at1, pre: "#9A9AA0", ink: "#FFFFFF", accent: "#FFFFFF", centre: false });
  if (lines[1]) {
    const second = { ...lines[1], tokens: lines[1].tokens.map((t) => ({ ...t, accent: true })) };
    end = wordReveal(anim, [second], [ids[1]], { at: Math.max(at2, end - WORD_IN + 0.125), pre: "#9A9AA0", ink: "#FFFFFF", accent: accent2, centre: false });
  }
  return { html, end };
}

export function render(shot, ctx) {
  const { t0, t1, anim } = ctx;
  const id = shot.id;
  const src = ctx.asset(shot.clip);
  // the captions sit over the clip's left middle, under the bottom gradient's first few per cent
  const under = ctx.meanColour?.(shot.clip, [0.05, 0.42, 0.5, 0.62]);
  const cap = captions(shot, ctx, { at1: t0 + 0.3, at2: ctx.tb(1), bg: under ? mix(under, "#000000", 0.08) : null });
  const html = `<div class="bg" style="background:linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,0.35) 100%)"></div>${cap.html}`;
  const vid = `${id}-clip`;
  anim.to(`#${vid}`, "scale", 1, 1.05, t0, t1 - t0, "none");
  const root = [({ start, duration, z, track }) => `<video id="${vid}" class="clip" src="${src}" data-start="${start}" data-duration="${duration}" data-media-start="0" data-track-index="${track}" muted playsinline style="position:absolute;left:0;top:0;width:1920px;height:1080px;object-fit:cover;z-index:${z}"></video>`];
  return { html, settled: cap.end, root, rootSelectors: [`#${vid}`] };
}
