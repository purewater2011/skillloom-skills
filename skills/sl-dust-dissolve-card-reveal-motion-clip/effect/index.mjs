// Dust dissolve card reveal: one held shot about a list of charges that is found, marked and blown away. It opens on a whole
// picture: a line ("Unused plans still bill you.") over a card that lists four recurring charges, each with its monthly
// price. A drawn stroke underlines the second half of the line (at once, 0.05 s in), and 0.2 s after it the second line comes
// up and, 0.05 s later, a band of light starts down the card; as its centre reaches each row the row is marked (the service's
// tile and its price turn to the accent), one after the other, top to bottom. When the four are marked a gust crosses the
// picture from left to right: the line, the second line and the card are eaten away along a ragged edge, and every grain that
// leaves the edge is a speck of what was there (ink from the letters, accent from the marks, paper from the card) and is blown
// off to the right. The closing line lies under the card from the start and is shown only behind the gust's edge, so it is
// uncovered where the dust clears (nothing is typed). A small chip comes up as the last grains go: its base and its badge with
// the tick arrive first, then the number in it rolls to its final value like an odometer, each digit inside a window of its
// own. Until it rolls the number is written the plain way (0, or 0.0 with a decimal): the places a larger number needs come
// in as it rolls. Frame 0 is the whole picture; the beats are apart by 0.2 to 0.3 s of stillness (a reviewer's still sits in
// each pause); after the number has landed the shot holds still for at least 1.2 s.
//
// Layers (back to front), design units of the canvas:
//   backdrop 100  ground   the palette colour
//   title    200  words    the closing line (under the card, shown only behind the gust's edge), the chip and the optional brand
//                          (the brand is not in #wrap: the gust does not take it)
//   graphics 400  stage    #wrap (the line, the second line and the card, eaten away by a mask) and the dust above it
//
// The dust is computed here, before any frame exists: a seeded generator (mulberry32, DUST.seed) places every grain on the
// letters, marks and paper it will leave, from the edge's own schedule, and gives it its flight (a polynomial path: lift,
// a little fall, a sideways drift, a turn) and its life. Each grain is one element with ONE track, a progress from 0 to 1
// over its life, and its position, turn and opacity are calc() of that progress and constants written on the element. No
// random number is drawn at render time, so a frame is the same whenever and wherever it is drawn.
//
// Aspects: 16:9 sets the opening line in one row, the card under it and the dust travels far; 9:16 stacks the two halves
// of the line, keeps the whole group between 200 px from the top and 340 px from the bottom of the 1080×1920 canvas
// (nothing that must be read lies outside y 200 to 1580), centres every line and the card sideways, and the dust travels
// less. Palettes: paper (light), clay and night (dark card, so the accent reads). The optional copy.brand is one line of text
// (the line's typeface, no logo), a wordmark above the opening line: it is there from the first frame to the last, never
// animated and never part of the gust, and the group under it is centred together with it. When it is not set, nothing of it
// is in the picture at all (no markup, no style, no track) and every other piece stands where it always stood.
//
// clip.json: copy.{headline, headlineEm, scanLine, card.{title}, items[4].{name, price}, closing, chip.{text, value}, brand
// (optional)}; timing.{lead, pause, scan, dust, roll}. Text is sized from the bundled fonts (ctx.text) and a line that cannot
// fit even at its smallest size is reported with s.warn (run.mjs --production refuses it). A card rewritten while the
// sentences are still the defaults (or the other way round), and a chip number that is not the sum of the four prices, are
// reported with s.advise: the clip would say different things.

export const meta = {
  id: "sl-dust-dissolve-card-reveal-motion-clip",
  title: "Dust dissolve card reveal",
  duration: 7.7,
  aspects: ["16:9", "9:16"],
  previewExample: "default",
  defaultPalette: "paper",
  palettes: {
    // ground: the backdrop; ink: text on it; accent/onAccent: the underline, the marks, the scan band, the chip's badge and what is
    // drawn on top of them; screen…: the card and the chip (card, ink, muted ink, hairline, field); crumb: the hairline round a
    // grain of paper (so a grain of the card's colour shows on a ground close to it); shadow: the card's drop shadow.
    paper: {
      ground: "#F2EFE7", ink: "#1E1D1A", accent: "#FF5B3A", onAccent: "#1E1D1A",
      screen: "#FFFFFF", screenInk: "#1E1D1A", screenMuted: "#6B6E74", screenLine: "#E8E9EC", field: "#F3F4F6",
      crumb: "rgba(30, 29, 26, 0.18)", shadow: "rgba(30, 29, 26, 0.30)",
    },
    clay: {
      ground: "#A9533B", ink: "#FBEFE3", accent: "#FFD166", onAccent: "#2B1710",
      screen: "#251610", screenInk: "#FBEFE3", screenMuted: "#C8A899", screenLine: "#3B2820", field: "#32211A",
      crumb: "rgba(251, 239, 227, 0.22)", shadow: "rgba(45, 15, 6, 0.50)",
    },
    night: {
      ground: "#0D0F13", ink: "#EEF1F5", accent: "#C6F432", onAccent: "#0D0F13",
      screen: "#151921", screenInk: "#EEF1F5", screenMuted: "#9BA4B3", screenLine: "#262C37", field: "#1F2530",
      crumb: "rgba(238, 241, 245, 0.28)", shadow: "rgba(0, 0, 0, 0)",
    },
  },
  assets: {},
  // poster: the moment of the marketplace card's picture (seconds), frame 100: the closing line has just been uncovered whole
  // (the first frame it is, with its stroke), the dust is still in the air (500 of the 540 grains), and a strip of the card,
  // about 100 to 200 units wide, is still at the right with the last of the price pills (a moment on purpose in the middle of
  // a move). Earlier the card is half there and the closing line is cut in two ("Cancelled be / the next bi")
  preview: { subsetFonts: true, poster: 3.33 },
};

export const FONTS = {
  head: { family: "Smiley Sans", file: "assets/fonts/SmileySans-Oblique.ttf", weight: 400 },
  text: { family: "Barlow", file: "assets/fonts/Barlow-SemiBold.ttf", weight: 600 },
  ui: { family: "Barlow", file: "assets/fonts/Barlow-Medium.ttf", weight: 500 },
  uiLight: { family: "Barlow", file: "assets/fonts/Barlow-Regular.ttf", weight: 400 },
};

export const DEFAULT_COPY = {
  headline: "Unused plans",
  headlineEm: "still bill you.",
  scanLine: "Four sat unopened for 90 days.",
  card: { title: "Recurring charges" },
  items: [
    { name: "Zibbly Backup", price: "$9/mo" },
    { name: "Gloomberry Reads", price: "$12/mo" },
    { name: "Plinkfit", price: "$18/mo" },
    { name: "Wonkle TV", price: "$24/mo" },
  ],
  closing: "Cancelled before the next bill.",
  chip: { text: "Saves ${n} a month", value: "63" },
};

