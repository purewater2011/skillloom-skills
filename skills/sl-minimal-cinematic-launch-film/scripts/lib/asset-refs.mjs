// Every assetRef of a storyboard with the place it is used (shared by validate and media planning).

/** [{ where, ref, use }] — `where` is "shot <id>", "brand.logo" or "music.path". */
export function assetRefs(sb) {
  const refs = [];
  const add = (where, ref, use) => ref && refs.push({ where, ref, use });
  add("brand.logo", sb.brand?.logo, "logo");
  const musicRef = sb.music?.path ?? (sb.music?.source === "generated" ? (sb.media ?? []).find((m) => m.kind === "music")?.out : null);
  if (musicRef && sb.music.source !== "none") add("music.path", musicRef, "music");
  for (const s of sb.shots ?? []) {
    const at = `shot ${s.id}`;
    add(at, s.logo, "logo");
    add(at, s.plate, "plate");
    add(at, s.clip, "broll");
    add(at, s.screen, "screen");
    add(at, s.inline_image, "image");
    if (s.source?.kind === "screenshot") add(at, s.source.image, "screenshot");
    if (s.source?.data?.image) add(at, s.source.data.image, "image");
    for (const a of s.source?.data?.agents ?? []) add(at, a.icon, "icon");
    for (const i of s.icons ?? []) add(at, i, "icon");
    for (const it of s.items ?? []) add(at, it.image, "screenshot");
    for (const b of s.burst ?? []) add(at, b, "character");
    for (const d of s.decor ?? []) add(at, d, "character");
    for (const c of [...(s.cards ?? []), ...(s.swaps ?? []).flatMap((w) => w.cards)]) add(at, c.icon, "icon");
  }
  return refs;
}

/** ref → [{ shot, type, chapter, use }]: which shots consume an asset (shot is null for film-level uses such as music). */
export function assetUses(sb) {
  const byId = new Map((sb.shots ?? []).map((s) => [s.id, s]));
  const uses = new Map();
  for (const { where, ref, use } of assetRefs(sb)) {
    const id = /^shot (.+)$/.exec(where)?.[1] ?? null;
    const s = id ? byId.get(id) : null;
    if (!uses.has(ref)) uses.set(ref, []);
    uses.get(ref).push({ shot: id, type: s?.type ?? null, chapter: s?.chapter ?? null, use });
  }
  return uses;
}
