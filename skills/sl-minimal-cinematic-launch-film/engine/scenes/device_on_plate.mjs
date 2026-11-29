// device_on_plate — plate + a generic phone (860px tall, centre x≈1180, a small punch-hole camera in a status bar, no
// notch or island) rising from y+200 with a 2°→0 tilt; the mobile screenshot sits under the status bar and, with
// `scroll` (default true), scrolls slowly inside the screen; two caption lines on the left (as b-roll).
// The status bar is a safe inset: nothing of the screenshot is ever drawn under it, so the page's own header (logo,
// product name) is never covered by the camera, before or during the scroll.
import { plateHTML, r3 } from "./_kit.mjs";
import { mix } from "../../scripts/lib/tokens.mjs";
import { captions, captionMeasures } from "./broll_caption.mjs";

const PH = 860, BEZEL = 16, CX = 1180, RADIUS = 70;
/** Screen aspect of a tall phone (19.5:9, the research mobile screenshots: 390 × 844 CSS px). */
const ASPECT = 1170 / 2532;
/** Height of the status bar at the top of the screen (canvas px): the camera sits in it, the screenshot starts below. */
export const STATUS_BAR = 34;
/** Diameter of the punch-hole camera. */
const CAMERA = 14;
// captions start at x = 153 and must stop 40px before the phone
const PHONE_LEFT = CX - ((PH - 2 * BEZEL) * ASPECT + 2 * BEZEL) / 2;

export const measures = (shot, ctx) => captionMeasures(shot, ctx, PHONE_LEFT - 40 - 153);

/** Screen geometry (canvas px): screen size, the content area under the status bar, the scroll distance. */
export function phoneScreen(dim, scroll = true) {
  const sw = (PH - 2 * BEZEL) * ASPECT, sh = PH - 2 * BEZEL;
  const ch = sh - STATUS_BAR; // the content area: the screenshot is clipped to it
  const imgH = sw * (dim.h / dim.w);
  return { sw, sh, ch, imgH, scrollTo: scroll === false ? 0 : -Math.max(0, Math.min(imgH - ch, ch * 0.6)) };
}

export function render(shot, ctx) {
  const { anim, t0, t1 } = ctx;
  const id = shot.id;
  const dim = ctx.assetSize(shot.screen) ?? { w: 1170, h: 2532 };
  const { sw, sh, ch, imgH, scrollTo } = phoneScreen(dim, shot.scroll);
  const pw = sw + 2 * BEZEL;
  const left = CX - pw / 2, top = (1080 - PH) / 2;
  // the status bar takes the page's background colour (research), so the screenshot reads as the phone's screen
  const bar = ctx.research?.brand?.colors?.background ?? "#FFFFFF";
  // the captions sit over the plate's left part, under a 28% → 0 black gradient
  const under = ctx.meanColour?.(shot.plate, [0, 0.35, 0.55, 0.75]);
  const cap = captions(shot, ctx, { at1: t0 + 0.45, at2: ctx.tb(1), base1: 500, bg: under ? mix(under, "#000000", 0.18) : null });
  const html = `${plateHTML(ctx, shot.plate, `${id}-plate`)}
  <div style="position:absolute;inset:0;background:linear-gradient(90deg, rgba(0,0,0,.28) 0%, rgba(0,0,0,0) 55%)"></div>
  <div id="${id}-phone" class="phone" style="left:${r3(left)}px;top:${top}px;width:${r3(pw)}px;height:${PH}px;border-radius:${RADIUS}px;transform-origin:50% 100%">
    <div class="phone-screen" style="left:${BEZEL}px;top:${BEZEL}px;width:${r3(sw)}px;height:${sh}px;border-radius:${RADIUS - BEZEL}px;background:${bar}">
      <div id="${id}-content" data-qa="device-content" style="position:absolute;left:0;top:${STATUS_BAR}px;width:${r3(sw)}px;height:${r3(ch)}px;overflow:hidden">
        <img id="${id}-scr" src="${ctx.asset(shot.screen)}" style="position:absolute;left:0;top:0;width:${r3(sw)}px;height:${r3(imgH)}px" alt="">
      </div>
      <div data-qa="device-camera" style="position:absolute;left:${r3(sw / 2 - CAMERA / 2)}px;top:${(STATUS_BAR - CAMERA) / 2}px;width:${CAMERA}px;height:${CAMERA}px;border-radius:50%;background:#0E0E10;box-shadow:0 0 0 2px rgba(255,255,255,.18)"></div>
    </div>
  </div>${cap.html}`;
  anim.to(`#${id}-plate`, "scale", 1, 1.06, t0, t1 - t0, "none");
  anim.to(`#${id}-phone`, "y", 200, 0, t0, 0.6, "power3.out");
  anim.to(`#${id}-phone`, "rotation", 2, 0, t0, 0.6, "power3.out");
  anim.to(`#${id}-phone`, "opacity", 0, 1, t0, 0.2, "none");
  if (scrollTo) anim.to(`#${id}-scr`, "y", 0, scrollTo, t0 + 0.8, Math.max(0.5, t1 - t0 - 1.0), "sine.inOut");
  return { html, settled: Math.max(cap.end, t0 + 0.7) };
}