// Default beat (seconds). The stroke under the line is drawn from `lead` (0.05 s, 0.30 s long); GAP.open (0.20 s) later the
// second line comes up and 0.05 s after it the band of light starts down the card and takes `scan` (1.60 s): the scan starts
// at 0.60 s. Its centre reaches the four rows at 30, 47, 64 and 81 % of that time and each row is marked (0.3 s) from then on.
// `pause` (0.30 s) after the last mark and the band are done the gust starts and its edge crosses the picture in `dust`
// (1.00 s); the grains that leave it are all gone DUST.tail (0.70 s) after it has crossed (a grain's flight is cut short where
// it would end later, so the bound holds for any copy). GAP.chip (0.20 s) later the chip comes up (0.35 s): its badge pops
// BADGE.at (0.10 s) after it and has settled BADGE.len (0.35 s) later with the tick drawn in it; only then does the number roll
// for `roll` (0.80 s), and the shot ends as it lands, 5.65 s. Everything is still from then to 7.7 s, 2.05 s. The marketplace
// poster is taken in the middle of the gust (meta.preview.poster).
export const TIMING = { lead: 0.05, pause: 0.3, scan: 1.6, dust: 1.0, roll: 0.8 };
// each range is what the shot can take on its own: 7.7 s leaves 0.85 s beyond the 1.2 s of stillness, so a value above these (or
// several slower ones together) stops the run with the field name
export const TIMING_RANGE = { lead: [0.05, 0.3], pause: [0.2, 0.35], scan: [1.2, 1.75], dust: [0.8, 1.15], roll: [0.6, 0.95] };
export const HOLD = 1.2; // seconds of stillness the shot must end with
export const UL_LEN = 0.3; // the stroke under the line
export const GAP = { open: 0.2, chip: 0.2 }; // stillness between the stroke and the second line, and between the last grain and the chip
export const BADGE = { at: 0.1, len: 0.35 }; // the badge pops this long after the chip starts; its tick is drawn inside that
export const FILL = { at: 0.05, len: 0.3 }; // the places a larger number needs come in over `len`, starting `at` after the number starts to roll
export const MARK_AT = [0.3, 0.47, 0.64, 0.81]; // where in the scan the band's centre reaches each row
export const MARK_LEN = 0.3;
export const CHIP_LEN = 0.35;
export const DUST = { seed: 147, count: 540, life: [0.62, 0.92], lead: 0.03, spread: 0.07, tail: 0.7 };
const r3 = (v) => Number(Number(v).toFixed(3));

/** The moments of the shot (seconds) for a timing: what happens when, and where the reviewer's stills have to be. */
export function schedule(T = TIMING, D = meta.duration) {
  const ul0 = r3(T.lead);
  const ul1 = r3(ul0 + UL_LEN);
  const sc0 = r3(ul1 + GAP.open);
  const band0 = r3(sc0 + 0.05);
  const marks = MARK_AT.map((f) => r3(band0 + T.scan * f));
  const bandEnd = r3(band0 + T.scan);
  const marksEnd = r3(marks[3] + MARK_LEN);
  const scanned = Math.max(bandEnd, marksEnd);
  const d0 = r3(scanned + T.pause);
  const erEnd = r3(d0 + T.dust);
  const dustEnd = r3(erEnd + DUST.tail);
  const chip0 = r3(dustEnd + GAP.chip);
  const badge0 = r3(chip0 + BADGE.at);
  const roll0 = r3(badge0 + BADGE.len);
  const rollEnd = r3(roll0 + T.roll);
  const end = rollEnd;
  // the reviewer's stills: the middle of each pause (nothing moves there), and the end
  const holds = [r3((ul1 + sc0) / 2), r3((scanned + d0) / 2), r3((dustEnd + chip0) / 2), r3((end + D) / 2)];
  return { ul0, ul1, sc0, band0, marks, bandEnd, marksEnd, scanned, d0, erEnd, dustEnd, chip0, badge0, roll0, rollEnd, end, holds };
}

// verify.ts:213-215, verbatim (engine/core/timing.mjs holdOffset): where in a section the reviewer's still is taken
const holdOffset = (d) => Math.max(d * 0.68, d - Math.max(0.4, d * 0.15));
/** The length of a section that starts at `from` and puts the reviewer's still at `hold`, to the millisecond. */
function lengthForHold(from, hold, max) {
  if (from + holdOffset(max) < hold - 1e-9) return null;
  let lo = 0.1;
  let hi = max;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (from + holdOffset(mid) < hold) lo = mid;
    else hi = mid;
  }
  return r3(hi);
}
const SECTIONS = [
  ["ready", "the line, underlined, over the card with four charges"],
  ["marked", "all four charges marked, the second line up"],
  ["cleared", "the card and the first lines gone, the closing line where the card was"],
  ["saved", "the chip with its number and tick under the closing line"],
];

// Type, design units. The floors are the smallest a fitted line may shrink to: 21 units is 14 px in the 720p preview.
export const TYPE = {
  headline: { "16:9": { want: 92, floor: 64 }, "9:16": { want: 100, floor: 56 } },
  scanLine: { "16:9": { want: 44, floor: 30 }, "9:16": { want: 40, floor: 28 } },
  cardTitle: [32, 24],
  name: [40, 24],
  price: [38, 24],
  tile: 30,
  closing: { "16:9": { want: 116, floor: 60 }, "9:16": { want: 108, floor: 56 } },
  chip: { want: 44, floor: 28 },
  brand: { want: 48, floor: 44 }, // the wordmark: never smaller than 44 units
};
export const BRAND_GAP = 24; // between the wordmark's line box and the opening line's box

// Where things stand. `y` positions are worked out from the top of the group and the group is then centred (16:9: on the
// canvas; 9:16: on the middle of the safe area, 200 to 1580). Card, rows and the dust's reach are in design units. The
// two halves of the opening line in a row stand one space of the face apart (the face's own width of a space, no more).
const PLAN = {
  "16:9": {
    head: { row: true, room: 1728 },
    scan: { room: 1500 },
    card: { w: 1080, headerH: 92, rowH: 112, foot: 26, radius: 40, pad: 40 },
    closing: { room: 960 },
    chip: { h: 84 },
    brand: { room: 1000 },
    stripe: 48, ragged: 100, feather: 46, reach: 1,
    centre: { mid: 540, min: 96 },
  },
  "9:16": {
    head: { row: false, room: 940 },
    scan: { room: 940 },
    card: { w: 940, headerH: 92, rowH: 120, foot: 26, radius: 40, pad: 36 },
    closing: { room: 860 },
    chip: { h: 80 },
    brand: { room: 900 },
    stripe: 48, ragged: 70, feather: 40, reach: 0.7,
    centre: { mid: 890, min: 200 },
  },
};
export { PLAN };
export const SAFE = { top: 200, bottom: 1580, margin: 96 }; // 9:16: nothing to be read above/below; 16:9: the outer margin stays free
const TILE = 64;
const PILL = { h: 54, padX: 20 };
const BAND_H = 150;
const UL = { drop: 1.16, thick: 0.075, over: 0.05 };
// The closing line is shown only behind the card's last visible pixel: `lag` units behind the point where the picture's mask
// has gone fully clear (its own soft edge is `soft` wide, ending there), and for each stripe no further than the lowest of
// the stripe's own offset and its two neighbours' (the stripes overlap by 1.5 units, so a seam row is held by both), so no
// letter of it ever lies on card that is still there. The closing line's scale (0.965 to 1 about the canvas middle) moves its
// mask by up to 13 units over the card on the way, which `lag` has room for.
export const REVEAL = { lag: 20, soft: 8 };

