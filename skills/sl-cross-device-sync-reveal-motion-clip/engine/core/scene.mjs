// Scene model: four layer kinds, sections with hold points, and keyframe tracks. Ships with every skill (engine core).
//
// An effect module (skills/<slug>/effect/index.mjs) receives a scene from createScene() and describes the clip:
//
//   s.css(text)                          effect stylesheet; may reference assets as url(asset:<name>)
//   s.font({ family, file, weight })     a bundled font file (OFL, from upstream)
//   s.layer(kind, id, html)              kind ∈ backdrop | title | presenter | graphics (back to front)
//   s.presenter(id, { place, media })    the presenter sequence; place = where the full source frame sits on the canvas
//   s.section(id, start, duration)       ≤ 8 sections covering the whole clip, one reviewer still each (at holdAt)
//   s.set / s.tween / s.cut / s.key      keyframes on a channel (x, y, scale, opacity, color, …), a defineVar()'d
//                                        custom property, or (cut only) any discrete CSS property
//   s.warn(message)                      something the buyer should fix (copy that cannot fit); --production refuses it
//   s.advise(message)                    something the buyer should read (the clip is valid but may not say what its author means);
//                                        reaches `warnings` like warn(), and --production lets it through
//
// build(s, ctx) also gets ctx.text (engine/core/textfit.mjs textTools): measure(fontFile, text, opts), ink(…) and
// fit(fontFile, lines, opts), to size copy to its box from the bundled font's metrics, and ctx.timing (clip.json's
// "timing" object, {} when absent): the effect's own timing options, for example the moment of a hard cut.
//
// compile() validates and returns a plain JSON model that the emitters turn into a page: the marketplace preview (baked
// to one self-contained HTML file, engine/bake) and the buyer's HyperFrames composition (engine/buyer/compose.mjs). Both
// play the same tracks as Web Animations, so the two renders agree everywhere except the presenter (12–15 fps frames vs
// 30 fps video).
//
// Determinism rules the model enforces (the platform seeks every animation frame by frame, see engine/core/timing.mjs):
//   - Every interpolated value goes through a registered custom property, so all animation runs on the main thread and
//     each captured frame is rasterised from the exact value (compositor-driven transform/opacity/filter animations and
//     raster-scale caching made baked pages differ between runs; see the flagship's build-preview notes).
//   - Raw CSS properties can only change by cut(), which keys a step half a frame before the frame it lands on.
//   - Every section's hold point must show a settled picture: no non-drift track may move between the two frames the
//     verifier's still can land on.

import { canvasFor } from "./formats.mjs";
import { cutTime, FPS, holdOffset, MAX_STILLS, num, PLATFORM, stillFrames, uniformTimes } from "./timing.mjs";

export const LAYER_KINDS = Object.freeze(["backdrop", "title", "presenter", "graphics"]);
const Z_BAND = Object.freeze({ backdrop: 100, title: 200, presenter: 300, graphics: 400 });

export const EASE = Object.freeze({
  linear: "linear",
  in: "cubic-bezier(0.32, 0, 0.67, 0)",
  out: "cubic-bezier(0.33, 1, 0.68, 1)",
  inOut: "cubic-bezier(0.65, 0, 0.35, 1)",
  expoIn: "cubic-bezier(0.7, 0, 0.84, 0)",
  expoOut: "cubic-bezier(0.16, 1, 0.3, 1)",
  expoInOut: "cubic-bezier(0.87, 0, 0.13, 1)",
  backOut: "cubic-bezier(0.34, 1.56, 0.64, 1)",
});
/** Segment easing for holds and cuts: keeps the start value until the next keyframe. */
export const STEP = "steps(1, jump-end)";

/**
 * Channels: the interpolated properties an effect can animate. Each is a registered custom property bound to the real
 * CSS property with !important, so an effect's own static value cannot fight the animation.
 */
