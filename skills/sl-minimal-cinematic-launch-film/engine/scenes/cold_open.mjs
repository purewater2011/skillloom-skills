// cold_open — dark radial canvas, logo flips in (rotateY 90°→0), name fades grey → white.
import { bgHTML, esc, lineItem, logoBox, measuredAttr, r3, SAFE_W } from "./_kit.mjs";

const NAME = 64, LOGO = 64, GAP = 28;

/** The name, measured like every line: it shares the row with the logo. */
export function measures(shot, ctx) {
  const name = shot.name ?? ctx.sb.brand.wordmark;
  const logoW = logoBox(ctx, shot.logo ?? ctx.sb.brand.logo, LOGO)?.inkW ?? 0;
  return [lineItem(`${shot.id}:name`, name, {
    size: NAME, weight: 400, lang: ctx.lang, extraTokens: [{ text: name, core: name }],
    fit: { maxWidth: SAFE_W - (logoW ? logoW + GAP : 0), minScale: 0.75, where: `shot ${shot.id}.name` },
  })];
}

export function render(shot, ctx) {
  const { anim, t0, pal } = ctx;
  const id = shot.id;
  const name = shot.name ?? ctx.sb.brand.wordmark;
  const logoRef = shot.logo ?? ctx.sb.brand.logo;
  const logo = ctx.asset(logoRef);
  const box = logo ? logoBox(ctx, logoRef, LOGO) : null;
  const m = ctx.M.get(`${id}:name`);
  const html = `${bgHTML("dark", ctx)}
  <div class="center-row" style="gap:${GAP}px">
    ${logo ? `<img id="${id}-logo" class="logo" src="${logo}" style="${box.style}" alt="">` : ""}
    <div id="${id}-name" class="txt"${m ? measuredAttr(m) : ""} style="font-size:${r3(m?.size ?? NAME)}px;font-weight:400;color:#5A5A60;">${esc(name)}</div>
  </div>`;
  if (logo) {
    anim.to(`#${id}-logo`, "rotationY", 90, 0, t0 + 0.02, 0.35, "power2.out");
    anim.to(`#${id}-logo`, "transformPerspective", 600, 600, t0, 0.001);
  }
  anim.to(`#${id}-name`, "color", "#5A5A60", pal.onDark, t0 + 0.17, 0.4, "power1.inOut");
  return { html, settled: t0 + 0.6 };
}
