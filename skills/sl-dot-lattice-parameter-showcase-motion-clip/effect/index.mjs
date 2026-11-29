// Dot lattice parameter showcase: one held picture that is also a demonstration. A big lattice of dots is the hero; a narrow
// panel of six sliders sits beside it. The sliders are touched one after the other: the row lights up, its slider thumb
// slides (its number counts with it), and the lattice follows the thumb a moment later, as much of the setting as the slider
// has been moved, so every change on the picture has a visible cause on the panel and none waits for the thumb to arrive and
// then jumps. Each of the six settings is a field laid over the whole lattice, not a flat tweak, and they pile up: size
// (halftone: large dots at one corner, small at the other), gap (the whole lattice opens up), stagger (every other row slides
// half a step, all rows slide against each other in a slow wave and the dots are lifted and dropped along each row), density
// (everything outside a circle is cut away), tilt (the dots draw out into strokes that swirl round a centre) and tint (the
// palette's accent tones, strongest at that centre). The lattice ends as one picture with a centre, a flow and depth. After the
// sixth slider the panel and the title leave, the lattice glides to the middle of the picture and grows a little, one wave runs
// through it, and the closing line comes up under it, its first words marked with an accent bar. The picture is then still for
// 1.35 s (never less than 1.2 s).
//
// Layers (back to front), design units of the canvas:
//   backdrop 100  ground    palette colour and the grid
//   title    200  headline  the opening line, the closing line with its marker bar, the optional brand
//   graphics 400  stage     the panel (rows, sliders, pill) and the lattice
//
// The lattice is one container (#lat) with seven registered numbers (--pa ... --pf, 0 to 1, one per setting, and --pw for the
// closing wave), animated by the engine like any other track. Every dot (an <i>) carries its grid position and the values of
// the fields at its place, all worked out here from formulas and one low-discrepancy sequence (no random number is ever drawn:
// two builds are the same file), and derives its own position, size, stroke and colour from those numbers with CSS calc(). A
// setting reaches each dot a little later than its neighbour (a ripple whose direction is the setting's own). Nothing is
// animated per dot, and a frame is a pure function of the clip time. The wrapper #lm carries the glide to the middle.
//
// Aspects: 16:9 puts the title and the panel in a column on the left and the lattice on the right, inside the outer 96 units
// (the lattice is a drawing, the text is what has to stay inside); 9:16 puts the title first, then the lattice, then the panel,
// between 200 px from the top and 340 px from the bottom of the 1080×1920 canvas (the platforms' safe area), centred sideways.
// Palettes: paper (light, the default), clay (a terracotta ground, not dark) and night (the dark one). The optional copy.brand
// is one line of text (the headline's typeface, no logo), 44 units or more, on the picture from the first frame to the last (no
// track: it never moves or fades): above the opening line at the top left in 16:9, above it at the top centre in 9:16 (there the
// opening line starts lower and the lattice is a little smaller, so that the lattice keeps its air). When it is not set, nothing
// of it is in the picture at all (no markup, no style, no track) and the picture is the one it always was.
//
// clip.json: copy.{title, titleRest, closing, closingRest, panel, knobs[6], brand (optional)}; timing.{first, beat, pause}. A
// knob is its name, or {name, from, to}: the number the slider shows at rest and after it has moved (whole numbers, 0 to 100:
// the thumb's place on its track and the number on the panel; the lattice is not touched by them).
// Text is sized from the bundled fonts (ctx.text) and a line that cannot fit even at its smallest size is reported with
// s.warn (run.mjs --production refuses it). Names rewritten while the panel heading and the opening line still say the
// defaults, or one of the two lines rewritten and the other left, are reported with s.advise: the picture would contradict
// itself.

export const meta = {
  id: "sl-dot-lattice-parameter-showcase-motion-clip",
  title: "Dot lattice parameter showcase",
  duration: 9.6,
  aspects: ["16:9", "9:16"],
  previewExample: "default",
  defaultPalette: "paper",
  palettes: {
    // ground/line: the backdrop and its grid; ink: text on it and the dots at rest; accent/onAccent: the sliders, the pill, the
    // marker bar and what is drawn on them; shadow/edge: a surface's drop shadow and its 1.5-unit outline; screen…: the panel
    // (ink, muted ink, hairline, field, track/thumb off); toneA/toneC: the light and the deep end of the accent family that the
    // tint setting paints the dots with (the accent itself lies between them). The tone that stands out most from the ground
    // goes to the centre of the lattice, the other to its rim.
    paper: {
      ground: "#F2EFE7", line: "#E3DFD5", ink: "#1E1D1A", accent: "#FF5B3A", onAccent: "#1E1D1A",
      shadow: "rgba(30, 29, 26, 0.30)", edge: "rgba(30, 29, 26, 0.10)",
      screen: "#FFFFFF", screenInk: "#1E1D1A", screenMuted: "#6B6E74", screenLine: "#E8E9EC", switchOff: "#D5D7DC",
      toneA: "#FF8466", toneC: "#C83A1E",
    },
    clay: {
      ground: "#A9533B", line: "#B6614A", ink: "#FBEFE3", accent: "#FFD166", onAccent: "#2B1710",
      shadow: "rgba(45, 15, 6, 0.50)", edge: "rgba(251, 239, 227, 0.30)",
      screen: "#251610", screenInk: "#FBEFE3", screenMuted: "#C8A899", screenLine: "#3B2820", switchOff: "#5C4338",
      toneA: "#FFE8A8", toneC: "#E39A24",
    },
    night: {
      ground: "#0D0F13", line: "#1B1E24", ink: "#EEF1F5", accent: "#C6F432", onAccent: "#0D0F13",
      shadow: "rgba(0, 0, 0, 0)", edge: "#3A4250",
      screen: "#151921", screenInk: "#EEF1F5", screenMuted: "#9BA4B3", screenLine: "#262C37", switchOff: "#3C4452",
      toneA: "#E4FA86", toneC: "#78AD1B",
    },
  },
  assets: {},
  // poster: the moment of the marketplace card's picture (seconds): the middle of the final stillness, 8.25 to 9.6 s
  preview: { subsetFonts: true, poster: 8.925 },
};