// the closing line lies under the card (and is masked off before the gust's edge): layering on purpose, told to the layout check
const UNDER = "data-layout-allow-overlap data-layout-allow-occlusion";
const px = (v) => `${Number(Number(v).toFixed(3))}px`;
// After any `font:` shorthand in the same rule: the shorthand resets font-kerning and font-variant-ligatures, and the
// preview's font subsets have no kerning, so text that kerns in the buyer's full font comes out narrower there.
const TEXT_CSS = "font-kerning: none; font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0; white-space: nowrap;";
const hexA = (hex, a) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const half = (v) => Math.round(v * 2) / 2;

/** mulberry32: a small seeded generator. Every number of the dust comes from it, in a fixed order. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checked(copy, tm) {
  const text = (v, what) => {
    if (typeof v === "number") return String(v);
    if (typeof v !== "string") throw new Error(`${what}: text expected`);
    return v;
  };
  const group = (given, base, name) => {
    const out = {};
    for (const k of Object.keys(base)) out[k] = text(given?.[k] ?? base[k], `copy.${name}.${k}`);
    return out;
  };
  const items = Array.isArray(copy.items) ? copy.items : DEFAULT_COPY.items;
  if (items.length !== 4) throw new Error("copy.items: give exactly four charges, each with a name and a price");
  const out = {
    headline: text(copy.headline ?? DEFAULT_COPY.headline, "copy.headline"),
    headlineEm: text(copy.headlineEm ?? DEFAULT_COPY.headlineEm, "copy.headlineEm"),
    scanLine: text(copy.scanLine ?? DEFAULT_COPY.scanLine, "copy.scanLine"),
    card: group(copy.card, DEFAULT_COPY.card, "card"),
    items: items.map((it, i) => ({ name: text(it?.name, `copy.items[${i}].name`), price: text(it?.price, `copy.items[${i}].price`) })),
    closing: text(copy.closing ?? DEFAULT_COPY.closing, "copy.closing"),
    chip: group(copy.chip, DEFAULT_COPY.chip, "chip"),
    // optional, no default: empty means no brand line at all
    brand: text(copy.brand ?? "", "copy.brand").trim(),
  };
  for (const [i, it] of out.items.entries()) {
    if (!it.name.trim()) throw new Error(`copy.items[${i}].name: a name is needed`);
    if (!it.price.trim()) throw new Error(`copy.items[${i}].price: a price is needed`);
  }
  if (!out.chip.text.includes("{n}")) throw new Error('copy.chip.text: write {n} where the rolling number goes, for example "Saves ${n} a month"');
  out.chip.value = out.chip.value.trim();
  if (!/^\d[\d.,]{0,7}$/.test(out.chip.value)) throw new Error(`copy.chip.value ${JSON.stringify(out.chip.value)}: digits only (a . or , in between is fine), at most 8 characters, for example 63`);
  const T = { ...TIMING };
  for (const [k, [lo, hi]] of Object.entries(TIMING_RANGE)) {
    if (tm?.[k] === undefined) continue;
    const v = Number(tm[k]);
    if (!(v >= lo && v <= hi)) throw new Error(`timing.${k} ${JSON.stringify(tm[k])}: use ${lo} to ${hi} seconds`);
    T[k] = v;
  }
  return { copy: out, T };
}

// Which texts have to change together. Rewriting the card (its title or the charges) and leaving every sentence at the default
// says "Unused plans still bill you" over a list of something else, and the other way round; the clip is valid, so this is
// advice, not a warning.
const SENTENCES = ["headline", "headlineEm", "scanLine", "closing", "chip.text"];
export const STORY = [
  { what: "the card", from: ["card.title", "items"], keep: SENTENCES },
  { what: "the sentences and the chip", from: SENTENCES, keep: ["card.title", "items"] },
];
const same = (a, b) => JSON.stringify(a).replace(/\s+/g, " ") === JSON.stringify(b).replace(/\s+/g, " ");
const pick = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);

/** The number in a price ("$12/mo" → 12, "9,99 €" → 9.99), or null when it has none. */
export function priceOf(str) {
  const m = /\d+(?:[.,]\d{1,2})?/.exec(String(str));
  return m ? Number(m[0].replace(",", ".")) : null;
}

function storyAdvice(s, copy) {
  for (const g of STORY) {
    const changed = g.from.some((k) => !same(pick(copy, k), pick(DEFAULT_COPY, k)));
    const untouched = g.keep.every((k) => same(pick(copy, k), pick(DEFAULT_COPY, k)));
    if (!changed || !untouched) continue;
    const fields = g.keep.map((k) => `copy.${k}`).join(", ");
    s.advise(`${g.what} (${g.from.map((k) => `copy.${k}`).join(", ")}) were rewritten but ${fields} still say the defaults, so the clip will say different things: rewrite them to match (SKILL.md, "Keep the clip in step")`);
  }
  // the chip's number is what the four prices add up to
  const prices = copy.items.map((it) => priceOf(it.price));
  const value = priceOf(copy.chip.value.replace(",", "."));
  if (prices.every((v) => v != null) && value != null) {
    const sum = Math.round(prices.reduce((a, b) => a + b, 0) * 100) / 100;
    if (Math.abs(sum - value) > 0.005)
      s.advise(`copy.chip.value is ${copy.chip.value}, but the four copy.items[].price add up to ${sum}: the chip should say what the card lists (change copy.chip.value, or the prices)`);
  }
}

/** Largest whole-pixel size ≤ want that fits; warns (run.mjs --production refuses) when even the floor overflows. */
function sized(s, text, font, line, want, room, floor, what) {
  const f = text.fit(font.file, [line], { size: want, maxWidth: room, minSize: floor });
  if (!f.fits) s.warn(`${what} "${line}" is too long: shorten it (it needs ${f.widths[0]} units at ${f.size}, the room is ${Math.round(room)})`);
  return f.size;
}

/** The sentence in one line when it fits `room`, else in two lines split where the longer one is shortest (the words stay whole). */
export function wrapBalanced(words, width, room) {
  const whole = words.join(" ");
  if (words.length < 2 || width(whole) <= room) return [whole];
  let best = [whole];
  let bestW = Number.POSITIVE_INFINITY;
  for (let k = 1; k < words.length; k++) {
    const l = [words.slice(0, k).join(" "), words.slice(k).join(" ")];
    const w = Math.max(...l.map(width));
    if (w < bestW) {
      best = l;
      bestW = w;
    }
  }
  return best;
}

/**
 * Everything that stands somewhere, in canvas units, for one aspect and one copy: the line's rows, the stroke, the second
 * line, the card with its rows, the closing line, the chip and the brand. `sink.warn(message)` hears about copy that does
 * not fit (build passes the scene). Pure: the same copy gives the same numbers.
 */
