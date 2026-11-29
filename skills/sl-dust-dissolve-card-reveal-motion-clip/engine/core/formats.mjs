// Canvas formats. Ships with every skill (engine core).
//
// Every effect lays out in design units on one of four canvases (short side 1080). The marketplace preview is always the
// 16:9 canvas scaled into the platform's 1280×720 viewport; buyers render any of the four at 1080p or larger.
// The four ratios follow the reference series (16:9, 9:16, 4:3, 3:4); validate-video.mjs accepts the same list.

export const ASPECTS = Object.freeze({
  "16:9": Object.freeze({ w: 1920, h: 1080 }),
  "9:16": Object.freeze({ w: 1080, h: 1920 }),
  "4:3": Object.freeze({ w: 1440, h: 1080 }),
  "3:4": Object.freeze({ w: 1080, h: 1440 }),
});

export const PREVIEW_ASPECT = "16:9";

export function canvasFor(aspect) {
  const c = ASPECTS[aspect];
  if (!c) throw new Error(`unknown aspect "${aspect}" (use ${Object.keys(ASPECTS).join(", ")})`);
  return { aspect, w: c.w, h: c.h };
}