export const FONTS = {
  head: { family: "Smiley Sans", file: "assets/fonts/SmileySans-Oblique.ttf", weight: 400 },
  text: { family: "Barlow", file: "assets/fonts/Barlow-SemiBold.ttf", weight: 600 },
  ui: { family: "Barlow", file: "assets/fonts/Barlow-Medium.ttf", weight: 500 },
};

export const DEFAULT_COPY = {
  title: "Six sliders",
  titleRest: "shape a plain grid.",
  closing: "Six numbers",
  closingRest: "hold the whole look.",
  panel: "Dot controls",
  knobs: ["Size", "Gap", "Stagger", "Density", "Tilt", "Tint"],
};

// The six sliders: the number each shows at rest and after it has been moved (0 to 100), the defaults. A clip can show its own
// (copy.knobs[i].from / .to): they move the thumb and count the number on the panel and nothing else. The lattice is driven by
// its own 0-to-1 numbers; these are what the panel says. Density counts the dots kept, so by default it goes down (a circle of
// 0.86 of the lattice's half-width keeps about 58 % of the dots).
export const KNOBS = [
  { rest: 18, to: 76 },
  { rest: 30, to: 64 },
  { rest: 0, to: 100 },
  { rest: 100, to: 58 },
  { rest: 0, to: 62 },
  { rest: 0, to: 88 },
];

// Default beat (seconds). The first row's highlight starts at `first`; one follows every `beat`. Inside a beat, from its start a:
// the pill glides to the row (0.30 s), the slider thumb slides from a + 0.15 to a + 0.60 (the number counts with it, the track
// turns to the accent) and the lattice follows the thumb: the same run on the same curve (RUN, a gentle ease with no steep middle),
// 0.08 s behind it (a + 0.23 to a + 0.68), so the picture shows as much of a setting as the slider has been moved, a moment
// later, and no setting waits for the thumb to arrive and then jumps. The cause is under way before the effect begins and the
// effect lands after the cause. Each beat is settled 0.68 s after it started and the next one begins `beat` - 0.68 s later (0.32 s
// by default): a reviewer's still sits in the middle of that gap. Then the finale, from the moment a seventh beat would have
// begun (`fin`): panel and title leave (0.45 s), the lattice glides to the middle of the picture and grows by 6 to 13 % (0.80 s
// from fin + 0.15), one wave runs through it (0.90 s from fin + 0.85), the closing line comes up (0.55 s from fin + 1.10) and its
// marker bar draws on (0.45 s from fin + 1.60). Everything is still from `end` to the last frame, 1.35 s by default.
export const TIMING = { first: 0.2, beat: 1.0, pause: 0 };
export const TIMING_RANGE = { first: [0.15, 0.35], beat: [0.85, 1.0], pause: [0, 0.1] };
export const HOLD = 1.2; // seconds of stillness the clip must end with
const BEAT = { pill: 0.3, thumbAt: 0.15, thumb: 0.5, lag: 0.05 };
// the run of a slider and of the lattice behind it: ease in and out, but without the steep middle of `inOut` (the thumb and the
// picture change evenly while it runs, so the picture is never mostly done in the last few frames)
export const RUN = "cubic-bezier(0.37, 0, 0.63, 1)";
const SETTLE = Number((BEAT.thumbAt + BEAT.lag + BEAT.thumb).toFixed(3)); // the lattice has finished following the thumb
const FIN = { out: [0, 0.45], move: [0.15, 0.95], wave: [0.85, 1.75], line: [1.1, 1.65], bar: [1.6, 2.05] };
const r3 = (v) => Number(Number(v).toFixed(3));
// the 0.05 s grid: the moments a beat starts on, so that the numbers in the brief and the tests are plain
const g = (v) => Math.round(v * 20 + 1e-9) / 20;

/** The moments of the clip (seconds) for a timing: what happens when, and where the reviewer's stills have to be. */
export function schedule(T = TIMING, D = meta.duration) {
  const act = [0, 1, 2, 3, 4, 5].map((k) => g(T.first + k * T.beat));
  const settle = act.map((a) => r3(a + SETTLE));
  const fin = r3(act[5] + T.beat + T.pause);
  const at = ([a, b]) => [r3(fin + a), r3(fin + b)];
  const out = at(FIN.out);
  const move = at(FIN.move);
  const wave = at(FIN.wave);
  const line = at(FIN.line);
  const bar = at(FIN.bar);
  const end = Math.max(out[1], move[1], wave[1], line[1], bar[1]);
  // the reviewer's stills: one settled picture each. The first before the first beat, one in the middle of the gap after each
  // beat, the last in the middle of the final stillness (the length of the last section decides where its own still falls)
  const half = r3((T.beat - SETTLE) / 2);
  const holds = [r3(holdOffset(T.first)), ...settle.map((s) => r3(s + half)), r3((end + D) / 2)];
  return { act, settle, fin, out, move, wave, line, bar, end, holds };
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
  ["ready", "the first picture: the title, six sliders at rest, the plain lattice"],
  ["knob1", "first slider moved: the dots run from small at one corner to large at the other"],
  ["knob2", "second slider moved: the whole lattice has opened up"],
  ["knob3", "third slider moved: the rows have turned into waves, alternate rows against each other"],
  ["knob4", "fourth slider moved: everything outside a circle has been cut away"],
  ["knob5", "fifth slider moved: the dots are strokes that swirl round a centre"],
  ["knob6", "sixth slider moved: the dots take the accent tones, strongest at the centre"],
  ["closing", "the closing line under the finished lattice, which now sits in the middle of the picture"],
];

