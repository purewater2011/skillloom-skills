// omt — "One" (~440px) streaks in from the right with blur, settles to 144px at its place in the
// final phrase, then "More Thing" fades grey → ink. words = [big part, rest] (default One / More Thing).
import { bgHTML, layoutBlock, lineHTML, lineItem, sizeFor, W, H, SAFE_W, WORD_IN } from "./_kit.mjs";
import { joinWords } from "../../scripts/lib/validate.mjs";

const FINAL = 144, BIG = 440;

const phrase = (shot) => shot.words ?? ["One", "More Thing"];
function tokens(shot) {
  const [a, b] = phrase(shot);
  const sep = joinWords([a, b]).length > a.length + b.length ? " " : "";
  return [{ text: a + sep, core: a }, { text: b, core: b }];
}

export function measures(shot, ctx) {
  const text = joinWords(phrase(shot));
  return [lineItem(`${shot.id}:l0`, text, { size: FINAL, weight: 500, lang: ctx.lang, extraTokens: tokens(shot), fit: { maxWidth: SAFE_W, minScale: 0.75, where: `shot ${shot.id}.words` } })];
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const text = joinWords(phrase(shot));
  const [line] = layoutBlock(ctx, [{ key: `${shot.id}:l0`, text, tokens: tokens(shot) }]);
  const id = `${shot.id}-l0`;
  const html = `${bgHTML(ctx.bgFor(shot), ctx)}${lineHTML(line, id, { color: pal.ink, weight: 500 })}`;
  const one = line.tokens[0];
  // the big first part streaks in at ~440px, never wider than the safe area
  const k = Math.min(sizeFor(text, BIG) / line.size, SAFE_W / Math.max(1, one.w));
  const cx = line.left + one.x + one.w / 2, cy = line.top + line.height / 2;
  const dx = W / 2 - cx, dy = H / 2 - cy;
  const s0 = `#${id}-t0`, s1 = `#${id}-t1`;
  anim.to(s0, "opacity", 0, 1, t0, 0.08, "none");
  anim.to(s0, "scale", k, k, t0, 0.001);
  anim.to(s0, "x", dx + 300, dx, t0, 0.25, "power3.out");
  anim.to(s0, "filter", "blur(20px)", "blur(0px)", t0, 0.25, "power2.out");
  anim.to(s0, "y", dy, dy, t0, 0.001);
  const settleAt = t0 + 0.35;
  anim.to(s0, "scale", k, 1, settleAt, 0.35, "expo.inOut");
  anim.to(s0, "x", dx, 0, settleAt, 0.35, "expo.inOut");
  anim.to(s0, "y", dy, 0, settleAt, 0.35, "expo.inOut");
  const restAt = settleAt + 0.25;
  anim.to(s1, "opacity", 0, 1, restAt, WORD_IN, "power2.out");
  anim.to(s1, "color", pal.pre, pal.ink, restAt, WORD_IN + 0.1, "power1.out");
  anim.to(s1, "x", 18, 0, restAt, WORD_IN, "power2.out");
  return { html, settled: restAt + WORD_IN + 0.1 };
}
