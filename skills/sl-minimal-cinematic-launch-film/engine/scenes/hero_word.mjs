// hero_word — a ~480px word punches in on the beat (scale 1.15→1, blur 12→0), holds one beat,
// then shrinks (0.35s expo.inOut) into the first word of the sentence; the rest reveals word by word.
import { bgHTML, centreShift, colourTween, recentre, layoutBlock, lineHTML, lineItem, wordReveal, W, H, SAFE_W, STAGGER, WORD_IN } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";

const SENT = 90, HERO = 480, WEIGHT = 500;

export function measures(shot, ctx) {
  return [lineItem(`${shot.id}:l0`, shot.then.text, { size: SENT, weight: WEIGHT, lang: ctx.lang, fit: { maxWidth: SAFE_W, minScale: 0.72, where: `shot ${shot.id}.then` } })];
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const text = shot.then.text;
  const [line] = layoutBlock(ctx, [{ key: `${shot.id}:l0`, text, accent: shot.then.accent, tokens: tokenize(text, ctx.lang) }]);
  const id = `${shot.id}-l0`;
  const html = `${bgHTML(ctx.bgFor(shot), ctx)}${lineHTML(line, id, { color: pal.pre, weight: WEIGHT })}`;
  const first = line.tokens[0];
  // ~480px punch, but a long hero word is never wider than the safe area
  const k = Math.min(HERO / line.size, SAFE_W / Math.max(1, first.w));
  // the hero is the sentence's first token, magnified about its centre and moved to frame centre
  const shift0 = centreShift(line, 0);
  const cx = line.left + shift0 + first.x + first.w / 2;
  const cy = line.top + line.height / 2;
  const dx = W / 2 - cx, dy = H / 2 - cy;
  const sel = `#${id}-t0`;
  const shrinkAt = ctx.tb(1);
  const heroColor = first.accent ? pal.accent : pal.ink;
  anim.to(sel, "opacity", 0, 1, t0, 0.001);
  anim.to(sel, "color", heroColor, heroColor, t0, 0.001);
  (first.accentParts ?? []).forEach((_, k) => anim.to(`${sel}-a${k}`, "color", pal.accent, pal.accent, t0, 0.001));
  anim.to(sel, "scale", k * 1.15, k, t0, 0.15, "power2.out");
  anim.to(sel, "filter", "blur(12px)", "blur(0px)", t0, 0.15, "power2.out");
  anim.to(sel, "scale", k, 1, shrinkAt, 0.35, "expo.inOut");
  anim.to(sel, "x", dx, 0, t0, 0.001);
  anim.to(sel, "x", dx, 0, shrinkAt, 0.35, "expo.inOut");
  anim.to(sel, "y", dy, 0, t0, 0.001);
  anim.to(sel, "y", dy, 0, shrinkAt, 0.35, "expo.inOut");
  // remaining words: same reveal as statement, starting as the shrink lands
  const rest = { ...line, tokens: line.tokens };
  let t = shrinkAt + 0.3, end = shrinkAt + 0.35;
  for (let j = 1; j < line.tokens.length; j++) {
    const s = `#${id}-t${j}`;
    const tok = line.tokens[j];
    anim.to(s, "opacity", 0, 1, t, WORD_IN, "power2.out");
    anim.to(s, "y", 12, 0, t, WORD_IN, "power2.out");
    anim.to(s, "filter", "blur(6px)", "blur(0px)", t, WORD_IN, "power2.out");
    colourTween(anim, s, tok, { pre: pal.pre, ink: pal.ink, accent: pal.accent, at: t });
    recentre(anim, `#${id}`, centreShift(rest, j - 1), centreShift(rest, j), t, j === line.tokens.length - 1);
    end = t + WORD_IN;
    t += STAGGER;
  }
  // before the shrink the line container already sits at the one-word centring offset
  if (line.tokens.length > 1) anim.to(`#${id}`, "x", shift0, shift0, t0, 0.001);
  return { html, settled: end };
}

export { wordReveal };