// Type, design units. The floors are the smallest a fitted line may shrink to: 28 units is 18.7 px in the 720p preview. The
// brand is never smaller than 44: a name that does not fit its room at 44 is a warning, not a smaller name.
export const TYPE = {
  open: { want: { "16:9": 60, "9:16": 62 }, floor: 40 },
  close: { want: { "16:9": 88, "9:16": 88 }, floor: 52 },
  brand: { want: 44, floor: 44 },
  label: { "16:9": [40, 28], "9:16": [34, 28] },
  value: { "16:9": 36, "9:16": 32 },
  panel: { "16:9": [30, 28], "9:16": [30, 28] },
};

// The picture in design units. open: the opening line in one row (x the left edge, or cx the centre; room the width it may
// use). panel: boxes and the panel-local columns (rows: first row top and row pitch; label/track/value: the three columns of a
// row), exit the way the panel leaves. lat: the lattice at its place while the sliders are touched (cx, cy; side the width of
// the full square at the end of the gap setting) and at its place at the end (endX, endY, endScale). close: the closing line
// (y its top, row: both halves on one row, else two lines, cx the centre). brand: where the brand comes up. The lattice is
// drawn on LAT.side units and scaled to `side`.
// 16:9: the title and the panel form a column 640 wide on the left (194 to 834), the lattice is 840 wide on the right (cx 1346,
// 926 to 1766; with the stagger's waves and the dots' own size it stays within x 900 to 1790 and y 90 to 985); text stays inside
// the outer 96 units. 9:16: the title from y 218, the lattice (724 wide, 361 to 1085 before the waves; they take it to about 340
// to 1107, never closer than 40 units to the title's bar or to the panel), the panel from y 1152 to 1580 (340 from the bottom);
// nothing to be read above y 200. brand: the optional line, at the top left above the opening line in 16:9 (room: it ends well
// before the finished lattice's disc), at the top centre in 9:16, on the line 200 px from the top; there `withBrand` is what
// changes with it: the opening line starts below it (y 263) and the lattice is a little smaller (684 wide) and lower, so that it
// keeps 40 units of air above and below at its widest. The lattice's size at the end is the same either way (side x endScale).
export const LAYOUT = {
  "16:9": {
    grid: 72,
    hair: 1.5,
    open: { x: 194, y: 192, room: 640, bar: 10 },
    panel: { x: 194, y: 300, w: 640, h: 600, head: { x: 44, y: 30 }, rows: { y0: 96, pitch: 80 }, label: { x: 44, room: 188 }, track: { x: 256, w: 220 }, value: { right: 40, w: 90 }, exit: { x: -60, y: 0 } },
    lat: { cx: 1346, cy: 540, side: 840, endX: 960, endY: 466, endScale: 1.06 },
    close: { y: 860, row: true, cx: 960, room: 1500, bar: 11 },
    brand: { x: 194, y: 100, room: 500 },
  },
  "9:16": {
    grid: 72,
    hair: 2,
    open: { cx: 540, y: 218, room: 888, bar: 10 },
    panel: { x: 96, y: 1152, w: 888, h: 428, head: { x: 44, y: 26 }, rows: { y0: 72, pitch: 54 }, label: { x: 44, room: 232 }, track: { x: 300, w: 400 }, value: { right: 44, w: 90 }, exit: { x: 0, y: 70 } },
    lat: { cx: 540, cy: 725, side: 724, endX: 540, endY: 752, endScale: 1.1862 },
    close: { y: 1196, row: false, cx: 540, room: 888, bar: 12 },
    brand: { cx: 540, y: 200, room: 888 },
    withBrand: { open: { y: 263 }, lat: { cy: 748, side: 684, endScale: 1.2556 } },
  },
};

/** The layout of an aspect for a clip: with a brand, an aspect that has to make room for it (`withBrand`) moves the opening line and the lattice. */
export function layoutFor(aspect, brand) {
  const L = LAYOUT[aspect];
  if (!L) throw new Error(`this effect lays out ${Object.keys(LAYOUT).join(" and ")}, not ${aspect}`);
  if (!brand || !L.withBrand) return L;
  return { ...L, open: { ...L.open, ...L.withBrand.open }, lat: { ...L.lat, ...L.withBrand.lat } };
}

// The lattice: N × N dots on a pitch that the gap setting moves from p0 to p1 (side = (N - 1) p1, the full square); a dot is d0
// across at rest and, after the size setting, between lo and hi by its place; st the stagger's amplitude (the lift of a dot) and
// sl the slide of a row (a share of the pitch, on top of the quarter-pitch every other row slides); the disc that the density
// setting leaves has the radius CUT of the lattice's half-width (from: where it starts; the radius closes fast at first and slowly
// at the end, so that the share of dots kept follows the number on the panel: half way, about three quarters are left). SPREAD is the share of a setting's run that is spent on the ripple (the place at which a dot starts); a dot
// itself takes the rest of the run, so every dot is under way during most of the slider's travel.
export const LAT = { n: 29, side: 840, p0: 23.2, p1: 30, d0: 9, lo: 4.5, hi: 21.5, st: 18, sl: 0.25 };
export const CUT = { from: 1.56, to: 0.86, soft: 0.14 };
const SPREAD = 0.25;