export function layout(aspect, c, text, sink = { warn() {} }) {
  const P = PLAN[aspect];
  if (!P) throw new Error(`this effect lays out ${Object.keys(PLAN).join(" and ")}, not ${aspect}`);
  const W = aspect === "16:9" ? 1920 : 1080;
  const H = aspect === "16:9" ? 1080 : 1920;
  const head = FONTS.head.file;
  const meas = (font, str, size) => text.measure(font.file ?? font, str, { size });
  const warnWith = { warn: (m) => sink.warn(m) };

  // ---- the opening line: two halves, in one row (16:9) or stacked (9:16). In a row they stand one space of the face apart:
  // the face's own advance of a space, the same as between any two words inside a half (kerning is off, so it is exact)
  const space = (z) => meas(head, " ", z);
  const TH = TYPE.headline[aspect];
  let hs = TH.want;
  if (P.head.row) {
    const total = (z) => meas(head, c.headline, z) + space(z) + meas(head, c.headlineEm, z);
    while (hs > TH.floor && total(hs) > P.head.room) hs -= 1;
    if (total(hs) > P.head.room) warnWith.warn(`the line "${c.headline} ${c.headlineEm}" is too long: shorten it (copy.headline, copy.headlineEm: it needs ${Math.round(total(hs))} units at ${hs}, the room is ${P.head.room})`);
  } else {
    const need = (z) => Math.max(meas(head, c.headline, z), meas(head, c.headlineEm, z));
    while (hs > TH.floor && need(hs) > P.head.room) hs -= 1;
    if (need(hs) > P.head.room) warnWith.warn(`the line "${c.headline} ${c.headlineEm}" is too long: shorten it (copy.headline, copy.headlineEm: it needs ${Math.round(need(hs))} units at ${hs}, the room is ${P.head.room})`);
  }
  const w1 = meas(head, c.headline, hs);
  const w2 = meas(head, c.headlineEm, hs);
  const lh = Number((hs * 1.05).toFixed(2));
  const rows = P.head.row ? 1 : 2;
  const rowTotal = P.head.row ? w1 + space(hs) + w2 : 0;
  const hl1 = P.head.row ? { x: half((W - rowTotal) / 2), y: 0, w: w1 } : { x: half((W - w1) / 2), y: 0, w: w1 };
  const hl2 = P.head.row ? { x: half(hl1.x + w1 + space(hs)), y: 0, w: w2 } : { x: half((W - w2) / 2), y: lh, w: w2 };
  const bt = Math.max(6, Math.round(hs * UL.thick));
  const bar = { x: half(hl2.x - UL.over * hs), y: Math.round(hl2.y + hs * UL.drop), w: Math.round(w2 + 2 * UL.over * hs), h: bt };

  // ---- the second line, under the stroke
  const TS = TYPE.scanLine[aspect];
  const ss = sized(warnWith, text, FONTS.ui, c.scanLine, TS.want, P.scan.room, TS.floor, "copy.scanLine");
  const sw = meas(FONTS.ui, c.scanLine, ss);
  const slh = Math.round(ss * 1.2);
  const sc = { x: half((W - sw) / 2), y: bar.y + bt + 22, w: sw, h: slh, size: ss };

  // ---- the card
  const K = P.card;
  const cardX = half((W - K.w) / 2);
  const cardTop = sc.y + slh + 44;
  const cardH = K.headerH + 4 * K.rowH + K.foot;
  const inner = K.w - 2 * K.pad;
  const [ctWant, ctFloor] = TYPE.cardTitle;
  const ctSize = sized(warnWith, text, FONTS.text, c.card.title, ctWant, inner - 120, ctFloor, "copy.card.title");
  const priceSize = Math.min(...c.items.map((it, i) => sized(warnWith, text, FONTS.ui, it.price, TYPE.price[0], 240, TYPE.price[1], `copy.items[${i}].price`)));
  const pillW = c.items.map((it) => Math.round(meas(FONTS.ui, it.price, priceSize) + 2 * PILL.padX));
  const maxPill = Math.max(...pillW);
  const nameRoom = inner - TILE - 24 - maxPill - 24;
  const nameSize = Math.min(...c.items.map((it, i) => sized(warnWith, text, FONTS.text, it.name, TYPE.name[0], nameRoom, TYPE.name[1], `copy.items[${i}].name`)));

  // ---- the brand (optional): a wordmark, one line in the opening line's face, centred above it from the first frame to the last.
  // It is part of the group, so the group is centred with it; without it nothing below moves
  let mark = null;
  if (c.brand) {
    const TB = TYPE.brand;
    const size = sized(warnWith, text, FONTS.head, c.brand, TB.want, P.brand.room, TB.floor, "copy.brand");
    mark = { size, w: meas(head, c.brand, size), h: Math.round(size * 1.2) };
  }
  const lead = mark ? mark.h + BRAND_GAP : 0;

  // ---- the group is centred; `top` is its top (the wordmark's, when there is one), y0 the top of the opening line
  const groupH = lead + cardTop + cardH;
  const top = Math.max(P.centre.min, Math.round(P.centre.mid - groupH / 2));
  const y0 = top + lead;
  const at = (o, dy = 0) => ({ ...o, y: o.y + y0 + dy });
  const R = { W, H, top, y0, groupH, hs, lh, rows, hl1: at(hl1), hl2: at(hl2), bar: at(bar), sc: at(sc), P };
  R.brand = mark && { x: half((W - mark.w) / 2), y: top, w: mark.w, size: mark.size, h: mark.h };
  R.card = { x: cardX, y: y0 + cardTop, w: K.w, h: cardH, pad: K.pad, headerH: K.headerH, rowH: K.rowH, radius: K.radius, titleSize: ctSize, nameSize, priceSize, tile: TILE, pillH: PILL.h, pillW };
  R.rows = c.items.map((it, i) => ({ top: R.card.y + K.headerH + i * K.rowH, mid: R.card.y + K.headerH + i * K.rowH + K.rowH / 2, ...it }));

  // ---- the closing line and the chip under it: the two together are centred on the canvas (the card, which the line is
  // uncovered behind, is lower than that: the line is shown only behind the gust's edge, see build)
  const TC = TYPE.closing[aspect];
  const words = c.closing.trim().split(/\s+/);
  let zc = TC.want;
  let lines = wrapBalanced(words, (l) => meas(head, l, zc), P.closing.room * 0.98);
  const widest = () => Math.max(...lines.map((l) => meas(head, l, zc)));
  while (zc > TC.floor && widest() > P.closing.room * 0.98) {
    zc -= 1;
    lines = wrapBalanced(words, (l) => meas(head, l, zc), P.closing.room * 0.98);
  }
  if (widest() > P.closing.room * 0.98) warnWith.warn(`copy.closing "${c.closing}" is too long: shorten it (it needs ${Math.round(widest())} units at ${zc}, the room is ${P.closing.room})`);
  const clh = Math.round(zc * 1.06);
  const blockH = lines.length * clh;
  // the chip: a badge, the words round the rolling number
  const [pre, post] = c.chip.text.split("{n}").length > 1 ? [c.chip.text.slice(0, c.chip.text.indexOf("{n}")), c.chip.text.slice(c.chip.text.indexOf("{n}") + 3)] : [c.chip.text, ""];
  const chipH = P.chip.h;
  const badge = chipH - 24;
  // The places of the number. A . or , followed by one or two digits at the end is the decimal point; the units digit is the
  // last digit before it. Every place left of the units digit (and any separator between those) is a leading place: until the
  // number rolls the chip shows the plain start value, 0 (0.0, 0.00 with decimals), and the leading places come in as it grows
  const digitsOf = [...c.chip.value];
  const decimal = /[.,]\d{1,2}$/.exec(c.chip.value);
  const intLen = decimal ? decimal.index : digitsOf.length;
  const unitsAt = digitsOf.reduce((u, ch, i) => (i < intLen && /\d/.test(ch) ? i : u), 0);
  const probe = (z) => {
    const dW = Math.max(...[..."0123456789"].map((d) => meas(FONTS.text, d, z)));
    const parts = digitsOf.map((ch, i) => ({ ch, digit: /\d/.test(ch), w: /\d/.test(ch) ? Math.ceil(dW) : Math.ceil(meas(FONTS.text, ch, z)), lead: i < unitsAt }));
    const preW = pre ? Math.ceil(meas(FONTS.text, pre, z)) : 0;
    const postW = post ? Math.ceil(meas(FONTS.text, post, z)) : 0;
    const numW = parts.reduce((a, p) => a + p.w, 0);
    const leadW = parts.reduce((a, p) => a + (p.lead ? p.w : 0), 0);
    return { dW, parts, preW, postW, numW, leadW, total: 12 + badge + 20 + preW + numW + postW + 32 };
  };
  const roomChip = Math.min(W - 2 * SAFE.margin, aspect === "16:9" ? 1100 : 940);
  let zs = TYPE.chip.want;
  while (zs > TYPE.chip.floor && probe(zs).total > roomChip) zs -= 1;
  const pr = probe(zs);
  // each digit has a window of its own (the cell): about as tall as a figure with a little air round it, fixed on the chip's
  // line, so a figure at rest sits exactly where the words beside it do. Even, so that both halves are whole units. The
  // figures' ink lies 0.05 em below the middle of the line (Barlow: ascent 1.0, descent 0.2 em, figures 0.72 em tall), so the
  // window is lowered by that much (`lift`) and the cells raised by it: the figure at rest is centred in its window
  const cell = 2 * Math.round(zs * 0.5);
  const lift = Math.round(zs * 0.05);
  if (pr.total > roomChip) warnWith.warn(`copy.chip.text "${c.chip.text}" is too long: shorten it (the chip needs ${pr.total} units at ${zs}, the room is ${roomChip})`);
  const stackH = blockH + 56 + chipH;
  const stackTop = Math.round(H / 2 - stackH / 2);
  R.closing = { size: zc, lh: clh, lines: lines.map((l, i) => ({ text: l, w: meas(head, l, zc), x: half((W - meas(head, l, zc)) / 2), y: stackTop + i * clh })), x: 0, y: stackTop, h: blockH };
  const last = R.closing.lines.at(-1);
  R.closing.bar = { x: half(last.x - UL.over * zc), y: Math.round(last.y + zc * UL.drop), w: Math.round(last.w + 2 * UL.over * zc), h: Math.max(6, Math.round(zc * UL.thick)) };
  R.chip = { x: half((W - pr.total) / 2), y: stackTop + blockH + 56, w: pr.total, h: chipH, size: zs, cell, lift, badge, pre, post, parts: pr.parts, preW: pr.preW, postW: pr.postW, numW: pr.numW, leadW: pr.leadW };
  return R;
}