export const CHANNELS = Object.freeze({
  x: { prop: "--rv-x", syntax: "<length>", initial: "0px", unit: "px", group: "move" },
  y: { prop: "--rv-y", syntax: "<length>", initial: "0px", unit: "px", group: "move" },
  scale: { prop: "--rv-s", syntax: "<number>", initial: "1", group: "move" },
  sx: { prop: "--rv-sx", syntax: "<number>", initial: "1", group: "move" },
  sy: { prop: "--rv-sy", syntax: "<number>", initial: "1", group: "move" },
  rotate: { prop: "--rv-r", syntax: "<angle>", initial: "0deg", unit: "deg", group: "move" },
  opacity: { prop: "--rv-o", syntax: "<number>", initial: "1", group: "opacity" },
  clipTop: { prop: "--rv-ct", syntax: "<percentage>", initial: "0%", unit: "%", group: "clip" },
  clipRight: { prop: "--rv-cr", syntax: "<percentage>", initial: "0%", unit: "%", group: "clip" },
  clipBottom: { prop: "--rv-cb", syntax: "<percentage>", initial: "0%", unit: "%", group: "clip" },
  clipLeft: { prop: "--rv-cl", syntax: "<percentage>", initial: "0%", unit: "%", group: "clip" },
  blur: { prop: "--rv-blur", syntax: "<length>", initial: "0px", unit: "px", group: "blur" },
  color: { prop: "--rv-color", syntax: "<color>", initial: "black", group: "color" },
  bg: { prop: "--rv-bg", syntax: "<color>", initial: "transparent", group: "bg" },
});

export const CHANNEL_GROUP_CSS = Object.freeze({
  move:
    "translate: var(--rv-x) var(--rv-y) !important; scale: calc(var(--rv-s) * var(--rv-sx)) calc(var(--rv-s) * var(--rv-sy)) !important; rotate: var(--rv-r) !important;",
  opacity: "opacity: var(--rv-o) !important;",
  clip: "clip-path: inset(var(--rv-ct) var(--rv-cr) var(--rv-cb) var(--rv-cl)) !important;",
  blur: "filter: blur(var(--rv-blur)) !important;",
  color: "color: var(--rv-color) !important;",
  bg: "background-color: var(--rv-bg) !important;",
});

const ID_RE = /^[A-Za-z][\w-]*$/;
const EPS = 1e-9;

/** HTML-escapes text for element content and attribute values. */
export function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const camel = (p) => (p.startsWith("--") ? p : p.replace(/-([a-z])/g, (_, c) => c.toUpperCase()));
const resolveEase = (e) => (e == null ? "linear" : (EASE[e] ?? e));

/** CSS text for one key value: numbers get the channel's unit, strings pass through. */
function cssValue(info, v) {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`non-finite keyframe value ${v}`);
    return info.unit ? `${num(v, 4)}${info.unit}` : num(v, 5);
  }
  return String(v);
}

/**
 * WAAPI keyframes over the whole clip for one track (keys sorted, values already CSS text). The value holds before the
 * first key and after the last; a key marked `jump` ends a STEP segment, so the previous value holds until it.
 */
export function keyframesFor(keys, duration) {
  const out = [];
  const off = (t) => Number((t / duration).toFixed(6));
  const push = (t, value, easing) => out.push({ offset: off(t), value, easing });
  if (keys[0].t > 0) push(0, keys[0].value, "linear");
  keys.forEach((k, i) => {
    const next = keys[i + 1];
    push(k.t, k.value, next ? (next.jump ? STEP : resolveEase(k.ease)) : "linear");
  });
  if (keys.at(-1).t < duration) push(duration, keys.at(-1).value, "linear");
  return out;
}

/** First moment within [a, b] (frame times) at which the track changes, or null when it holds still. */
function changeWithin(keys, a, b) {
  for (let i = 0; i + 1 < keys.length; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (k0.value === k1.value) continue;
    if (k1.jump) {
      if (k1.t > a + EPS && k1.t <= b + EPS) return { from: k1.t, to: k1.t, cut: true };
    } else if (k1.t > a + EPS && k0.t < b - EPS) return { from: k0.t, to: k1.t, cut: false };
  }
  return null;
}

/** The track's value when it is constant over [a, b], else undefined. */
function constantOver(keys, a, b) {
  if (changeWithin(keys, a, b)) return undefined;
  let v = keys[0].value;
  for (const k of keys) if (k.t <= a + EPS) v = k.value;
  return v;
}

/** Approximate numeric value at t (linear between keys; enough for "is it visible" warnings). */
function numericAt(keys, t) {
  if (t <= keys[0].t) return Number.parseFloat(keys[0].value);
  for (let i = 0; i + 1 < keys.length; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    if (t >= k1.t) continue;
    if (k1.jump) return Number.parseFloat(k0.value);
    const p = (t - k0.t) / Math.max(k1.t - k0.t, EPS);
    return Number.parseFloat(k0.value) + (Number.parseFloat(k1.value) - Number.parseFloat(k0.value)) * p;
  }
  return Number.parseFloat(keys.at(-1).value);
}