const px = (v) => `${Number(Number(v).toFixed(3))}px`;
const num3 = (v) => Number(Number(v).toFixed(3));
// After any `font:` shorthand in the same rule: the shorthand resets font-kerning and font-variant-ligatures, and the
// preview's font subsets have no kerning, so text that kerns in the buyer's full font comes out narrower there.
const TEXT_CSS = "font-kerning: none; font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0; white-space: nowrap;";
const hexA = (hex, a) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const lum = (h) => {
  const c = [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

function checked(copy, tm) {
  const text = (v, what) => {
    if (typeof v === "number") return String(v);
    if (typeof v !== "string") throw new Error(`${what}: text expected`);
    return v;
  };
  const knobs = Array.isArray(copy.knobs) ? copy.knobs : DEFAULT_COPY.knobs;
  if (knobs.length !== 6) throw new Error("copy.knobs: give exactly six names");
  // a knob is its name, or { name, from, to }: the numbers the panel shows (whole numbers on the track's own scale, 0 to 100)
  const whole = (v, what) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100) throw new Error(`${what} ${JSON.stringify(v)}: use a whole number from 0 to 100 (the slider's own scale)`);
    return v;
  };
  const names = [];
  const values = [];
  knobs.forEach((k, i) => {
    const at = `copy.knobs[${i}]`;
    if (k !== null && typeof k === "object" && !Array.isArray(k)) {
      for (const key of Object.keys(k)) if (!["name", "from", "to"].includes(key)) throw new Error(`${at}.${key}: not a field of a slider; use name, from and to`);
      names.push(text(k.name, `${at}.name`));
      values.push({ rest: k.from === undefined ? KNOBS[i].rest : whole(k.from, `${at}.from`), to: k.to === undefined ? KNOBS[i].to : whole(k.to, `${at}.to`) });
    } else {
      names.push(text(k, at));
      values.push({ rest: KNOBS[i].rest, to: KNOBS[i].to });
    }
  });
  const out = {
    title: text(copy.title ?? DEFAULT_COPY.title, "copy.title"),
    titleRest: text(copy.titleRest ?? DEFAULT_COPY.titleRest, "copy.titleRest"),
    closing: text(copy.closing ?? DEFAULT_COPY.closing, "copy.closing"),
    closingRest: text(copy.closingRest ?? DEFAULT_COPY.closingRest, "copy.closingRest"),
    panel: text(copy.panel ?? DEFAULT_COPY.panel, "copy.panel"),
    knobs: names,
    values,
    // optional, no default: empty means no brand line at all
    brand: text(copy.brand ?? "", "copy.brand").trim(),
  };
  const T = { ...TIMING };
  for (const [k, [lo, hi]] of Object.entries(TIMING_RANGE)) {
    if (tm?.[k] === undefined) continue;
    const v = Number(tm[k]);
    if (!(v >= lo && v <= hi)) throw new Error(`timing.${k} ${JSON.stringify(tm[k])}: use ${lo} to ${hi} seconds`);
    T[k] = v;
  }
  return { copy: out, T };
}

/** Largest whole-pixel size ≤ want that fits; warns (run.mjs --production refuses) when even the floor overflows. */
function sized(s, text, font, line, want, room, floor, what) {
  const f = text.fit(font.file, [line], { size: want, maxWidth: room, minSize: floor });
  if (!f.fits) s.warn(`${what} "${line}" is too long: shorten it (it needs ${f.widths[0]} units at ${f.size}, the room is ${Math.round(room)})`);
  return f.size;
}

// Which texts have to change together. Rewriting a group's first part and leaving every text of its second part at the default
// gives a picture that says two things; the clip is valid, so this is advice, not a warning.
export const STORY = [
  { what: "the six slider names", from: ["knobs"], keep: ["panel", "title", "titleRest"] },
  { what: "the opening line", from: ["title", "titleRest"], keep: ["closing", "closingRest"] },
  { what: "the closing line", from: ["closing", "closingRest"], keep: ["title", "titleRest"] },
];
const same = (a, b) => JSON.stringify(a).replace(/\s+/g, " ") === JSON.stringify(b).replace(/\s+/g, " ");
const pick = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);

function storyAdvice(s, copy) {
  for (const g2 of STORY) {
    const changed = g2.from.some((k) => !same(pick(copy, k), pick(DEFAULT_COPY, k)));
    const untouched = g2.keep.every((k) => same(pick(copy, k), pick(DEFAULT_COPY, k)));
    if (!changed || !untouched) continue;
    const fields = g2.keep.map((k) => `copy.${k}`).join(", ");
    s.advise(`${g2.what} (${g2.from.map((k) => `copy.${k}`).join(", ")}) were rewritten but ${fields} still say the defaults, so the picture will say two things: rewrite them to match (SKILL.md, "Keep the words in step")`);
  }
}

