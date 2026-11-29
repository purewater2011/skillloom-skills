// end_card — porcelain; logo + wordmark (typed letter by letter, accent → ink) + tagline (its `accent` words in the
// brand colour) + the product's address (end_card.url, default: the domain of meta.source_url); decor assets
// scattered by seed around the corners (partly off-frame) and floating until the end. Once everything has landed the
// card keeps a slow push-in until the cut, so the last seconds are never a frozen frame.
import { accentParts, tokenize } from "../../scripts/lib/words.mjs";
import { accentOnLight } from "../../scripts/lib/tokens.mjs";
import { bgHTML, esc, float, lineItem, logoBox, measuredAttr, mulberry32, shotSeed, sizeFor, W, H, SAFE_W, r3 } from "./_kit.mjs";

const MARK = 120, LOGO = 72, GAP = 32, CHAR = 0.06;
/**
 * Tagline and address sizes, relative to the wordmark (they must read on a phone): the tagline 0.43 × the wordmark and
 * never below TAG_MIN when it has to shrink to fit, the address 0.3 × and never below URL_MIN (1080p px).
 */
export const TAG = Math.round(MARK * 0.43), TAG_MIN = 44, URL_SIZE = Math.round(MARK * 0.3), URL_MIN = 32;
const URL_COLOR = "#5F5F6A";
const DRIFT = 0.035; // slow push-in after the card has settled (scale 1 → 1.035 until the cut)

/** "https://www.example.com/" → "example.com"; false / "" → null (no address line). */
export function endCardUrl(shot, sb) {
  if (shot.url === false || shot.url === "") return null;
  const raw = shot.url ?? sb.meta.source_url;
  if (!raw) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    const path = u.pathname.replace(/\/+$/, "");
    return `${u.host.replace(/^www\./, "")}${shot.url ? path : ""}`;
  } catch { return String(raw).replace(/^https?:\/\//, "").replace(/\/+$/, ""); }
}

export function measures(shot, ctx) {
  const { sb } = ctx;
  const mark = sb.brand.wordmark;
  const box = logoBox(ctx, sb.brand.logo, LOGO);
  const items = [lineItem(`${shot.id}:mark`, mark, {
    size: MARK, weight: 600, lineHeight: 1.1, lang: ctx.lang, chars: true, extraTokens: [{ text: mark, core: mark }],
    fit: { maxWidth: SAFE_W - (box ? box.inkW + GAP : 0), minScale: 0.6, where: "brand.wordmark (end card)" },
  })];
  const tagline = sb.brand.tagline?.text;
  if (tagline) items.push(lineItem(`${shot.id}:tag`, tagline, { size: TAG, weight: 400, lang: ctx.lang, extraTokens: [{ text: tagline, core: tagline }], fit: { maxWidth: SAFE_W, minScale: TAG_MIN / sizeFor(tagline, TAG), where: "brand.tagline (end card)" } }));
  const url = endCardUrl(shot, sb);
  if (url) items.push(lineItem(`${shot.id}:url`, url, { size: URL_SIZE, weight: 500, lang: ctx.lang, extraTokens: [{ text: url, core: url }], fit: { maxWidth: SAFE_W, minScale: URL_MIN / sizeFor(url, URL_SIZE), where: `shot ${shot.id}.url` } }));
  return items;
}

/** Every decor element shows at least this share of itself inside the frame (QA checks the rendered frames too). */
export const DECOR_VISIBLE = 0.7;
export const DECOR_AIM = 0.78; // the layout aims a little higher: the float (±6 px) and anti-aliasing never take it below
/** A decor file this opaque (share of its box drawn) is a picture — a screenshot, a photo —, not a sticker. */
export const DECOR_OPAQUE = 0.95;

/** Share of a polygon ([[x, y], …], convex) inside the W × H frame (Sutherland–Hodgman clipping). */
export function insideShare(poly, w = W, h = H) {
  const area = (p) => Math.abs(p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0)) / 2;
  const clip = (p, inside, cut) => {
    const out = [];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); } else if (inside(a)) out.push(cut(a, b));
    });
    return out;
  };
  const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  let p = poly;
  p = clip(p, (q) => q[0] >= 0, (a, b) => at(a, b, (0 - a[0]) / (b[0] - a[0])));
  p = clip(p, (q) => q[0] <= w, (a, b) => at(a, b, (w - a[0]) / (b[0] - a[0])));
  p = clip(p, (q) => q[1] >= 0, (a, b) => at(a, b, (0 - a[1]) / (b[1] - a[1])));
  p = clip(p, (q) => q[1] <= h, (a, b) => at(a, b, (h - a[1]) / (b[1] - a[1])));
  const A = area(poly);
  return A > 0 && p.length > 2 ? area(p) / A : 0;
}

