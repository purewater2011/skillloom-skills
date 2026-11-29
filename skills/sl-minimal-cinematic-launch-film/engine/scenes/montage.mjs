// montage — full-screen screenshots hard-cut on the beat; each item pushes in, pans down/right, or
// holds still. Every image covers the whole frame for its whole move, whatever its aspect ratio (cover + a little
// extra zoom when a pan has no room to travel; scripts/lib/framing.mjs montageFit). Pans never run faster than
// PAN_SPEED (a tall page shows a window of itself, readable), and a pan_right keeps a research screenshot's text in
// frame (or, without room, becomes a slow push). Internal cuts are reported to the manifest (QA counts them as
// planned cuts).
import { bgHTML, r3 } from "./_kit.mjs";
import { frameAtOrAfter } from "../../scripts/lib/timing.mjs";
import { montageFit, screenshotBody } from "../../scripts/lib/framing.mjs";

/** Content box of a montage image when research knows its text (research screenshots and section crops). */
export function itemBody(ctx, image) {
  if (!image.startsWith("research:")) return null;
  const info = ctx.ix?.shotSizes?.get(image.slice(9));
  return info ? screenshotBody(ctx.ix, info) : null;
}

export const measures = () => [];

export function render(shot, ctx) {
  const { anim, t0, t1, fps } = ctx;
  const id = shot.id;
  let beat = 0;
  const cuts = [];
  const parts = shot.items.map((it, i) => {
    const a = i === 0 ? t0 : frameAtOrAfter(ctx.tb(beat), fps) / fps;
    beat += it.beats;
    const b = i === shot.items.length - 1 ? t1 : frameAtOrAfter(ctx.tb(beat), fps) / fps;
    if (i > 0) cuts.push(Math.round(a * fps));
    const dim = ctx.assetSize(it.image);
    if (!dim) throw new Error(`shot ${id}: cannot read the size of ${it.image} (montage images must be raster files with a known size)`);
    const cam = it.camera ?? "push_in";
    const sel = `#${id}-i${i}`, img = `#${id}-im${i}`;
    const fit = montageFit(dim, cam, { seconds: b - a, body: cam === "pan_right" ? itemBody(ctx, it.image) : null });
    if (i > 0) anim.to(sel, "opacity", 0, 1, a, 0.001);
    if (i < shot.items.length - 1) anim.to(sel, "opacity", 1, 0, b, 0.001);
    if (fit.prop === "scale") anim.to(img, "scale", fit.from, fit.to, a, b - a, "none");
    if (fit.prop === "x" || fit.prop === "y") anim.to(img, fit.prop, fit.from, fit.to, a, b - a, "sine.inOut");
    return `<div id="${id}-i${i}" class="montage-item" style="opacity:${i === 0 ? 1 : 0}"><img id="${id}-im${i}" class="montage-img" src="${ctx.asset(it.image)}" style="position:absolute;left:${r3(fit.x0)}px;top:${r3(fit.y0)}px;width:${r3(fit.w)}px;height:${r3(fit.h)}px;transform-origin:50% 50%" alt=""></div>`;
  });
  return { html: `${bgHTML("porcelain", ctx)}${parts.join("")}`, settled: t0 + 0.2, internalCuts: cuts };
}