/**
 * The dots, worked out from formulas (no random numbers): grid position (u, v), the row's parity (s) and the fields at the
 * dot's place, with x and y the place across the lattice (-1 to 1, y down) and r the distance from the middle (0 to 1.41):
 *   sz   the diameter after the size setting: halftone, large towards the top left, small towards the bottom right (lo to hi)
 *   wy   the stagger's lift: a sine along the row whose phase drifts from row to row (-1 to 1); LAT.st units at the full setting
 *   rs   the stagger's slide of a whole row: a slow sine over the rows (-1 to 1); LAT.sl of a pitch at the full setting (every other
 *        row also slides a quarter of a pitch, opposite ways, in the css)
 *   r    the distance from the middle: the density setting cuts a disc round it, the closing wave runs along it
 *   th   the stroke's angle in degrees (-90 to 90): along a vortex round a centre a little up and left of the middle, turned
 *        a quarter-turn and a spiral twist from the direction to the centre; tl how much of a stroke the dot may become (0
 *        at the core of the vortex, so the core stays round); q2 the distance from that centre (0 to 1) that the tilt ripple
 *        starts from
 *   ux, uy  the unit vector away from the middle: the closing wave pushes the dots along it
 *   tier the accent tone: 0 at the core of the vortex, 1 further out, 2 at the rim (the distance is shaken a little by q, a
 *        value of the R2 low-discrepancy sequence, so the borders between the tiers are not ruled lines)
 */