export function createScene({ aspect = "16:9", duration, fps = FPS } = {}) {
  if (!(duration >= PLATFORM.minSeconds && duration <= PLATFORM.validatorMaxSeconds))
    throw new Error(`duration ${duration}s: must be ${PLATFORM.minSeconds}–${PLATFORM.validatorMaxSeconds}s (platform validator range)`);
  if (Math.abs(duration * 1000 - Math.round(duration * 1000)) > 1e-6) throw new Error("duration: use whole milliseconds");
  const canvas = canvasFor(aspect);
  const sections = [];
  const layers = [];
  const css = [];
  const fonts = [];
  const notes = [];
  const advice = [];
  const vars = new Map();
  const tracks = new Map();
  const owner = new Map(); // element id → layer id

  const claim = (id, layerId) => {
    if (!ID_RE.test(id)) throw new Error(`id "${id}": letters, digits, - and _ only, starting with a letter`);
    if (owner.has(id)) throw new Error(`id "${id}" is used twice`);
    owner.set(id, layerId);
  };

  const track = (target, ch, { drift } = {}) => {
    const k = `${target}\u0000${ch}`;
    if (!tracks.has(k)) tracks.set(k, { target, ch, keys: [], drift: false, seq: tracks.size });
    const tr = tracks.get(k);
    if (drift) tr.drift = true;
    return tr;
  };

  const api = {
    aspect,
    canvas,
    duration,
    fps,
    EASE,

    /** Time of the reviewer's still for a section already declared. */
    holdAt(id) {
      const s = sections.find((x) => x.id === id);
      if (!s) throw new Error(`holdAt: no section "${id}"`);
      return s.start + holdOffset(s.duration);
    },

    section(id, start, dur, { label } = {}) {
      if (!ID_RE.test(id)) throw new Error(`section id "${id}": letters, digits, - and _ only`);
      if (sections.some((s) => s.id === id)) throw new Error(`section "${id}" declared twice`);
      sections.push({ id, start, duration: dur, label: label ?? id });
      return id;
    },

    css(text) {
      css.push(String(text));
    },

    font(face) {
      if (!face?.family || !face?.file) throw new Error("font: family and file are required");
      fonts.push({ family: face.family, file: face.file, weight: face.weight ?? 400, style: face.style ?? "normal" });
    },

    /** Registers an effect-level custom property so it can be tweened (syntax e.g. "<number>", "<length>", "<color>"). */
    defineVar(name, syntax, initial) {
      if (!/^--[a-z][\w-]*$/.test(name) || name.startsWith("--rv-")) throw new Error(`defineVar: bad name "${name}"`);
      if (initial == null) throw new Error(`defineVar ${name}: an initial value is required`);
      vars.set(name, { name, syntax, initial: String(initial) });
      return name;
    },

    layer(kind, id, html = "", { z } = {}) {
      if (!LAYER_KINDS.includes(kind)) throw new Error(`layer kind "${kind}" (use ${LAYER_KINDS.join(", ")})`);
      if (kind === "presenter") throw new Error("presenter layers are created with s.presenter()");
      claim(id, id);
      for (const m of String(html).matchAll(/\bid="([^"]+)"/g)) claim(m[1], id);
      layers.push({ id, kind, html: String(html), zIn: z, seq: layers.length });
      return id;
    },

    /**
     * The presenter sequence. `place` is the rectangle (design units) the full source frame covers; the emitter crops to
     * where the presenter actually is. `media` is passed through to the emitter (frames for the preview, video for buyers).
     */
    presenter(id, { place, media, z, region } = {}) {
      if (!place || !(place.w > 0 && place.h > 0)) throw new Error("presenter: place {x, y, w, h} is required");
      if (region && !(region.w > 0 && region.h > 0)) throw new Error("presenter: region {x, y, w, h} must have a size");
      claim(id, id);
      // region (optional, design units): where the cut-out has something to cover — the title band. With the footage
      // under it on the same place, the cut-out shows nothing new anywhere else, so the preview packs only that part.
      layers.push({ id, kind: "presenter", html: "", zIn: z, seq: layers.length, presenter: { place: { ...place }, media: media ?? null, ...(region ? { region: { ...region } } : {}) } });
      return id;
    },

    /**
     * The footage the presenter was cut out of, as a backdrop layer — HyperFrames' text-behind-the-subject layering:
     * footage at the bottom, the title above it, the presenter cut-out of the same footage on top, all three in the
     * same `place`. The cut-out lies on its own pixels, so it only shows where it covers the title. `media` is the
     * footage (media.footage in build's ctx): same frame rate, in-point and start as the presenter, no transparency.
     */
    footage(id, { place, media, z } = {}) {
      if (!place || !(place.w > 0 && place.h > 0)) throw new Error("footage: place {x, y, w, h} is required");
      claim(id, id);
      layers.push({ id, kind: "backdrop", html: "", zIn: z, seq: layers.length, presenter: { place: { ...place }, media: media ?? null, opaque: true } });
      return id;
    },

    key(target, ch, t, v, ease) {
      track(target, ch).keys.push({ t, v, ease, jump: false });
    },

    /** Value at the start of the clip (a key at t = 0). */
    set(target, ch, v) {
      track(target, ch).keys.push({ t: 0, v, jump: false });
    },

    tween(target, ch, t0, t1, v0, v1, ease = "inOut", opts = {}) {
      if (!(t1 > t0)) throw new Error(`tween ${target}.${ch}: t1 must be after t0`);
      const tr = track(target, ch, opts);
      tr.keys.push({ t: t0, v: v0, ease, jump: false }, { t: t1, v: v1, jump: false });
    },

    /** Hard cut: from frame round(t·fps) on, the value is v (keyed half a frame early, see timing.cutTime). */
    cut(target, ch, t, v) {
      if (Math.round(t * fps) <= 0) track(target, ch).keys.push({ t: 0, v, jump: false });
      else track(target, ch).keys.push({ t: cutTime(t, fps), v, jump: true, at: t });
    },

    /** Marks a track as a slow drift that may keep moving through hold points (a push-in, a parallax glide). */
    /** A warning the renderers print (run.mjs --production refuses the clip): copy that does not fit, for example. */
    warn(message) {
      notes.push(String(message));
    },

    /** Advice: printed and listed in `warnings` like a warning, but run.mjs --production does not stop for it. */
    advise(message) {
      advice.push(String(message));
    },

    drift(target, ch) {
      track(target, ch, { drift: true });
    },

    compile() {
      const problems = [];
      const warnings = [...notes, ...advice];
      const D = duration;

      // ---- sections
      const secs = [...sections].sort((a, b) => a.start - b.start);
      if (!secs.length) problems.push("no sections: the reviewer would fall back to fixed points");
      if (secs.length > MAX_STILLS) problems.push(`${secs.length} sections: the reviewer samples at most ${MAX_STILLS}`);
      secs.forEach((s, i) => {
        for (const [k, v] of [["start", s.start], ["duration", s.duration]])
          if (!(v >= 0) || Math.abs(v * 1000 - Math.round(v * 1000)) > 1e-6) problems.push(`section ${s.id}: ${k} must be whole milliseconds ≥ 0`);
        if (!(s.duration > 2 / fps)) problems.push(`section ${s.id}: too short`);
        const prevEnd = i ? secs[i - 1].start + secs[i - 1].duration : 0;
        if (Math.abs(s.start - prevEnd) > 1e-6)
          problems.push(`section ${s.id} starts at ${s.start}s, expected ${num(prevEnd)}s: sections must cover the clip without gaps or overlaps`);
      });
      if (secs.length) {
        const end = secs.at(-1).start + secs.at(-1).duration;
        if (Math.abs(end - D) > 1e-6) problems.push(`sections end at ${num(end)}s, the clip at ${D}s`);
      }

      // ---- layers
      const kindCount = {};
      const outLayers = [...layers]
        .sort((a, b) => LAYER_KINDS.indexOf(a.kind) - LAYER_KINDS.indexOf(b.kind) || a.seq - b.seq)
        .map((l) => {
          const n = (kindCount[l.kind] = (kindCount[l.kind] ?? -1) + 1);
          const zIn = l.zIn ?? n;
          if (!(zIn >= 0 && zIn < 100)) problems.push(`layer ${l.id}: z must be 0–99 within its band`);
          return { id: l.id, kind: l.kind, z: Z_BAND[l.kind] + zIn, html: l.html, ...(l.presenter ? { presenter: l.presenter } : {}) };
        });

      // ---- tracks
      const outTracks = [];
      for (const tr of [...tracks.values()].sort((a, b) => a.seq - b.seq)) {
        const where = `${tr.target}.${tr.ch}`;
        if (!owner.has(tr.target)) {
          problems.push(`${where}: no element with id "${tr.target}"`);
          continue;
        }
        let info;
        let prop;
        let interpolable = true;
        if (CHANNELS[tr.ch]) {
          info = CHANNELS[tr.ch];
          prop = info.prop;
        } else if (tr.ch.startsWith("--")) {
          const v = vars.get(tr.ch);
          if (!v) {
            problems.push(`${where}: define ${tr.ch} with defineVar() before animating it`);
            continue;
          }
          info = { initial: v.initial };
          prop = tr.ch;
          interpolable = v.syntax !== "*";
        } else if (/^[a-z][a-z-]*$/.test(tr.ch)) {
          info = { initial: undefined };
          prop = tr.ch;
          interpolable = false;
        } else {
          problems.push(`${where}: unknown channel`);
          continue;
        }
        if (!tr.keys.length) continue; // drift() on its own declares nothing
        const keys = tr.keys
          .map((k, i) => ({ ...k, i, value: cssValue(info, k.v) }))
          .sort((a, b) => a.t - b.t || Number(a.jump) - Number(b.jump) || a.i - b.i);
        for (const k of keys) if (!(k.t >= 0 && k.t <= D + EPS)) problems.push(`${where}: key at ${k.t}s is outside the clip`);
        for (let i = 1; i < keys.length; i++) {
          if (!keys[i].jump && !keys[i - 1].jump && Math.abs(keys[i].t - keys[i - 1].t) < EPS && keys[i].value !== keys[i - 1].value)
            problems.push(`${where}: two different values at ${num(keys[i].t)}s`);
        }
        // a key landing between a cut's keyframe and the frame it shows would undo the cut on that frame
        for (const c of keys.filter((k) => k.jump))
          for (const k of keys)
            if (!k.jump && k.t > c.t + EPS && k.t < c.t + 0.5 / fps - EPS) problems.push(`${where}: key at ${num(k.t)}s is inside the cut at ${num(c.at)}s`);
        if (keys[0].jump) {
          if (info.initial === undefined) {
            problems.push(`${where}: set() the value before the first cut`);
            continue;
          }
          keys.unshift({ t: 0, value: info.initial, jump: false, i: -1 });
        }
        if (!interpolable)
          for (let i = 1; i < keys.length; i++)
            if (!keys[i].jump && keys[i].value !== keys[i - 1].value)
              problems.push(`${where}: "${tr.ch}" is not a channel; it can only change with cut() (or use a channel / defineVar)`);
        const clean = keys.map(({ t, value, ease, jump }) => ({ t, value, ...(ease && !jump ? { ease } : {}), ...(jump ? { jump: true } : {}) }));
        outTracks.push({
          target: tr.target,
          layer: owner.get(tr.target),
          ch: tr.ch,
          prop,
          key: camel(prop),
          group: CHANNELS[tr.ch]?.group ?? null,
          drift: tr.drift,
          keys: clean,
          keyframes: keyframesFor(clean, D),
        });
      }

      const trackOf = (id, ch) => outTracks.find((t) => t.target === id && t.ch === ch);
      const hiddenOver = (id, a, b) => {
        const o = trackOf(id, "opacity");
        if (o && Number.parseFloat(constantOver(o.keys, a, b)) === 0) return true;
        const v = trackOf(id, "visibility");
        return !!v && constantOver(v.keys, a, b) === "hidden";
      };
      // sequence layers (presenter, footage) are off screen before their media's start
      const seqStart = new Map(outLayers.filter((l) => l.presenter).map((l) => [l.id, Number(l.presenter.media?.start ?? 0)]));
      const visibleAt = (id, t) => {
        if (seqStart.has(id) && Math.round(t * fps) < Math.round(seqStart.get(id) * fps)) return false;
        const o = trackOf(id, "opacity");
        const v = trackOf(id, "visibility");
        if (v && constantOver(v.keys, t, t) === "hidden") return false;
        return !o || numericAt(o.keys, t) > 0.001;
      };
      // the frames during which each sequence layer can be on screen: the preview packs only those, and the buyer's
      // footage only has to last that long
      for (const l of outLayers) {
        if (!l.presenter) continue;
        const start = seqStart.get(l.id);
        if (!(start >= 0 && start < D)) problems.push(`layer ${l.id}: start ${start}s is outside the clip`);
        const runs = [];
        for (let f = 0; f < Math.round(D * fps); f++)
          if (visibleAt(l.id, f / fps)) {
            if (runs.length && runs.at(-1)[1] === f - 1) runs.at(-1)[1] = f;
            else runs.push([f, f]);
          }
        l.presenter = { ...l.presenter, visible: runs.length ? { from: runs[0][0] / fps, to: (runs.at(-1)[1] + 1) / fps, frames: [runs[0][0], runs.at(-1)[1]], runs } : null };
      }
      // a cut-out cropped to a region relies on its footage underneath, on the same place, whenever it shows
      for (const l of outLayers.filter((x) => x.presenter?.region && x.presenter.visible)) {
        const same = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) < 0.5);
        const under = outLayers.filter((x) => x.presenter?.opaque && same(x.presenter.place, l.presenter.place) && x.presenter.visible);
        const covered = (f) => under.some((u) => u.presenter.visible.runs.some(([a, b]) => f >= a && f <= b));
        const bare = l.presenter.visible.runs.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)).find((f) => !covered(f));
        if (bare != null) problems.push(`presenter ${l.id}: its region needs the footage it was cut out of underneath, on the same place, whenever it shows (frame ${bare} has none)`);
      }

      // ---- hold points: one settled picture per section
      const outSections = secs.map((s) => {
        const t = s.start + holdOffset(s.duration);
        const { t: at, f0, f1 } = stillFrames(t, fps);
        const a = f0 / fps;
        const b = f1 / fps;
        if (a < s.start - EPS || b >= s.start + s.duration - EPS)
          problems.push(`section ${s.id}: its still at ${at.toFixed(2)}s falls outside the section`);
        for (const tr of outTracks) {
          if (tr.drift) continue;
          if (hiddenOver(tr.layer, a, b) || (tr.target !== tr.layer && hiddenOver(tr.target, a, b))) continue;
          if ((tr.ch === "opacity" || tr.ch === "visibility") && hiddenOver(tr.target, a, b)) continue;
          const c = changeWithin(tr.keys, a, b);
          if (c)
            problems.push(
              c.cut
                ? `section ${s.id}: the still at ${at.toFixed(2)}s straddles a cut of ${tr.target}.${tr.ch} (frames ${f0}–${f1})`
                : `section ${s.id}: the still at ${at.toFixed(2)}s catches ${tr.target}.${tr.ch} mid-animation (${num(c.from)}–${num(c.to)}s)`,
            );
        }
        return { id: s.id, label: s.label, start: s.start, duration: s.duration, hold: { t: at, f0, f1 }, visible: outLayers.filter((l) => visibleAt(l.id, f1 / fps)).map((l) => l.id) };
      });

      // ---- uniform samples (research): something besides the backdrop must be on screen
      const uniform = uniformTimes(D).map((t) => {
        const visible = outLayers.filter((l) => visibleAt(l.id, t)).map((l) => l.id);
        const content = outLayers.filter((l) => l.kind !== "backdrop" && visible.includes(l.id));
        if (!content.length) warnings.push(`uniform sample at ${t.toFixed(2)}s shows only the backdrop`);
        return { t: Number(t.toFixed(4)), visible };
      });

      // ---- assets referenced as url(asset:<name>)
      const assets = new Set();
      for (const text of [...css, ...outLayers.map((l) => l.html)]) for (const m of text.matchAll(/asset:([\w.-]+)/g)) assets.add(m[1]);

      if (problems.length) {
        const err = new Error(`scene does not compile:\n  - ${problems.join("\n  - ")}`);
        err.problems = problems;
        throw err;
      }
      const usedVars = [...new Set(outTracks.filter((t) => t.prop.startsWith("--")).map((t) => t.prop))];
      const registered = [
        ...Object.values(CHANNELS).filter((c) => outTracks.some((t) => t.group === c.group)),
        ...[...vars.values()].filter((v) => usedVars.includes(v.name) || css.some((c) => c.includes(v.name))).map((v) => ({ prop: v.name, syntax: v.syntax, initial: v.initial })),
      ];
      return {
        version: 1,
        aspect,
        canvas: { w: canvas.w, h: canvas.h },
        duration: D,
        fps,
        sections: outSections,
        uniform,
        layers: outLayers,
        css: [...css],
        fonts: [...fonts],
        properties: registered.map((c) => ({ name: c.prop, syntax: c.syntax, initial: c.initial })),
        tracks: outTracks,
        assets: [...assets].sort(),
        warnings,
        advice: [...advice],
      };
    },
  };
  return api;
}
