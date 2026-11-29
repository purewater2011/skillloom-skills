// Compiled scene model → page parts: stylesheet, stage markup, section markers and the animation script.
// Ships with every skill (engine core). The marketplace preview assembles them with emitDocument(); the buyer
// composition (HyperFrames) assembles the same parts around a video presenter instead of sprite reels.
//
// The page is plain CSS plus Web Animations: one paused animation per track, spanning the whole clip with fill both,
// so `animation.currentTime = t ms` is the clip time. The platform recorder seeks exactly that way
// (pause + currentTime for every document.getAnimations() entry). Add ?play to the URL to watch it in a browser.

import { CHANNEL_GROUP_CSS, esc } from "./scene.mjs";
import { cutTime, FPS, num, sectionRegex } from "./timing.mjs";

const MIME = { ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const FONT_FORMAT = { ttf: "truetype", otf: "opentype", woff: "woff", woff2: "woff2" };

export function mimeFor(file) {
  const ext = String(file).split(".").pop().toLowerCase();
  const type = MIME[ext];
  if (!type) throw new Error(`no MIME type for ${file}`);
  return type;
}

/**
 * A presenter or footage sequence as sprite reels (preview mode). `reels` comes from engine/bake/sprites.mjs: frames
 * cropped to what can be seen (where the presenter is, inside the canvas), packed `cols × rows` per image with `pad` px
 * between cells. Nothing shows before `start`; frame j shows from start + j/fps, keyed half a recorder frame early like
 * every cut; background-position steps between cells, visibility switches reels.
 */
export function reelParts(layer, reels, { duration, fps = FPS }) {
  const { place } = layer.presenter;
  const { srcW, srcH, crop, cellW, cellH, pad, cols, rows, perReel, count, urls } = reels;
  const seqFps = reels.fps;
  const start = reels.start ?? 0;
  const loop = !!reels.loop;
  const ux = place.w / srcW;
  const uy = place.h / srcH;
  if (Math.abs(ux - uy) / ux > 0.002) throw new Error(`presenter ${layer.id}: place ${place.w}×${place.h} distorts the ${srcW}×${srcH} source`);
  if (!(start >= 0 && start < duration)) throw new Error(`presenter ${layer.id}: start ${start}s is outside the clip`);
  const box = { x: place.x + crop.x * ux, y: place.y + crop.y * uy, w: crop.w * ux, h: crop.h * uy };
  const kx = box.w / cellW; // design units per reel pixel
  const ky = box.h / cellH;
  const reelW = cols * cellW + (cols - 1) * pad;
  const reelH = rows * cellH + (rows - 1) * pad;
  const nReels = Math.ceil(count / perReel);
  if (urls.length !== nReels) throw new Error(`presenter ${layer.id}: ${urls.length} reel images for ${nReels} reels`);

  // which sequence frame is on screen from when (frame null: nothing, before the start). `reels.map`, when the bake
  // packed only the frames that can be seen: map[j] = packed frame of sequence frame j, null for frames the layer is
  // hidden during (whatever was shown before stays; nobody sees it)
  const map = reels.map ?? null;
  if (map && (loop || new Set(map.filter((v) => v != null)).size !== count)) throw new Error(`presenter ${layer.id}: a frame map needs a non-looping sequence of ${count} packed frames`);
  const schedule = start > 0 ? [{ t: 0, frame: null }] : [];
  for (let j = 0; ; j++) {
    let frame;
    if (map) {
      if (j >= map.length) break;
      frame = map[j];
      if (frame == null) continue;
    } else {
      frame = loop ? j % count : Math.min(j, count - 1);
      if (j > 0 && !loop && frame === schedule.at(-1).frame) break;
    }
    const t = j === 0 && start === 0 ? 0 : cutTime(start + j / seqFps, fps);
    if (t >= duration) break;
    schedule.push({ t, frame, jump: t > 0 });
  }
  const pos = (i) => `${num(-(i % cols) * (cellW + pad) * kx, 4)}px ${num(-Math.floor(i / cols) * (cellH + pad) * ky, 4)}px`;
  const tracks = [];
  let css = "";
  let inner = `<div class="rv-seq" id="${layer.id}-seq" style="left:${num(box.x)}px;top:${num(box.y)}px;width:${num(box.w)}px;height:${num(box.h)}px">`;
  for (let r = 0; r < nReels; r++) {
    const id = `${layer.id}-r${r}`;
    const mine = (f) => f != null && Math.floor(f / perReel) === r;
    const vis = [{ t: 0, value: "hidden" }];
    const bg = [];
    let prevMine = false;
    for (const e of schedule) {
      const m = mine(e.frame);
      if (m !== prevMine) {
        if (e.t === 0) vis[0].value = "visible";
        else vis.push({ t: e.t, value: m ? "visible" : "hidden", jump: true });
      }
      if (m) bg.push(bg.length || e.t > 0 ? { t: e.t, value: pos(e.frame - r * perReel), jump: e.t > 0 } : { t: 0, value: pos(e.frame - r * perReel) });
      prevMine = m;
    }
    if (!bg.length) bg.push({ t: 0, value: pos(0) });
    if (bg[0].jump) bg[0] = { t: bg[0].t, value: bg[0].value }; // the first position can simply hold from 0
    tracks.push({ target: id, key: "visibility", keyframes: keyframesFromKeys(vis, duration) });
    tracks.push({ target: id, key: "backgroundPosition", keyframes: keyframesFromKeys(bg, duration) });
    css += `#${id}{background-image:url(${urls[r]});background-size:${num(reelW * kx, 4)}px ${num(reelH * ky, 4)}px}\n`;
    inner += `<div class="rv-reel" id="${id}"></div>`;
  }
  inner += "</div>";
  return { inner, css, tracks, box };
}

/**
 * A presenter or footage sequence as one video element (buyer mode, HyperFrames). The full source frame covers `place`,
 * the same rectangle the preview's reels are cut from, so both renders put it on the same pixels. HyperFrames owns
 * playback: the element is off screen before `start`; from then on it shows the decoded source frame at
 * in + (clip time − start), keeps the last frame when the footage runs out, and loops when `media.loop` is set.
 * Transparency comes from the file (VP9 with alpha in WebM, as `hyperframes remove-background` writes it); the footage
 * under a cut-out has none. Each sequence gets its own track index so HyperFrames composites them in layer order.
 *   media = { url, srcW, srcH, start?, in?, loop? }
 */
export function videoParts(layer, media, { duration }) {
  const { place } = layer.presenter;
  const { url, srcW, srcH } = media;
  const start = media.start ?? 0;
  const inPoint = media.in ?? 0;
  if (!url) throw new Error(`presenter ${layer.id}: no video`);
  if (Math.abs(place.w / srcW - place.h / srcH) / (place.w / srcW) > 0.002)
    throw new Error(`presenter ${layer.id}: place ${place.w}×${place.h} distorts the ${srcW}×${srcH} source`);
  if (!(start >= 0 && start < duration)) throw new Error(`presenter ${layer.id}: start ${start}s is outside the clip`);
  if (!(inPoint >= 0)) throw new Error(`presenter ${layer.id}: in-point ${inPoint}s must be ≥ 0`);
  const id = `${layer.id}-video`;
  const inner =
    `<video id="${id}" class="rv-video" src="${esc(url)}" data-start="${num(start)}" data-duration="${num(duration - start)}" data-media-start="${num(inPoint, 4)}" data-track-index="${media.track ?? 0}"` +
    `${media.loop ? " loop" : ""} muted playsinline preload="auto" style="left:${num(place.x)}px;top:${num(place.y)}px;width:${num(place.w)}px;height:${num(place.h)}px"></video>`;
  return { inner, css: ".rv-video { position: absolute; display: block; object-fit: fill; }", tracks: [], box: { ...place } };
}

// Local copy of scene.keyframesFor for internal step tracks (all segments STEP).
function keyframesFromKeys(keys, duration) {
  const out = [];
  const off = (t) => Number((t / duration).toFixed(6));
  if (keys[0].t > 0) out.push({ offset: 0, value: keys[0].value, easing: "linear" });
  keys.forEach((k, i) => {
    const next = keys[i + 1];
    out.push({ offset: off(k.t), value: k.value, easing: next ? "steps(1, jump-end)" : "linear" });
  });
  if (keys.at(-1).t < duration) out.push({ offset: 1, value: keys.at(-1).value, easing: "linear" });
  return out;
}

/**
 * Page parts for a compiled model.
 *   resolveAsset(name) → URL for url(asset:<name>) in effect css/html
 *   resolveFont(face)  → URL for a bundled font file
 *   presenter(layer)   → { inner, css, tracks } for presenter layers (reelParts for the preview, videoParts for buyers)
 *   fit                → scale the stage into the window (default; the preview is opened at 1280×720). The buyer
 *                        composition is captured at its own size and passes false.
 *   plainText          → kerning and ligatures off on every element of the stage, !important: set by both renders
 *                        when the effect declares meta.preview.subsetFonts. The preview's font subsets carry no
 *                        GSUB/GPOS/kern, so text that kerns in the buyer's full font would come out narrower in the
 *                        preview; an effect's own `font-kerning: none` is easy to lose to a later `font:` shorthand,
 *                        which resets it.
 */
export function emitParts(model, { resolveAsset, resolveFont, presenter, fit = true, plainText = false }) {
  const { w: W, h: H } = model.canvas;
  const withAssets = (text) =>
    text.replace(/asset:([\w.-]+)/g, (_, name) => {
      const url = resolveAsset(name);
      if (!url) throw new Error(`asset "${name}" is not available`);
      return url;
    });
  const extraTracks = [];
  const assetCss = [];
  const presenters = {};
  const layers = model.layers.map((l) => {
    let inner = l.html;
    if (l.presenter) {
      if (!presenter) throw new Error(`layer ${l.id}: no presenter renderer given`);
      const p = presenter(l, model);
      inner = p.inner;
      assetCss.push(p.css);
      extraTracks.push(...p.tracks);
      presenters[l.id] = { box: p.box };
    }
    return `<div class="rv-layer rv-${l.kind}" id="${l.id}" style="z-index:${l.z}">${withAssets(inner)}</div>`;
  });
  const stageHtml = layers.join("\n");
  const ids = [...stageHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new Error(`id "${dup}" appears twice in the stage`);

  const props = model.properties.map((p) => `@property ${p.name} { syntax: "${p.syntax}"; inherits: false; initial-value: ${p.initial}; }`);
  const groups = new Map();
  for (const t of model.tracks) if (t.group) (groups.get(t.target) ?? groups.set(t.target, new Set()).get(t.target)).add(t.group);
  const bindings = [...groups].map(([id, gs]) => `#${id} { ${[...gs].sort().map((g) => CHANNEL_GROUP_CSS[g]).join(" ")} }`);
  const fontCss = model.fonts.map((f) => {
    const ext = f.file.split(".").pop().toLowerCase();
    return `@font-face { font-family: "${f.family}"; src: url(${resolveFont(f)}) format("${FONT_FORMAT[ext] ?? ext}"); font-weight: ${f.weight}; font-style: ${f.style}; font-display: block; }`;
  });
  const baseCss = [
    "html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }",
    `#rv-stage { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; overflow: hidden; transform-origin: 0 0; }`,
    ".rv-layer { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }",
    ".rv-sections { display: none; }",
    ".rv-seq { position: absolute; overflow: hidden; }",
    ".rv-reel { position: absolute; left: 0; top: 0; width: 100%; height: 100%; background-repeat: no-repeat; visibility: hidden; }",
    ...(plainText ? [".rv-layer, .rv-layer * { font-kerning: none !important; font-variant-ligatures: none !important; }"] : []),
  ];
  const headCss = [...props, ...baseCss, ...model.css.map(withAssets), ...bindings].join("\n");

  // data-start before data-duration: the verifier's regex depends on the order
  const sectionsHtml = model.sections
    .map((s) => `<section class="rv-section" data-start="${num(s.start)}" data-duration="${num(s.duration)}" data-id="${s.id}" data-hold="${s.hold.t.toFixed(2)}"></section>`)
    .join("\n");

  const T = [...model.tracks, ...extraTracks].map((t) => [t.target, t.key, t.keyframes.map((k) => k.offset), t.keyframes.map((k) => k.value), t.keyframes.map((k) => k.easing)]);
  const fontLoads = [...new Set(model.fonts.map((f) => `${f.style} ${f.weight} 1em "${f.family}"`))];
  const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");
  const fitJs = fit
    ? `
  var stage = document.getElementById("rv-stage");
  var s = Math.min(window.innerWidth / W, window.innerHeight / H) || 1;
  stage.style.transform = "translate(" + (window.innerWidth - W * s) / 2 + "px, " + (window.innerHeight - H * s) / 2 + "px) scale(" + s + ")";`
    : "";
  const script = `(function () {
  var D = ${Math.round(model.duration * 1000)}, W = ${W}, H = ${H};
  var T = ${json(T)};
  var F = ${json(fontLoads)};
  if (document.fonts) for (var f = 0; f < F.length; f++) document.fonts.load(F[f]);${fitJs}
  var play = /[?&]play\\b/.test(location.search);
  for (var i = 0; i < T.length; i++) {
    var t = T[i], el = document.getElementById(t[0]), kf = [];
    for (var k = 0; k < t[2].length; k++) { var o = { offset: t[2][k], easing: t[4][k] }; o[t[1]] = t[3][k]; kf.push(o); }
    var a = el.animate(kf, { duration: D, fill: "both", easing: "linear" });
    if (!play) { a.pause(); a.currentTime = 0; }
  }
})();`;
  return { headCss, assetCss: [...fontCss, ...assetCss].join("\n"), stageHtml, sectionsHtml, script, presenters, trackCount: T.length };
}

/**
 * The moment from which nothing on the page changes any more: the end of the last change on any track, drift tracks
 * included (a cut changes at its own key, half a frame before the frame it lands on). A poster taken earlier shows a
 * picture that is still on its way.
 */
export function settledAt(model) {
  let t = 0;
  for (const tr of model.tracks) for (let i = 1; i < tr.keys.length; i++) if (tr.keys[i].value !== tr.keys[i - 1].value) t = Math.max(t, tr.keys[i].t);
  return t;
}

/**
 * The self-contained preview page. Throws when the result would not be read the way the verifier reads it.
 *   opts.poster: the moment, in seconds, whose frame is the marketplace poster (<html data-poster>, read by the
 *                verifier's recordVideo: the recorded frame nearest to it). Left out, the page has no such attribute and
 *                the verifier takes the frame 60 % of the way in. A clip whose picture is only complete at the end sets it.
 */
export function emitDocument(model, opts) {
  const p = emitParts(model, opts);
  const { w: W, h: H } = model.canvas;
  const poster = opts.poster ?? null;
  if (poster !== null && !(typeof poster === "number" && poster >= 0 && poster <= model.duration))
    throw new Error(`poster ${JSON.stringify(poster)} is not a number of seconds inside the clip (0 to ${num(model.duration)})`);
  const html = `<!doctype html>
<html lang="${opts.lang ?? "en"}" data-duration="${num(model.duration)}"${poster === null ? "" : ` data-poster="${num(poster)}"`}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title ?? "Preview")}</title>
<style>
${p.headCss}
</style>
</head>
<body>
<div id="rv-stage" data-aspect="${model.aspect}" data-width="${W}" data-height="${H}">
${p.stageHtml}
</div>
<div class="rv-sections" aria-hidden="true">
${p.sectionsHtml}
</div>
<style id="rv-assets">
${p.assetCss}
</style>
<script>
${p.script}
</script>
</body>
</html>
`;
  const found = [...html.matchAll(sectionRegex())].length;
  if (found !== model.sections.length) throw new Error(`${found} <section> matches in the page, expected ${model.sections.length}`);
  const external = [...html.matchAll(/\b(?:src|href)\s*=\s*["']?(?!data:|#)([^"'\s>]+)/gi), ...html.matchAll(/url\(\s*["']?(?!data:|#)([^"')]+)/gi)].map((m) => m[1]);
  if (external.length) throw new Error(`external references in the page: ${[...new Set(external)].slice(0, 5).join(", ")}`);
  return { html, presenters: p.presenters, trackCount: p.trackCount };
}