export function latticeDots(n = LAT.n) {
  const c = (n - 1) / 2;
  const frac = (v) => v - Math.floor(v);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const smooth = (a, b, v) => {
    const t = clamp01((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const VX = -0.16;
  const VY = -0.12;
  const dots = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i - c;
      const v = j - c;
      const x = u / c;
      const y = v / c;
      const r = Math.hypot(x, y);
      const q = frac(0.5 + (i + 1) * 0.7548776662466927 + (j + 1) * 0.5698402909980532);
      const s = j % 2 ? 1 : -1;
      // size: a halftone ramp across the diagonal (1 at the top left corner, 0 at the bottom right)
      const t = clamp01((1 - (x + y) / 2) / 2);
      const fs = t ** 1.1;
      // stagger: a sine along the row, its phase drifting from row to row (alternate rows are also shifted sideways, in the css),
      // and a slide of the whole row, a slow sine over the rows (rs): neighbouring rows slide almost together, rows a few steps
      // apart slide against each other
      const wy = Math.sin(2 * Math.PI * 1.1 * x + 0.35 * j + 0.4);
      const rs = Math.sin(0.45 * j + 0.9);
      // tilt: along a vortex
      const dx = x - VX;
      const dy = y - VY;
      const rv = Math.hypot(dx, dy);
      let th = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 26) % 180;
      if (th > 90) th -= 180;
      if (th <= -90) th += 180;
      const tl = smooth(0.04, 0.36, rv);
      const h = clamp01(rv / 1.12 + (q - 0.5) * 0.24);
      dots.push({
        u,
        v,
        s,
        q: num3(q),
        sz: num3(LAT.lo + (LAT.hi - LAT.lo) * fs),
        wy: num3(wy),
        rs: num3(rs),
        r: num3(r),
        th: Math.round(th * 10) / 10,
        tl: num3(tl),
        q2: num3(clamp01(rv / 1.35)),
        ux: r > 0 ? num3(x / r) : 0,
        uy: r > 0 ? num3(y / r) : 0,
        tier: h < 0.34 ? 0 : h < 0.68 ? 1 : 2,
      });
    }
  return dots;
}

export function build(s, { aspect, canvas, palette: p, copy: given, timing: tm, esc, text }) {
  const { copy: c, T } = checked(given ?? {}, tm);
  const L = layoutFor(aspect, c.brand);
  storyAdvice(s, c);
  c.values.forEach((v, i) => {
    if (v.rest === v.to) s.warn(`copy.knobs[${i}]: from and to are both ${v.to}, so the slider would not move: give two different numbers`);
  });
  for (const f of Object.values(FONTS)) s.font(f);
  const W = canvas.w;
  const H = canvas.h;
  const D = s.duration;
  const m = schedule(T, D);
  if (!(m.end + HOLD <= D + 1e-9)) throw new Error(`timing: the closing line is settled at ${m.end} s, which leaves less than ${HOLD} s of stillness before ${D} s: shorten first, beat or pause`);

  // ---- what the type can be (one size per class: every line of the class has to fit)
  const pn = L.panel;
  const cls = (font, items, [want, floor], room) => Math.min(...items.map(([line, what]) => sized(s, text, font, line, want, room, floor, what)));
  const labelSize = cls(FONTS.text, c.knobs.map((t, i) => [t, `copy.knobs[${i}]`]), TYPE.label[aspect], pn.label.room);
  const panelSize = sized(s, text, FONTS.ui, c.panel, TYPE.panel[aspect][0], pn.w - pn.head.x - 40, TYPE.panel[aspect][1], "copy.panel");
  const valSize = TYPE.value[aspect];

  // ---- the two lines: the opening line (always one row) and the closing line (one row in 16:9, two lines in 9:16). The space
  // between the halves of a row is the font's own word space, the same as inside a half.
  const head = FONTS.head.file;
  const wid = (str, z) => text.measure(head, str, { size: z });
  const fitLine = (a, b, row, want, floor, room) => {
    const need = (z) => (row ? wid(a, z) + wid(" ", z) + wid(b, z) : Math.max(wid(a, z), wid(b, z)));
    let z = want;
    while (z > floor && need(z) > room) z -= 1;
    return { z, need: need(z) };
  };
  const lo = L.open;
  const lc = L.close;
  const op = fitLine(c.title, c.titleRest, true, TYPE.open.want[aspect], TYPE.open.floor, lo.room);
  if (op.need > lo.room) s.warn(`the opening line is too long: shorten copy.title / copy.titleRest (it needs ${Math.round(op.need)} units at ${op.z}, the room is ${lo.room})`);
  const cl = fitLine(c.closing, c.closingRest, lc.row, TYPE.close.want[aspect], TYPE.close.floor, lc.room);
  if (cl.need > lc.room) s.warn(`the closing line is too long: shorten copy.closing / copy.closingRest (it needs ${Math.round(cl.need)} units at ${cl.z}, the room is ${lc.room})`);
  const lineH = (z) => Number((z * 1.05).toFixed(2));

  // ---- the brand (optional): one line of text in the headline's typeface, there from the first frame to the last
  let brandSize = 0;
  let brandH = 0;
  let brandX = 0;
  if (c.brand) {
    brandSize = sized(s, text, FONTS.head, c.brand, TYPE.brand.want, L.brand.room, TYPE.brand.floor, "copy.brand");
    brandH = Math.round(brandSize * 1.2);
    brandX = L.brand.cx == null ? L.brand.x : r3((W - wid(c.brand, brandSize)) / 2);
  }

  // ---- the tones of the tint: the one that stands out most from the ground sits at the centre of the lattice
  const strong = contrast(p.ground, p.toneC) >= contrast(p.ground, p.toneA) ? p.toneC : p.toneA;
  const weak = strong === p.toneC ? p.toneA : p.toneC;
  const tones = [strong, p.accent, weak];

  // ---- css
  const G = L.grid;
  const latK = Number((L.lat.side / LAT.side).toFixed(4));
  for (const v of ["--pa", "--pb", "--pc", "--pd", "--pe", "--pf", "--pw"]) s.defineVar(v, "<number>", "0");
  c.values.forEach((k, i) => s.defineVar(`--kv${i}`, "<integer>", k.rest));
  const half = (LAT.n - 1) / 2;
  const span = (LAT.n - 1) * 2; // u + v runs over -(n-1) .. (n-1)
  s.css(`
.ground { position: absolute; inset: 0; background: ${p.ground}; }
.grid { position: absolute; inset: 0; background-image: linear-gradient(${p.line} ${px(L.hair)}, transparent ${px(L.hair)}), linear-gradient(90deg, ${p.line} ${px(L.hair)}, transparent ${px(L.hair)});
  background-size: ${G}px ${G}px; background-position: ${px((W % G) / 2)} ${px((H % G) / 2)}; }
.a { position: absolute; }
.s { position: absolute; ${TEXT_CSS} font-family: "Barlow", sans-serif; }
.surf { position: absolute; background: ${p.screen}; color: ${p.screenInk}; box-shadow: inset 0 0 0 1.5px ${p.edge}, 0 36px 72px -18px ${p.shadow}; }
.pill { position: absolute; background: ${hexA(p.accent, 0.14)}; }
.bar { position: absolute; background: ${p.accent}; }
.trk { position: absolute; background: ${p.screenLine}; }
.fill { position: absolute; transform-origin: 0 50%; }
.thumb { position: absolute; border-radius: 50%; }
.thumb i { position: absolute; border-radius: 50%; background: ${p.screen}; }
.val { position: absolute; ${TEXT_CSS} font-family: "Barlow", sans-serif; font-weight: 500; text-align: right; }
.val::after { content: counter(n); }
${KNOBS.map((_, i) => `#kv-${i} { counter-reset: n var(--kv${i}); }`).join("\n")}
.hl { position: absolute; left: 0; top: 0; }
.tg { position: absolute; font-family: "Smiley Sans", sans-serif; font-weight: 400; color: ${p.ink}; ${TEXT_CSS} }
.mk { position: absolute; border-radius: 999px; background: ${p.accent}; transform-origin: 0 50%; }
.lat { position: absolute; left: 0; top: 0; width: 0; height: 0; scale: ${latK};
  --A: var(--pa); --C: var(--pc); --Dn: var(--pd); --E: var(--pe); --F: var(--pf); --W: var(--pw);
  --P: calc(${LAT.p0} + ${r3(LAT.p1 - LAT.p0)} * var(--pb));
  --R: calc(${CUT.to} + ${r3(CUT.from - CUT.to)} * (1 - var(--pd)) * (1 - var(--pd)));
  --W2: calc(var(--pw) * 1.7 - 0.35); }
.lat i { position: absolute; left: 0; top: 0; border-radius: 999px;
  --a: clamp(0, (var(--A) - ${SPREAD} * (var(--u) + var(--v) + ${span / 2}) / ${span}) / ${r3(1 - SPREAD)}, 1);
  --c: clamp(0, (var(--C) - ${SPREAD} * (var(--u) + ${half}) / ${LAT.n - 1}) / ${r3(1 - SPREAD)}, 1);
  --e: clamp(0, (var(--E) - ${SPREAD} * var(--q2)) / ${r3(1 - SPREAD)}, 1);
  --f: clamp(0, (var(--F) - ${SPREAD} * (var(--u) - var(--v) + ${span / 2}) / ${span}) / ${r3(1 - SPREAD)}, 1);
  --z: clamp(0, (var(--R) - var(--r)) / ${CUT.soft}, 1);
  --b: clamp(0, 1 - max(var(--W2) - var(--r), var(--r) - var(--W2)) / 0.35, 1);
  --dm: calc((${LAT.d0} + (var(--sz) - ${LAT.d0}) * var(--a)) * var(--z) * (1 + 0.6 * var(--b)));
  --el: calc(var(--e) * var(--tl));
  --ww: calc(var(--dm) * (1 + 1.1 * var(--el)));
  --hh: calc(var(--dm) * (1 - 0.34 * var(--el)));
  --x: calc(var(--P) * (var(--u) + var(--c) * (0.25 * var(--s) + ${LAT.sl} * var(--rs))) + 8 * var(--b) * var(--ux));
  --y: calc(var(--P) * var(--v) + ${LAT.st} * var(--c) * var(--wy) + 8 * var(--b) * var(--uy));
  width: calc(var(--ww) * 1px); height: calc(var(--hh) * 1px);
  translate: calc((var(--x) - var(--ww) / 2) * 1px) calc((var(--y) - var(--hh) / 2) * 1px);
  rotate: calc(var(--th) * var(--e) * 1deg);
  background-color: color-mix(in srgb, ${p.ink} calc((1 - var(--f)) * (1 - 0.5 * var(--f)) * 100%), var(--tc)); }
`);

  // ---- html helpers
  const div = (cls2, l, t, w, h, css = "", inner = "", id = "", attr = "") =>
    `<div${id ? ` id="${id}"` : ""}${attr ? ` ${attr}` : ""} class="${cls2}" style="left:${px(l)};top:${px(t)};${w == null ? "" : `width:${px(w)};`}${h == null ? "" : `height:${px(h)};`}${css}">${inner}</div>`;
  const txt = (str, o) =>
    `<div${o.id ? ` id="${o.id}"` : ""} class="${o.cls ?? "s"}" style="${o.right == null ? `left:${px(o.l)}` : `right:${px(o.right)}`};top:${px(o.t)};font-size:${px(o.size)};line-height:${px(o.lh ?? Math.round(o.size * 1.2))};font-weight:${o.w ?? 600};color:${o.c ?? p.screenInk};${o.css ?? ""}">${esc(str)}</div>`;

  // ---- the panel: heading, hairlines, the pill (under every row's words), six rows of name, slider and number
  const rowTop = (i) => pn.rows.y0 + i * pn.rows.pitch;
  const rowMid = (i) => rowTop(i) + pn.rows.pitch / 2;
  const pillH = pn.rows.pitch - 14;
  const lh = (z) => Math.round(z * 1.2);
  const trackW = pn.track.w;
  const rowsHtml = KNOBS.map((_, i) => {
    const y = rowMid(i);
    return (
      txt(c.knobs[i], { id: `kl-${i}`, l: pn.label.x, t: y - lh(labelSize) / 2, size: labelSize, lh: lh(labelSize), w: 600, c: p.screenMuted }) +
      div("trk", pn.track.x, y - 5, trackW, 10, "border-radius:5px;") +
      div("fill", pn.track.x, y - 5, trackW, 10, `border-radius:5px;background:${p.switchOff};`, "", `kf-${i}`) +
      div("thumb", pn.track.x - 18, y - 18, 36, 36, `background:${p.switchOff};`, `<i style="left:11px;top:11px;width:14px;height:14px"></i>`, `kt-${i}`) +
      `<div id="kv-${i}" class="val" style="right:${px(pn.value.right)};top:${px(y - lh(valSize) / 2)};width:${px(pn.value.w)};font-size:${px(valSize)};line-height:${px(lh(valSize))};color:${p.screenMuted}"></div>`
    );
  }).join("");
  const hairs = [1, 2, 3, 4, 5].map((i) => div("a", 28, rowTop(i), pn.w - 56, L.hair, `background:${p.screenLine};`)).join("");
  const panelHtml =
    `<div id="pn" class="surf" style="left:${px(pn.x)};top:${px(pn.y)};width:${px(pn.w)};height:${px(pn.h)};border-radius:36px">` +
    txt(c.panel, { l: pn.head.x, t: pn.head.y, size: panelSize, lh: lh(panelSize), w: 500, c: p.screenMuted, css: "letter-spacing:0.03em;" }) +
    hairs +
    div("pill", 14, rowTop(0) + 7, pn.w - 28, pillH, "border-radius:22px;opacity:0;", div("bar", 10, 14, 5, pillH - 28, "border-radius:3px;"), "pn-pill") +
    rowsHtml +
    `</div>`;

  // ---- the lattice, in a wrapper that carries it to the middle of the picture at the end
  const dots = latticeDots()
    .map((d) => `<i style="--u:${d.u};--v:${d.v};--s:${d.s};--sz:${d.sz};--wy:${d.wy};--rs:${d.rs};--r:${d.r};--q2:${d.q2};--th:${d.th};--tl:${d.tl};--ux:${d.ux};--uy:${d.uy};--tc:${tones[d.tier]}"></i>`)
    .join("");
  const latHtml = `<div id="lm" class="a" style="left:${px(L.lat.cx)};top:${px(L.lat.cy)};width:0;height:0"><div class="lat" id="lat">${dots}</div></div>`;
  s.layer("backdrop", "ground", `<div class="ground"></div><div class="grid"></div>`);
  s.layer("graphics", "stage", `${panelHtml}${latHtml}`);

  // ---- the headline slot: the opening line (there from frame 0) with its marker bar, the closing line (hidden until it comes
  // up) with its bar, the brand. A line is two halves; a container is at the left edge of the canvas, so a half's left is its x.
  const tg = (x, y, str, z) => `<div class="tg" style="left:${px(x)};top:${px(y)};font-size:${px(z)};line-height:${px(lineH(z))}">${esc(str)}</div>`;
  const mk = (id, x, y, w, h, css = "") => `<div${id ? ` id="${id}"` : ""} class="mk" style="left:${px(x)};top:${px(y)};width:${px(w)};height:${px(h)};${css}"></div>`;
  const opW = wid(c.title, op.z) + wid(" ", op.z) + wid(c.titleRest, op.z);
  const opX = lo.cx == null ? lo.x : r3(lo.cx - opW / 2);
  const opening =
    `<div class="hl" id="op" style="top:${px(lo.y)}">${tg(opX, 0, c.title, op.z)}${tg(opX + wid(c.title, op.z) + wid(" ", op.z), 0, c.titleRest, op.z)}` +
    `${mk("", opX, lineH(op.z) + 2, wid(c.title, op.z), lo.bar)}</div>`;
  const wa = wid(c.closing, cl.z);
  const wb = wid(c.closingRest, cl.z);
  const clTotal = lc.row ? wa + wid(" ", cl.z) + wb : Math.max(wa, wb);
  const ax = lc.row ? r3(lc.cx - clTotal / 2) : r3(lc.cx - wa / 2);
  const bx = lc.row ? r3(ax + wa + wid(" ", cl.z)) : r3(lc.cx - wb / 2);
  const by = lc.row ? 0 : lineH(cl.z) + lc.bar + 14;
  const closing =
    `<div class="hl" id="cl" style="top:${px(lc.y)}">${tg(ax, 0, c.closing, cl.z)}${tg(bx, by, c.closingRest, cl.z)}` +
    `${mk("cl-mk", ax, lineH(cl.z) + 2, wa, lc.bar)}</div>`;
  const brandHtml = c.brand ? `<div class="tg" id="tg-brand" style="left:${px(brandX)};top:${px(L.brand.y)};font-size:${px(brandSize)};line-height:${px(brandH)}">${esc(c.brand)}</div>` : "";
  s.layer("title", "headline", opening + closing + brandHtml);

  // ---- sections: one reviewer still each, in the settled gap after its beat
  let from = 0;
  SECTIONS.forEach(([id, label], i) => {
    const last = i === SECTIONS.length - 1;
    const d = i === 0 ? r3(T.first) : last ? r3(D - from) : lengthForHold(from, m.holds[i], D - from - 0.2);
    if (d == null || !(d > 0.1)) throw new Error(`timing: no room for the ${id} section's still at ${m.holds[i]} s`);
    s.section(id, from, d, { label });
    from = r3(from + d);
  });

  // ---- the six beats: the pill glides to the row, the thumb slides (the number counts), the lattice follows the thumb
  const lattice = ["--pa", "--pb", "--pc", "--pd", "--pe", "--pf"];
  s.set("pn-pill", "opacity", 0);
  s.set("pn-pill", "y", 0);
  c.values.forEach((k, i) => {
    const a = m.act[i];
    const th0 = r3(a + BEAT.thumbAt);
    const th1 = r3(th0 + BEAT.thumb);
    if (i === 0) s.tween("pn-pill", "opacity", a, r3(a + BEAT.pill), 0, 1, "inOut");
    else s.tween("pn-pill", "y", a, r3(a + BEAT.pill), (i - 1) * pn.rows.pitch, i * pn.rows.pitch, "inOut");
    // the name and the number darken as the row is chosen and stay dark: a row that has been moved reads as done
    for (const id of [`kl-${i}`, `kv-${i}`]) {
      s.set(id, "color", p.screenMuted);
      s.tween(id, "color", a, r3(a + BEAT.pill), p.screenMuted, p.screenInk, "inOut");
    }
    // the slider: the thumb and the filled part of the track move together, both turn from grey to the accent
    s.set(`kt-${i}`, "x", (k.rest / 100) * trackW);
    s.tween(`kt-${i}`, "x", th0, th1, (k.rest / 100) * trackW, (k.to / 100) * trackW, RUN);
    s.set(`kf-${i}`, "sx", Math.max(k.rest / 100, 0.0001));
    s.tween(`kf-${i}`, "sx", th0, th1, Math.max(k.rest / 100, 0.0001), k.to / 100, RUN);
    for (const id of [`kt-${i}`, `kf-${i}`]) {
      s.set(id, "bg", p.switchOff);
      s.tween(id, "bg", th0, r3(th0 + 0.3), p.switchOff, p.accent, "inOut");
    }
    s.tween(`kv-${i}`, `--kv${i}`, th0, th1, k.rest, k.to, RUN);
    // the lattice follows the thumb: the same run on the same curve, a moment behind it, so the picture shows as much of the
    // setting as the slider has been moved (no setting waits for the thumb to arrive and then jumps)
    s.tween("lat", lattice[i], r3(th0 + BEAT.lag), r3(th1 + BEAT.lag), 0, 1, RUN);
  });

  // ---- the finale: panel and title leave, the lattice glides to the middle and grows, one wave runs through it, the closing line
  // comes up and its marker bar draws on
  const ex = pn.exit;
  s.tween("pn", "opacity", m.out[0], m.out[1], 1, 0, "in");
  if (ex.x) s.tween("pn", "x", m.out[0], m.out[1], 0, ex.x, "in");
  if (ex.y) s.tween("pn", "y", m.out[0], m.out[1], 0, ex.y, "in");
  s.tween("op", "opacity", m.out[0], m.out[1], 1, 0, "in");
  s.tween("op", "y", m.out[0], m.out[1], 0, -28, "in");
  s.tween("lm", "x", m.move[0], m.move[1], 0, r3(L.lat.endX - L.lat.cx), "inOut");
  s.tween("lm", "y", m.move[0], m.move[1], 0, r3(L.lat.endY - L.lat.cy), "inOut");
  s.tween("lm", "scale", m.move[0], m.move[1], 1, L.lat.endScale, "inOut");
  s.tween("lat", "--pw", m.wave[0], m.wave[1], 0, 1, "linear");
  s.set("cl", "opacity", 0);
  s.set("cl", "y", 34);
  s.tween("cl", "opacity", m.line[0], m.line[1], 0, 1, "out");
  s.tween("cl", "y", m.line[0], m.line[1], 34, 0, "out");
  s.set("cl-mk", "sx", 0.0001);
  s.tween("cl-mk", "sx", m.bar[0], m.bar[1], 0.0001, 1, "out");
}