export function build(s, { aspect, canvas, palette: p, copy: given, timing: tm, esc, text }) {
  const { copy: c, T } = checked(given ?? {}, tm);
  storyAdvice(s, c);
  const Ly = layout(aspect, c, text, s);
  const P = Ly.P;
  for (const f of Object.values(FONTS)) s.font(f);
  const { W, H } = Ly;
  const D = s.duration;
  const m = schedule(T, D);
  if (!(m.end + HOLD <= D + 1e-9)) throw new Error(`timing: the number lands at ${m.end} s, which leaves less than ${HOLD} s of stillness before ${D} s: shorten lead, pause, scan, dust or roll`);
  if (!(canvas.w === W && canvas.h === H)) throw new Error(`canvas ${canvas.w}×${canvas.h} is not ${W}×${H}`);
  const rnd = prng(DUST.seed);

  const card = Ly.card;
  const edge = { er0: 0, er1: 0 };

  // ---- the gust's edge: a mask made of horizontal stripes, each with its own offset, so the card is eaten away raggedly
  const nStripe = Math.ceil(H / P.stripe);
  const off = Array.from({ length: nStripe }, (_, k) => Math.round(P.ragged * (0.55 * (rnd() * 2 - 1) + 0.45 * Math.sin(k * 0.62 + 1.3))));
  const contentL = Math.min(card.x, Ly.hl1.x, Ly.sc.x) - 24;
  const contentR = Math.max(card.x + card.w, Ly.hl2.x + Ly.hl2.w, Ly.sc.x + Ly.sc.w) + 24;
  edge.er0 = Math.round(contentL - P.feather - P.ragged - 4);
  edge.er1 = Math.round(contentR + P.feather + P.ragged + 4);
  const maskImg = off.map((o) => `linear-gradient(90deg, rgba(0,0,0,0) calc(var(--er) + ${o - P.feather}px), #000 calc(var(--er) + ${o + P.feather}px))`).join(", ");
  const maskPos = off.map((_, k) => `0 ${k * P.stripe}px`).join(", ");
  const maskSize = `100% ${P.stripe + 1.5}px`;
  // the closing line is shown only behind the edge: the same stripes, the other way round (its own --er runs with the same
  // values), and BEHIND the card's last visible pixel, not ahead of it: the picture's mask is clear left of `o - feather`, so the
  // line is opaque left of `o - feather - lag - soft` and clear from `o - feather - lag` on (see REVEAL). `o` is the lowest
  // offset of the stripe and its two neighbours, so even a seam row, which both stripes hold, has no card where the line is.
  // Nothing of the line shows outside the card before the gust has passed, and no letter of it lies on card that is still there.
  const cl0 = Ly.closing;
  const clBox = cl0.bar.y - cl0.y + cl0.bar.h;
  const behind = off.map((o, k) => Math.min(off[k - 1] ?? o, o, off[k + 1] ?? o));
  const clStripes = off.map((_, k) => ({ o: behind[k], y: k * P.stripe - cl0.y })).filter((z) => z.y < clBox && z.y + P.stripe + 1.5 > 0);
  const clMaskImg = clStripes.map((z) => `linear-gradient(90deg, #000 calc(var(--er) + ${z.o - P.feather - REVEAL.lag - REVEAL.soft}px), rgba(0,0,0,0) calc(var(--er) + ${z.o - P.feather - REVEAL.lag}px))`).join(", ");
  const clMaskPos = clStripes.map((z) => `0 ${z.y}px`).join(", ");

  // ---- css
  s.defineVar("--er", "<length>", `${edge.er0}px`);
  s.defineVar("--p", "<number>", "0");
  s.css(`
.ground { position: absolute; inset: 0; background: ${p.ground}; }
.wrap { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px;
  -webkit-mask-image: ${maskImg}; mask-image: ${maskImg};
  -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-size: ${maskSize}; mask-size: ${maskSize};
  -webkit-mask-position: ${maskPos}; mask-position: ${maskPos}; }
.clm { -webkit-mask-image: ${clMaskImg}; mask-image: ${clMaskImg};
  -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-size: ${maskSize}; mask-size: ${maskSize};
  -webkit-mask-position: ${clMaskPos}; mask-position: ${clMaskPos}; }
.hd { position: absolute; font-family: "Smiley Sans", sans-serif; font-weight: 400; color: ${p.ink}; ${TEXT_CSS} }
.s { position: absolute; ${TEXT_CSS} font-family: "Barlow", sans-serif; }
.a { position: absolute; }
.ul { position: absolute; background: ${p.accent}; border-radius: 99px; transform-origin: 0 50%; }
.card { position: absolute; box-sizing: border-box; background: ${p.screen}; color: ${p.screenInk}; border-radius: ${px(card.radius)};
  box-shadow: inset 0 0 0 1.5px ${p.screenLine}, 0 32px 72px -22px ${p.shadow}; }
.bandclip { position: absolute; inset: 0; overflow: hidden; border-radius: ${px(card.radius)}; pointer-events: none; }
.band { position: absolute; left: 0; top: 0; width: 100%; box-sizing: border-box;
  background: linear-gradient(180deg, ${hexA(p.accent, 0)} 0%, ${hexA(p.accent, 0.2)} 72%, ${hexA(p.accent, 0.34)} 100%); border-bottom: 3px solid ${hexA(p.accent, 0.85)}; }
.tile { position: absolute; background: ${p.field}; }
.mk { position: absolute; background: ${p.accent}; transform-origin: 0 50%; }
.chip { position: absolute; box-sizing: border-box; color: ${p.screenInk}; background: ${p.screen}; border-radius: 99px; box-shadow: inset 0 0 0 1.5px ${p.screenLine}, 0 22px 48px -18px ${p.shadow}; }
.reel { position: absolute; overflow: hidden; }
.reel .strip { position: absolute; left: 0; top: 0; width: 100%; }
.reel .cell { position: absolute; left: 0; width: 100%; text-align: center; font-family: "Barlow", sans-serif; font-weight: 600; ${TEXT_CSS} }
.badge { position: absolute; border-radius: 50%; background: ${p.accent}; }
.mark { position: absolute; }
.mark svg { display: block; width: 100%; height: 100%; }
.dust { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; pointer-events: none; }
.dg { position: absolute; display: block; border-radius: 50%;
  translate: calc(var(--p) * (2 - var(--p)) * var(--dx) + var(--p) * (1 - var(--p)) * var(--wx)) calc(var(--p) * (2 - var(--p)) * var(--dy) + var(--p) * var(--p) * var(--gy) + var(--p) * (1 - var(--p)) * var(--wy));
  rotate: calc(var(--p) * var(--rot));
  opacity: calc(min(1, var(--p) * 30) * min(1, (1 - var(--p)) * 2.4)); }
.dg.q { border-radius: 1.5px; box-shadow: 0 0 0 0.75px ${p.crumb}; }
`);

  // ---- html helpers
  const div = (cls, l, t, w, h, css = "", inner = "", id = "", attr = "") =>
    `<div${id ? ` id="${id}"` : ""}${attr ? ` ${attr}` : ""} class="${cls}" style="left:${px(l)};top:${px(t)};${w == null ? "" : `width:${px(w)};`}${h == null ? "" : `height:${px(h)};`}${css}">${inner}</div>`;
  const txt = (str, o) =>
    `<div${o.id ? ` id="${o.id}"` : ""}${o.attr ? ` ${o.attr}` : ""} class="${o.cls ?? "s"}" style="left:${px(o.l)};top:${px(o.t)};font-size:${px(o.size)};line-height:${px(o.lh ?? Math.round(o.size * 1.2))};${o.w ? `font-weight:${o.w};` : ""}${o.c ? `color:${o.c};` : ""}${o.css ?? ""}">${esc(str)}</div>`;
  const tick = (w, col) => `<svg viewBox="0 0 24 24"><path d="M4.2 12.7l5 5L19.8 6.7" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  // ---- the wrapped picture: opening line, stroke, second line, card
  const hsz = `font-size:${px(Ly.hs)};line-height:${px(Ly.lh)};`;
  const lineHtml =
    `<div class="hd" id="hl-1" style="left:${px(Ly.hl1.x)};top:${px(Ly.hl1.y)};${hsz}">${esc(c.headline)}</div>` +
    `<div class="ul" id="ul" style="left:${px(Ly.bar.x)};top:${px(Ly.bar.y)};width:${px(Ly.bar.w)};height:${px(Ly.bar.h)}"></div>` +
    `<div class="hd" id="hl-2" style="left:${px(Ly.hl2.x)};top:${px(Ly.hl2.y)};${hsz}">${esc(c.headlineEm)}</div>` +
    `<div class="s" id="sc" style="left:${px(Ly.sc.x)};top:${px(Ly.sc.y)};font-size:${px(Ly.sc.size)};line-height:${px(Ly.sc.h)};font-weight:500;color:${p.ink}">${esc(c.scanLine)}</div>`;

  const cardInner = card.w - 2 * card.pad;
  const pillX = (i) => card.w - card.pad - card.pillW[i];
  const rowHtml = c.items
    .map((it, i) => {
      const top = card.headerH + i * card.rowH;
      const initial = (it.name.trim()[0] ?? "?").toUpperCase();
      const lhN = Math.round(card.nameSize * 1.2);
      const lhP = Math.round(card.priceSize * 1.2);
      return (
        `<div class="a" style="left:0;top:${px(top)};width:${px(card.w)};height:${px(card.rowH)}">` +
        (i < 3 ? div("a", card.pad, card.rowH - 1.5, cardInner, 1.5, `background:${p.screenLine};`) : "") +
        div("tile", card.pad, (card.rowH - TILE) / 2, TILE, TILE, "border-radius:18px;", txt(initial, { id: `tl-t-${i}`, l: 0, t: 0, size: TYPE.tile, lh: TILE, w: 600, c: p.screenMuted, css: `width:${TILE}px;text-align:center;` }), `tl-${i}`) +
        txt(it.name, { l: card.pad + TILE + 24, t: (card.rowH - lhN) / 2, size: card.nameSize, lh: lhN, w: 600, c: p.screenInk }) +
        div("mk", pillX(i), (card.rowH - card.pillH) / 2, card.pillW[i], card.pillH, `border-radius:${px(card.pillH / 2)};`, "", `mk-${i}`) +
        txt(it.price, { id: `pr-${i}`, l: pillX(i) + PILL.padX, t: (card.rowH - lhP) / 2, size: card.priceSize, lh: lhP, w: 500, c: p.screenInk }) +
        `</div>`
      );
    })
    .join("");
  const dots = [0, 1, 2].map((j) => div("a", card.w - card.pad - 8 - j * 16, 41, 8, 8, `border-radius:50%;background:${p.screenMuted};opacity:0.55;`)).join("");
  const cardHtml =
    `<div class="card" id="card" style="left:${px(card.x)};top:${px(card.y)};width:${px(card.w)};height:${px(card.h)}">` +
    `<div class="bandclip"><div class="band" id="band" style="height:${px(BAND_H)}"></div></div>` +
    txt(c.card.title, { l: card.pad, t: (card.headerH - Math.round(card.titleSize * 1.2)) / 2 - 2, size: card.titleSize, lh: Math.round(card.titleSize * 1.2), w: 600, c: p.screenInk }) +
    dots +
    div("a", card.pad, card.headerH - 1.5, cardInner, 1.5, `background:${p.screenLine};`) +
    rowHtml +
    `</div>`;

  // ---- the dust: one grain = one element with one track. Sources are rectangles that held ink, marks or paper.
  const rect = (o, dy0 = 0.18, dy1 = 0.82) => ({ x: o.x, y: o.y + o.h * dy0, w: o.w, h: o.h * (dy1 - dy0) });
  const sources = [];
  const src = (kind, r, n) => sources.push({ kind, ...r, n });
  src("ink", rect({ x: Ly.hl1.x, y: Ly.hl1.y, w: Ly.hl1.w, h: Ly.hs }, 0.22, 0.86), 28);
  src("ink", rect({ x: Ly.hl2.x, y: Ly.hl2.y, w: Ly.hl2.w, h: Ly.hs }, 0.22, 0.86), 28);
  src("ink", rect(Ly.sc, 0.2, 0.8), 22);
  const wOf = (str, size) => text.measure(FONTS.text.file, str, { size });
  src("ink", { x: card.x + card.pad, y: card.y + card.headerH / 2 - card.titleSize * 0.4, w: Math.min(wOf(c.card.title, card.titleSize), cardInner), h: card.titleSize * 0.8 }, 12);
  c.items.forEach((it, i) => {
    const r = Ly.rows[i];
    const nw = wOf(it.name, card.nameSize);
    src("ink", { x: card.x + card.pad + TILE + 24, y: r.mid - card.nameSize * 0.36, w: nw, h: card.nameSize * 0.72 }, 16);
    src("accent", { x: card.x + pillX(i), y: r.mid - card.pillH / 2, w: card.pillW[i], h: card.pillH }, 14);
    src("accent", { x: card.x + card.pad, y: r.mid - TILE / 2, w: TILE, h: TILE }, 2);
    src("muted", { x: card.x + card.pad, y: r.mid - TILE / 2, w: TILE, h: TILE }, 5);
  });
  src("accent", { x: Ly.bar.x, y: Ly.bar.y, w: Ly.bar.w, h: Ly.bar.h }, 10);
  src("muted", { x: card.x + card.w - card.pad - 40, y: card.y + 38, w: 40, h: 14 }, 4);
  const have = sources.reduce((a, r) => a + r.n, 0);
  src("paper", { x: card.x + 6, y: card.y + 6, w: card.w - 12, h: card.h - 12 }, DUST.count - have);

  const reach = P.reach;
  const front = (x, y) => {
    const k = clamp(Math.floor(y / P.stripe), 0, nStripe - 1);
    return clamp((x - off[k] - edge.er0) / (edge.er1 - edge.er0), 0, 1);
  };
  const grains = [];
  for (const r of sources)
    for (let i = 0; i < r.n; i++) {
      const x = r.x + rnd() * r.w;
      const y = r.y + rnd() * r.h;
      const t0 = r3(Math.max(m.d0, m.d0 + front(x, y) * T.dust - DUST.lead + rnd() * DUST.spread));
      const life = r3(DUST.life[0] + rnd() * (DUST.life[1] - DUST.life[0]));
      const u = rnd();
      const size = r.kind === "paper" ? 5 + 8 * u * u : r.kind === "accent" ? 4 + 5 * u * u : r.kind === "muted" ? 3.5 + 4 * u * u : 3.5 + 5.5 * u * u;
      const heavy = r.kind === "paper" ? 0.8 : 1;
      grains.push({
        kind: r.kind,
        x: Number((x - size / 2).toFixed(2)),
        y: Number((y - size / 2).toFixed(2)),
        size: Number(size.toFixed(2)),
        t0,
        t1: Math.min(r3(t0 + life), m.dustEnd),
        dx: Math.round(reach * heavy * (130 + 300 * rnd())),
        dy: -Math.round(reach * (30 + 190 * rnd())),
        gy: Math.round(reach * (10 + 110 * rnd())),
        wx: Math.round(reach * (rnd() - 0.5) * 90),
        wy: Math.round(reach * (rnd() - 0.5) * 110),
        rot: Math.round((rnd() - 0.5) * (r.kind === "paper" ? 720 : 120)),
      });
    }
  const colorOf = { ink: p.ink, accent: p.accent, paper: p.screen, muted: p.screenMuted };
  const dustHtml = grains
    .map(
      (g, i) =>
        `<i class="dg${g.kind === "paper" ? " q" : ""}" id="d${i}" style="left:${px(g.x)};top:${px(g.y)};width:${px(g.size)};height:${px(g.size)};background:${colorOf[g.kind]};--dx:${g.dx}px;--dy:${g.dy}px;--gy:${g.gy}px;--wx:${g.wx}px;--wy:${g.wy}px;--rot:${g.rot}deg"></i>`,
    )
    .join("");

  // ---- the closing line (under the card until the gust uncovers it), the chip and the brand
  const cl = Ly.closing;
  const closingHtml =
    `<div class="a clm" id="cl" ${UNDER} style="left:0;top:${px(cl.y)};width:${px(W)};height:${px(cl.bar.y - cl.y + cl.bar.h)}">` +
    cl.lines.map((l, i) => `<div class="hd" id="cl-${i + 1}" ${UNDER} style="left:${px(l.x)};top:${px((i) * cl.lh)};font-size:${px(cl.size)};line-height:${px(cl.lh)}">${esc(l.text)}</div>`).join("") +
    `<div class="ul" id="cl-bar" ${UNDER} style="left:${px(cl.bar.x)};top:${px(cl.bar.y - cl.y)};width:${px(cl.bar.w)};height:${px(cl.bar.h)}"></div>` +
    `</div>`;
  const ch = Ly.chip;
  let reelX = 12 + ch.badge + 20 + ch.preW;
  let digitNo = 0;
  const reels = [];
  // the number's places, left to right: the leading ones (not there until the number has grown to them) and the rest (the units
  // digit, the decimal point and what follows it, and the words after the number)
  const leadHtml = [];
  const tailHtml = [];
  ch.parts.forEach((part) => {
    const into = part.lead ? leadHtml : tailHtml;
    if (!part.digit) {
      into.push(txt(part.ch, { l: reelX, t: 0, size: ch.size, lh: ch.h, w: 600, c: p.screenInk }));
      reelX += part.w;
      return;
    }
    const target = Number(part.ch);
    const cycles = digitNo++;
    const travel = cycles * 10 + target;
    const id = `rl-${reels.length}`;
    reels.push({ id, travel });
    // a window of one cell, fixed on the chip's line: the figures move inside it and are not seen outside it
    const cells = Array.from({ length: travel + 1 }, (_, j) => `<div class="cell" style="top:${px(j * ch.cell - ch.lift)};height:${px(ch.cell)};line-height:${px(ch.cell)};font-size:${px(ch.size)}">${j % 10}</div>`).join("");
    into.push(`<div class="reel" data-layout-allow-overflow style="left:${px(reelX)};top:${px((ch.h - ch.cell) / 2 + ch.lift)};width:${px(part.w)};height:${px(ch.cell)}"><div class="strip" id="${id}" style="height:${px((travel + 1) * ch.cell)}">${cells}</div></div>`);
    reelX += part.w;
  });
  const post = ch.post ? txt(ch.post, { l: 12 + ch.badge + 20 + ch.preW + ch.numW, t: 0, size: ch.size, lh: ch.h, w: 600, c: p.screenInk, css: "white-space: pre;" }) : "";
  const whole = `left:0;top:0;width:${px(ch.w)};height:${px(ch.h)}`;
  const chipHtml =
    `<div class="chip" id="chip" style="left:${px(ch.x)};top:${px(ch.y)};width:${px(ch.w)};height:${px(ch.h)}">` +
    div("badge", 12, 12, ch.badge, ch.badge, "", `<div class="mark" id="chk-mark" style="inset:${px(ch.badge * 0.2)}">${tick(3.4, p.onAccent)}</div>`, "chk") +
    (ch.pre ? txt(ch.pre, { id: "chip-pre", l: 12 + ch.badge + 20, t: 0, size: ch.size, lh: ch.h, w: 600, c: p.screenInk, css: "white-space: pre;" }) : "") +
    (leadHtml.length ? `<div class="a" id="chip-lead" style="${whole}">${leadHtml.join("")}</div>` : "") +
    `<div class="a" id="chip-tail" style="${whole}">${tailHtml.join("")}${post}</div>` +
    `</div>`;
  const b = Ly.brand;
  const brandHtml = b ? `<div class="hd" id="brand" style="left:${px(b.x)};top:${px(b.y)};font-size:${px(b.size)};line-height:${px(b.h)}">${esc(c.brand)}</div>` : "";

  s.layer("backdrop", "ground", `<div class="ground"></div>`);
  s.layer("title", "words", closingHtml + chipHtml + brandHtml);
  s.layer("graphics", "stage", `<div class="wrap" id="wrap">${lineHtml}${cardHtml}</div><div class="dust" id="dust" data-layout-ignore>${dustHtml}</div>`);

  // ---- sections: one reviewer still each, in the middle of a pause
  let from = 0;
  SECTIONS.forEach(([id, label], i) => {
    const last = i === SECTIONS.length - 1;
    const d = last ? r3(D - from) : lengthForHold(from, m.holds[i], D - from - 0.2);
    if (d == null || !(d > 0.1)) throw new Error(`timing: no room for the ${id} section's still at ${m.holds[i]} s`);
    s.section(id, from, d, { label });
    from = r3(from + d);
  });

  // ---- beat: the stroke under the line is drawn
  s.set("ul", "sx", 0);
  s.tween("ul", "sx", m.ul0, m.ul1, 0, 1, "inOut");

  // ---- beat: the second line comes up; the band of light goes down the card; each row is marked as the band's centre reaches it
  s.set("sc", "opacity", 0);
  s.set("sc", "y", 20);
  s.set("sc", "blur", 8);
  s.tween("sc", "opacity", m.sc0, r3(m.sc0 + 0.4), 0, 1, "out");
  s.tween("sc", "y", m.sc0, r3(m.sc0 + 0.4), 20, 0, "out");
  s.tween("sc", "blur", m.sc0, r3(m.sc0 + 0.4), 8, 0, "out");
  const rowFirst = card.headerH + card.rowH / 2; // card-local y of the first row's centre
  const speed = card.rowH / (m.marks[1] - m.marks[0]); // units per second: one row between two marks
  const centreAt = (t) => rowFirst + (t - m.marks[0]) * speed;
  s.set("band", "opacity", 0);
  s.tween("band", "opacity", m.band0, r3(m.band0 + 0.3), 0, 1, "out");
  s.tween("band", "opacity", r3(m.bandEnd - 0.3), m.bandEnd, 1, 0, "in");
  s.set("band", "y", Number((centreAt(m.band0) - BAND_H / 2).toFixed(2)));
  s.tween("band", "y", m.band0, m.bandEnd, Number((centreAt(m.band0) - BAND_H / 2).toFixed(2)), Number((centreAt(m.bandEnd) - BAND_H / 2).toFixed(2)), "linear");
  c.items.forEach((_, i) => {
    const t = m.marks[i];
    const e = r3(t + MARK_LEN);
    s.set(`mk-${i}`, "sx", 0);
    s.tween(`mk-${i}`, "sx", t, e, 0, 1, "out");
    s.set(`pr-${i}`, "color", p.screenInk);
    s.tween(`pr-${i}`, "color", t, e, p.screenInk, p.onAccent, "inOut");
    s.set(`tl-${i}`, "bg", p.field);
    s.tween(`tl-${i}`, "bg", t, e, p.field, p.accent, "inOut");
    s.set(`tl-t-${i}`, "color", p.screenMuted);
    s.tween(`tl-t-${i}`, "color", t, e, p.screenMuted, p.onAccent, "inOut");
    s.key(`tl-${i}`, "scale", 0, 1);
    s.key(`tl-${i}`, "scale", t, 1, "out");
    s.key(`tl-${i}`, "scale", r3(t + 0.12), 1.1, "inOut");
    s.key(`tl-${i}`, "scale", e, 1);
  });

  // ---- beat: the gust. The edge crosses the picture at a steady pace (a gust has no slow end); the closing line is uncovered behind it
  s.set("wrap", "--er", `${edge.er0}px`);
  s.tween("wrap", "--er", m.d0, m.erEnd, `${edge.er0}px`, `${edge.er1}px`, "linear");
  // once the edge has crossed, the mask hides every pixel of the wrapped picture; it is then switched off altogether, so that
  // nothing (the card, the lines) is left in the page to cover the closing line, as far as any layout check is concerned
  s.set("wrap", "opacity", 1);
  s.cut("wrap", "opacity", r3(m.erEnd + 0.1), 0);
  s.set("cl", "--er", `${edge.er0}px`);
  s.tween("cl", "--er", m.d0, m.erEnd, `${edge.er0}px`, `${edge.er1}px`, "linear"); // its mask: shown only behind the edge
  s.set("cl", "opacity", 0);
  s.cut("cl", "opacity", m.d0, 1); // switched on at the gust's start; its mask shows nothing of it yet
  s.set("cl", "blur", 5);
  s.tween("cl", "blur", m.d0, m.erEnd, 5, 0, "out");
  s.set("cl", "scale", 0.965);
  s.tween("cl", "scale", m.d0, m.erEnd, 0.965, 1, "out");
  grains.forEach((g, i) => s.tween(`d${i}`, "--p", g.t0, g.t1, 0, 1, "linear"));

  // ---- beat: the chip comes up with its badge, then its number rolls to the final value and the shot is done
  s.set("chip", "opacity", 0);
  s.set("chip", "y", 26);
  s.set("chip", "scale", 0.94);
  s.tween("chip", "opacity", m.chip0, r3(m.chip0 + CHIP_LEN), 0, 1, "out");
  s.tween("chip", "y", m.chip0, r3(m.chip0 + CHIP_LEN), 26, 0, "out");
  s.tween("chip", "scale", m.chip0, r3(m.chip0 + CHIP_LEN), 0.94, 1, "out");
  for (const r of reels) {
    s.set(r.id, "y", 0);
    if (r.travel > 0) s.tween(r.id, "y", m.roll0, m.rollEnd, 0, -r.travel * ch.cell, "out");
  }
  // the chip's base and its badge (with the tick drawn in it) arrive first; the number rolls only when they have
  s.set("chk", "scale", 0);
  s.tween("chk", "scale", m.badge0, m.roll0, 0, 1, "backOut");
  s.set("chk-mark", "clipRight", 100);
  s.tween("chk-mark", "clipRight", r3(m.badge0 + 0.05), m.roll0, 100, 0, "out");
  // the places of the number: until it rolls the chip reads the plain start value (0, or 0.0 with a decimal), centred as it is. Just
  // after the number has started to roll the leading places (the tens, the hundreds...) come in and the words move apart to make
  // room for them, half of the room each way: the words in front slide left, the units digit and what follows slide right. The
  // places and the move share one curve and one span (FILL), and the move is over while the number is still rolling
  if (ch.leadW > 0) {
    const half2 = Number((ch.leadW / 2).toFixed(2));
    const f0 = r3(m.roll0 + FILL.at);
    const f1 = r3(f0 + FILL.len);
    if (ch.pre) {
      s.set("chip-pre", "x", half2);
      s.tween("chip-pre", "x", f0, f1, half2, 0, "inOut");
    }
    s.set("chip-tail", "x", -half2);
    s.tween("chip-tail", "x", f0, f1, -half2, 0, "inOut");
    s.set("chip-lead", "opacity", 0);
    s.tween("chip-lead", "opacity", f0, f1, 0, 1, "inOut");
  }
  // the brand (only when set) is not animated: it is on the picture from the first frame to the last, outside the gust's mask
}