/** Corners of the drawn part of a decor tile (object-fit: contain of an image `aspect` w/h), rotated, in frame px. */
export function decorQuad({ x, y, size, rot }, aspect = 1) {
  const cw = aspect >= 1 ? size : size * aspect, ch = aspect >= 1 ? size / aspect : size;
  const cx = x + size / 2, cy = y + size / 2, a = (rot * Math.PI) / 180;
  return [[-cw / 2, -ch / 2], [cw / 2, -ch / 2], [cw / 2, ch / 2], [-cw / 2, ch / 2]].map(([u, v]) => [cx + u * Math.cos(a) - v * Math.sin(a), cy + u * Math.sin(a) + v * Math.cos(a)]);
}

/**
 * Decor slots: corner and edge zones, alternating; a sticker may hang partly off the frame but always shows
 * DECOR_VISIBLE of itself or more (moved in until it does); an opaque picture (a screenshot, a photo) is not rotated and
 * sits whole inside the frame — a rotated rectangle cut by the frame edge reads as a fragment.
 * @param items [{ aspect, opaque }] per decor file
 */
export function decorSlots(items, rnd) {
  const zones = [[-40, -30], [W - 260, -40], [-60, H - 250], [W - 240, H - 230], [W / 2 - 520, -90], [W / 2 + 300, H - 160]];
  return items.map((it, i) => {
    const [zx, zy] = zones[i % zones.length];
    const size = 170 + rnd() * 110;
    let x = zx + (rnd() - 0.5) * 120, y = zy + (rnd() - 0.5) * 100;
    const rot = it.opaque ? 0 : (rnd() - 0.5) * 30, phase = rnd();
    const aim = it.opaque ? 1 : DECOR_AIM, m = it.opaque ? 24 : 0;
    // move towards the frame's centre until enough of it is inside (opaque pictures: all of it, with a margin)
    const cx = W / 2 - size / 2, cy = H / 2 - size / 2;
    for (let k = 0; k < 400; k++) {
      const q = decorQuad({ x, y, size, rot }, it.aspect ?? 1);
      const inside = m ? q.every(([u, v]) => u >= m && v >= m && u <= W - m && v <= H - m) : insideShare(q) >= aim;
      if (inside) break;
      x += Math.sign(cx - x) * Math.min(4, Math.abs(cx - x)); y += Math.sign(cy - y) * Math.min(4, Math.abs(cy - y));
    }
    return { x, y, size, rot, phase };
  });
}

/**
 * Tagline HTML: the `accent` words in the brand colour (darkened where needed to 4.5:1 — the tagline is small text),
 * the rest in ink; one measured line.
 */
function taglineHTML(t, lang, pal) {
  const tokens = tokenize(t.text, lang);
  const parts = accentParts(t.text, tokens, t.accent ?? []);
  const colour = accentOnLight(pal.brandAccent, pal.canvas, 4.5);
  const acc = (s) => `<span class="tag-acc" style="color:${colour}">${esc(s)}</span>`;
  return tokens.map((tok, i) => {
    if (parts[i] === true) return acc(tok.text);
    if (!parts[i]) return esc(tok.text);
    // only part of the token is accented: colour exactly those characters
    let out = "", at = 0;
    for (const [a, b] of parts[i]) { out += esc(tok.core.slice(at, a)) + acc(tok.core.slice(a, b)); at = b; }
    return out + esc(tok.text.slice(at));
  }).join("");
}

