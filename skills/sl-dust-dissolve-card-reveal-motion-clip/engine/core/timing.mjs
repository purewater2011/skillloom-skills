// Timing rules shared with the marketplace verifier. Ships with every skill (engine core).
//
// The platform records the preview page at 1280×720, 30 fps, for <html data-duration> seconds (render.ts recordVideo),
// then cuts one 640 px still per <section data-start data-duration> at its hold point (verify.ts stillTimes). Research
// catalogue tooling samples 6 frames uniformly at (k + 0.5) / 6 of the clip. Everything the
// engine checks about stills uses the functions below, so they must stay identical to the verifier's: tests/timing
// compares them against apps/verifier/src/verify.ts.

export const FPS = 30;
export const PLATFORM = Object.freeze({ width: 1280, height: 720, fps: 30, maxSeconds: 120, minSeconds: 5, validatorMaxSeconds: 90 });
export const MAX_STILLS = 8;

/** verify.ts:213-215, verbatim: where in a scene the reviewer's still is taken. */
export function holdOffset(sceneDuration) {
  return Math.max(sceneDuration * 0.68, sceneDuration - Math.max(0.4, sceneDuration * 0.15));
}

/** verify.ts:226, verbatim. The attribute order is fixed: data-start before data-duration. */
export const SECTION_RE_SOURCE = String.raw`<section\b[^>]*\bdata-start="([\d.]+)"[^>]*\bdata-duration="([\d.]+)"`;
export const sectionRegex = () => new RegExp(SECTION_RE_SOURCE, "g");

/** verify.ts stillTimes, ported: hold points of the sections found in the html, at most 8; 6 fixed points otherwise. */
export function stillTimes(duration, html) {
  let holds = [];
  if (html) {
    for (const m of html.matchAll(sectionRegex())) holds.push(Number(m[1]) + holdOffset(Number(m[2])));
    holds = holds.filter((t) => t > 0 && t < duration);
  }
  if (!holds.length) holds = Array.from({ length: 6 }, (_, i) => (duration * (i + 0.6)) / 6);
  if (holds.length > 8) holds = Array.from({ length: 8 }, (_, i) => holds[Math.round((i * (holds.length - 1)) / 7)]);
  return holds;
}

/**
 * render.ts posterFrameIndex, ported: which recorded frame the platform keeps as the marketplace poster. `poster` is the
 * page's <html data-poster> in seconds, or null when it names none: then the frame 60 % of the way in. Otherwise the frame
 * nearest to that moment, the first for a moment before the start and the last for one past the end.
 */
export function posterFrame(duration, poster = null, fps = FPS) {
  const total = Math.round(duration * fps);
  if (poster === null || !Number.isFinite(poster)) return Math.floor(total * 0.6);
  return Math.min(Math.max(total - 1, 0), Math.max(0, Math.round(poster * fps)));
}

/** Research sampling (catalogue comparison tooling): n frames at (k + 0.5) / n of the duration. */
export function uniformTimes(duration, n = 6) {
  return Array.from({ length: n }, (_, k) => ((k + 0.5) / n) * duration);
}

/**
 * The recorded frames on either side of a still. The verifier cuts it with `ffmpeg -ss <t.toFixed(2)>`, which yields the
 * frame at or just after that time; a still is only safe when both neighbours show the same, settled picture.
 */
export function stillFrames(t, fps = FPS) {
  const at = Number(t.toFixed(2));
  return { t: at, f0: Math.floor(at * fps + 1e-9), f1: Math.ceil(at * fps - 1e-9) };
}

/**
 * Hard cuts are keyed half a frame before the frame they land on, so no sample time ever sits exactly on a step and the
 * result cannot depend on floating-point rounding: a cut "at t" shows the new state from frame round(t·fps) onwards.
 */
export function cutTime(t, fps = FPS) {
  return (Math.round(t * fps) - 0.5) / fps;
}

/** Plain decimal for attributes and keyframes: at most `places` decimals, never an exponent (the regex wants [\d.]+). */
export function num(v, places = 3) {
  const s = Number(Number(v).toFixed(places)).toString();
  if (/e/i.test(s)) throw new Error(`number out of range for markup: ${v}`);
  return s === "-0" ? "0" : s;
}
