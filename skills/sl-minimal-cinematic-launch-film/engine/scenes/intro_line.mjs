// intro_line — porcelain, one centred ~120px line revealed word by word; optional logo token.
import { bgHTML, layoutBlock, lineHTML, lineItem, wordReveal, SAFE_W } from "./_kit.mjs";
import { tokenize } from "../../scripts/lib/words.mjs";

const SIZE = 120;

function tokensWithLogo(shot, ctx) {
  const toks = tokenize(shot.line.text, ctx.lang);
  const logo = shot.with_logo !== false ? ctx.asset(ctx.sb.brand.logo) : null;
  if (!logo) return toks;
  const product = ctx.sb.meta.product;
  const i = toks.findIndex((t) => t.core.startsWith(product.split(" ")[0]));
  if (i < 0) return toks;
  const dim = ctx.assetSize(ctx.sb.brand.logo) ?? { w: 1, h: 1 };
  return [...toks.slice(0, i), { text: "  ", core: "", img: { w: dim.w, h: dim.h, src: logo } }, ...toks.slice(i)];
}

export function measures(shot, ctx) {
  return [lineItem(`${shot.id}:l0`, shot.line.text, { size: SIZE, lang: ctx.lang, extraTokens: tokensWithLogo(shot, ctx), fit: { maxWidth: SAFE_W, minScale: 0.75, where: `shot ${shot.id}.line` } })];
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const tokens = tokensWithLogo(shot, ctx);
  const [line] = layoutBlock(ctx, [{ key: `${shot.id}:l0`, text: shot.line.text, accent: shot.line.accent, tokens }]);
  const id = `${shot.id}-l0`;
  const html = `${bgHTML(ctx.bgFor(shot), ctx)}${lineHTML(line, id, { color: pal.pre })}`;
  const end = wordReveal(anim, [line], [id], { at: t0 + 0.05, pre: pal.pre, ink: pal.ink, accent: pal.accent });
  return { html, settled: end };
}
