// Where presenter footage sits on the canvas (engine core, ships with every skill; effects get it as ctx.place).
//
// The full source frame is scaled to cover the canvas (times `scale` ≥ 1, the buyer's zoom), then moved so the face —
// `anchor`, fractions of the source frame, from clip.json presenter.anchor or the cut-out's estimate — lands as close to
// the layout's head position — `head`, fractions of the canvas — as the cover allows: the frame always covers the
// whole canvas, so no edge of the footage ever shows. Without a head position the frame is centred horizontally and
// bottom-aligned. The presenter cut-out and the footage under it take the same rectangle.

export const DEFAULT_ANCHOR = Object.freeze({ x: 0.5, y: 0.33 });
export const MAX_SCALE = 1.5;

/**
 * @param {{ w: number, h: number }} canvas   design units
 * @param {{ srcW: number, srcH: number, anchor?: {x, y}, scale?: number }} src   media (presenter or footage)
 * @param {{ head?: {x, y}, anchor?: {x, y}, scale?: number, align?: {x, y} }} [opts]
 * @returns {{ x, y, w, h, k, anchor, anchorAt, miss, clamped }} the rectangle (design units), the scale from source
 *   pixels, the anchor used, where it lands, how far that is from the head position (design units) and whether the
 *   cover stopped the move
 */
export function placePresenter(canvas, src, opts = {}) {
  if (!(src?.srcW > 0 && src?.srcH > 0)) throw new Error("place: the media has no size (srcW, srcH)");
  const scale = Math.min(MAX_SCALE, Math.max(1, Number(opts.scale ?? src.scale ?? 1) || 1));
  const anchor = { ...DEFAULT_ANCHOR, ...(src.anchor ?? {}), ...(opts.anchor ?? {}) };
  if (!(anchor.x >= 0 && anchor.x <= 1 && anchor.y >= 0 && anchor.y <= 1)) throw new Error(`place: anchor ${JSON.stringify(anchor)} must be fractions of the frame (0–1)`);
  const k = Math.max(canvas.w / src.srcW, canvas.h / src.srcH) * scale;
  const w = src.srcW * k;
  const h = src.srcH * k;
  const clampX = (x) => Math.min(0, Math.max(canvas.w - w, x));
  const clampY = (y) => Math.min(0, Math.max(canvas.h - h, y));
  const head = opts.head ?? null;
  const align = opts.align ?? { x: 0.5, y: 1 };
  const wantX = head ? head.x * canvas.w - anchor.x * w : (canvas.w - w) * align.x;
  const wantY = head ? head.y * canvas.h - anchor.y * h : (canvas.h - h) * align.y;
  const x = clampX(wantX);
  const y = clampY(wantY);
  const r = (v) => Number(v.toFixed(3));
  const anchorAt = { x: r(x + anchor.x * w), y: r(y + anchor.y * h) };
  return {
    x: r(x),
    y: r(y),
    w: r(w),
    h: r(h),
    k,
    anchor,
    anchorAt,
    miss: head ? { x: r(anchorAt.x - head.x * canvas.w), y: r(anchorAt.y - head.y * canvas.h) } : null,
    clamped: Math.abs(x - wantX) > 1e-6 || Math.abs(y - wantY) > 1e-6,
  };
}

/**
 * The part of the source frame (source pixels, even-sized) that lands on the canvas for a place rectangle — and, with
 * `region` (design units), only on that part of the canvas.
 */
export function visibleSource(place, srcW, srcH, canvas, region = null) {
  const k = place.w / srcW;
  const cx0 = Math.max(0, region ? region.x : 0);
  const cy0 = Math.max(0, region ? region.y : 0);
  const cx1 = Math.min(canvas.w, region ? region.x + region.w : canvas.w);
  const cy1 = Math.min(canvas.h, region ? region.y + region.h : canvas.h);
  let x0 = Math.max(0, Math.floor((cx0 - place.x) / k));
  let y0 = Math.max(0, Math.floor((cy0 - place.y) / k));
  let x1 = Math.min(srcW, Math.ceil((cx1 - place.x) / k));
  let y1 = Math.min(srcH, Math.ceil((cy1 - place.y) / k));
  if (x1 - x0 < 2 || y1 - y0 < 2) throw new Error(`the ${region ? "region" : "canvas"} shows nothing of the source frame (place ${JSON.stringify(place)})`);
  if ((x1 - x0) % 2) x1 < srcW ? x1++ : x0--;
  if ((y1 - y0) % 2) y1 < srcH ? y1++ : y0--;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