export function render(shot, ctx) {
  const { anim, t0, t1, pal, sb } = ctx;
  const id = shot.id;
  const mark = sb.brand.wordmark;
  const m = ctx.M.get(`${id}:mark`);
  const logo = ctx.asset(sb.brand.logo);
  const box = logo ? logoBox(ctx, sb.brand.logo, LOGO) : null;
  const rnd = mulberry32(shotSeed(ctx.seed, id));
  const chars = [...mark];
  const charSpans = chars.map((c, i) => `<span id="${id}-c${i}" class="ch" style="left:${r3(m.chars[i])}px;opacity:0;color:${pal.accent}">${esc(c)}</span>`).join("");
  const decor = (shot.decor ?? []).map((ref) => {
    const d = ctx.assetSize?.(ref);
    const ink = ctx.logoInk?.(ref);
    return { ref, src: ctx.asset(ref), aspect: d && d.h ? d.w / d.h : 1, opaque: !!ink && ink.opaque >= DECOR_OPAQUE };
  });
  const slots = decorSlots(decor, rnd);
  const decorHTML = decor.map((d, i) => {
    const s = slots[i];
    const inner = d.src
      ? `<img src="${d.src}" style="width:100%;height:100%;object-fit:contain" alt="">`
      : `<div class="tile" style="background:${pal.accent}"></div>`;
    return `<div id="${id}-d${i}" class="decor" data-qa="decor" data-aspect="${r3(d.src ? d.aspect : 1)}" data-layout-allow-overflow style="left:${r3(s.x)}px;top:${r3(s.y)}px;width:${r3(s.size)}px;height:${r3(s.size)}px"><div class="decor-r" style="transform:rotate(${r3(s.rot)}deg)"><div id="${id}-d${i}f" class="decor-f" style="opacity:0">${inner}</div></div></div>`;
  }).join("");
  const tagline = sb.brand.tagline;
  const mt = tagline ? ctx.M.get(`${id}:tag`) : null;
  const url = endCardUrl(shot, sb);
  const mu = url ? ctx.M.get(`${id}:url`) : null;
  const concept = sb.meta.concept_edit ? `<div class="concept-badge" style="color:#66666B">Concept edit</div>` : "";
  const html = `${bgHTML("porcelain", ctx)}${decorHTML}
  <div id="${id}-card" class="endcard" style="transform-origin:50% 50%">
    <div class="endcard-row">
      ${logo ? `<img id="${id}-logo" class="logo" src="${logo}" style="${box.style};opacity:0" alt="">` : ""}
      <div class="mark"${measuredAttr(m)} style="width:${r3(m.width)}px;height:${r3(m.height)}px;font-size:${r3(m.size)}px;font-weight:${m.weight};line-height:${r3(m.height)}px">${charSpans}</div>
    </div>
    ${tagline ? `<div id="${id}-tag" class="tagline" data-qa-line data-min-px="${TAG_MIN}"${measuredAttr(mt)} style="position:relative;left:${r3(((mt.blankR ?? 0) - (mt.blankL ?? 0)) / 2)}px;font-size:${r3(mt.size)}px;font-weight:${mt.weight};color:${pal.ink};opacity:0">${taglineHTML(tagline, ctx.lang, pal)}</div>` : ""}
    ${url ? `<div id="${id}-url" class="endcard-url" data-min-px="${URL_MIN}"${measuredAttr(mu)} style="font-size:${r3(mu.size)}px;font-weight:${mu.weight};color:${URL_COLOR};opacity:0">${esc(url)}</div>` : ""}
  </div>${concept}`;
  if (logo) {
    anim.to(`#${id}-logo`, "opacity", 0, 1, t0, 0.25, "power1.out");
    anim.to(`#${id}-logo`, "scale", 0.85, 1, t0, 0.4, "back.out(1.7)");
  }
  let t = t0 + 0.15;
  chars.forEach((_, i) => {
    anim.to(`#${id}-c${i}`, "opacity", 0, 1, t, 0.001);
    anim.to(`#${id}-c${i}`, "color", pal.accent, pal.ink, t + 0.25, 0.35, "power1.inOut");
    t += CHAR;
  });
  const tagAt = ctx.tb(1) + 0.15;
  if (tagline) {
    anim.to(`#${id}-tag`, "opacity", 0, 1, tagAt, 0.5, "power1.out");
    anim.to(`#${id}-tag`, "y", 10, 0, tagAt, 0.5, "power2.out");
  }
  const urlAt = tagAt + (tagline ? 0.3 : 0);
  if (url) {
    anim.to(`#${id}-url`, "opacity", 0, 1, urlAt, 0.5, "power1.out");
    anim.to(`#${id}-url`, "y", 10, 0, urlAt, 0.5, "power2.out");
  }
  decor.forEach((_, i) => {
    const s = slots[i];
    const inAt = t0 + 0.2 + i * 0.05;
    anim.to(`#${id}-d${i}f`, "opacity", 0, 1, inAt, 0.3, "power1.out");
    anim.to(`#${id}-d${i}f`, "scale", 0.4, 1, inAt, 0.6, { fn: "spring", k: 180, c: 14, m: 1, span: 1.2 });
    float(anim, `#${id}-d${i}`, { from: inAt + 0.6, until: t1, amp: 6, period: 2.6, phase: s.phase });
  });
  const settled = Math.max(t + 0.6, tagAt + 0.5, url ? urlAt + 0.5 : 0);
  // after the landing: a slow, linear push-in to the cut (the end card is 6–24 s long; a still frame reads as frozen)
  if (t1 - settled > 0.5) anim.to(`#${id}-card`, "scale", 1, 1 + DRIFT, settled, t1 - settled, "none");
  return { html, settled };
}
