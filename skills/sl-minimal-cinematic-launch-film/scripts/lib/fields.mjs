// Which storyboard fields the scenes actually use. The schema accepts every field any scene, layout or overlay kind
// knows; a field that this particular scene, layout, card position or kind does not draw would otherwise be dropped
// without a word (an icon on a pair_flow right card, `expand` on a badge, `accent` on a white plate title …).
// validate warns about each of them. Keep this table in step with engine/scenes/ and engine/components/.

const SHOT_COMMON = ["id", "type", "beats", "chapter", "transition_in", "notes"];

/** Top-level fields each shot type uses (besides SHOT_COMMON). */
export const SHOT_FIELDS = {
  cold_open: ["name", "logo"],
  intro_line: ["line", "with_logo"],
  hero_word: ["word", "then"],
  statement: ["lines", "inline_image", "inline_image_after", "annotations", "size"],
  divider: ["lead"],
  ui_shot: ["source", "background", "camera", "cursor", "overlays"],
  plate_title: ["plate", "title"],
  plate_cards: ["plate", "title", "layout", "cards", "swaps"],
  broll_caption: ["clip", "lines"],
  icon_statement: ["icons", "focus_index", "line"],
  device_on_plate: ["plate", "screen", "scroll", "lines"],
  montage: ["items"],
  pill_burst: ["steps", "burst", "source_ids"],
  omt: ["words"],
  end_card: ["decor", "url"],
};

/** Text objects whose `accent` words are drawn in another colour; elsewhere every word has the same colour. */
const ACCENT_IGNORED = {
  plate_title: { title: "the title on a plate is white throughout" },
  plate_cards: { title: "the title on a plate is white throughout" },
  broll_caption: { lines: "caption line 1 is white and line 2 is in the accent colour throughout" },
  device_on_plate: { lines: "caption line 1 is white and line 2 is in the accent colour throughout" },
};

const PROVENANCE = ["source_ids", "concept"];
/** Card fields per plate_cards layout; `side` is the card's place in its set (pair_flow: 0 left, 1 right). */
export function cardFields(layout, side) {
  if (layout === "pair_flow") return side > 1 ? [] : ["text", ...PROVENANCE, side === 0 ? "icon" : "dot"];
  if (layout === "list") return ["text", ...PROVENANCE, "icon", "dot"];
  if (layout === "checklist") return ["text", ...PROVENANCE, "icon"];
  if (layout === "stat") return side === 0 ? ["label", "value", "text", "bars", "icon", ...PROVENANCE] : [];
  return [];
}

const OVERLAY_FIELDS = {
  type_text: ["kind", "at_beat", "rect", "target", "text", "chars_per_second", "cover", ...PROVENANCE],
  highlight: ["kind", "at_beat", "rect", "target", "expand"],
  badge: ["kind", "at_beat", "rect", "target", "text", ...PROVENANCE],
};

const BUNDLED_FONTS = { latin: "Inter", cjk: "Noto Sans SC" };

/**
 * Every field that is set but not drawn.
 * @returns [{ where, field, why }]
 */
export function ignoredFields(sb) {
  const out = [];
  const add = (where, field, why) => out.push({ where, field, why });
  const unused = (obj, used, where, why) => {
    for (const k of Object.keys(obj ?? {})) if (!used.includes(k)) add(where, k, why);
  };
  // brand / music
  for (const [k, v] of Object.entries(sb.brand?.fonts ?? {})) if (v !== BUNDLED_FONTS[k]) add("brand.fonts", k, `(films always use the bundled ${BUNDLED_FONTS.latin} and ${BUNDLED_FONTS.cjk})`);
  const m = sb.music ?? {};
  if (m.source === "none") for (const k of ["path", "bpm_hint", "beat_offset", "phrase_align"]) if (m[k] != null) add("music", k, "(music.source is none: there is no track)");
  if (m.source && m.source !== "none" && m.virtual_bpm != null) add("music", "virtual_bpm", "(only used when music.source is none; with music the tempo comes from the track)");
  for (const s of sb.shots ?? []) {
    const at = `shot ${s.id}`;
    const used = [...SHOT_COMMON, ...(SHOT_FIELDS[s.type] ?? [])];
    unused(s, used, at, `by ${s.type}`);
    // conditional top-level fields
    if (s.type === "statement" && !!s.inline_image !== !!s.inline_image_after) add(at, s.inline_image ? "inline_image" : "inline_image_after", "(inline_image and inline_image_after only work together)");
    if (s.type === "plate_cards" && s.layout !== "pair_flow" && s.swaps) add(at, "swaps", `(only pair_flow swaps its cards; ${s.layout} shows cards[] only)`);
    // accent words that are drawn like every other word
    for (const [field, why] of Object.entries(ACCENT_IGNORED[s.type] ?? {})) {
      const texts = Array.isArray(s[field]) ? s[field].map((t, i) => [`${at}.${field}[${i}]`, t]) : [[`${at}.${field}`, s[field]]];
      for (const [where, t] of texts) if (t?.accent?.length) add(where, "accent", `(${why})`);
    }
    // cards per layout and position
    if (s.type === "plate_cards") {
      const sets = [["cards", s.cards ?? []], ...(s.layout === "pair_flow" ? (s.swaps ?? []).map((w, k) => [`swaps[${k}].cards`, w.cards ?? []]) : [])];
      for (const [name, cards] of sets) cards.forEach((c, i) => {
        const fields = cardFields(s.layout, i);
        const where = `${at}.${name}[${i}]`;
        if (!fields.length) { add(where, "(whole card)", s.layout === "stat" ? "(stat shows cards[0] only)" : "(pair_flow shows two cards per set)"); return; }
        const why = s.layout === "pair_flow" ? `(pair_flow: the left card shows an icon, the right card a dot)` : `by layout ${s.layout}`;
        unused(c, fields, where, why);
        if (s.layout === "list" && c.icon && c.dot) add(where, "dot", "(an icon replaces the dot)");
      });
    }
    if (s.type === "ui_shot") {
      (s.overlays ?? []).forEach((o, i) => unused(o, OVERLAY_FIELDS[o.kind] ?? [], `${at}.overlays[${i}]`, `by a ${o.kind} overlay`));
      const keys = (s.camera ?? []).map((k, i) => [k, i]).sort((a, b) => a[0].at_beat - b[0].at_beat);
      keys.forEach(([k, i], n) => {
        if (k.pad != null && !k.target) add(`${at}.camera[${i}]`, "pad", "(pad only applies to `target`)");
        if (n === 0) for (const f of ["ease", "duration_beats"]) if (k[f] != null) add(`${at}.camera[${i}]`, f, "(the first key is where the camera starts; it does not move to it)");
      });
    }
  }
  return out;
}
