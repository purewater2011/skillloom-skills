// Synchronized action checklist: one held shot. A short checklist and a phone showing the app the checklist is about
// (a post editor drawn here, with a real photograph as the cover). For each step the phone does the thing first (picks
// the cover, trims the clip, switches the schedule on) and a beat later the matching checklist row ticks, so the list and
// the screen move together. Then one closing beat on the phone: the Draft tag becomes Scheduled and the Post button
// turns into the scheduled state. Frame 0 is the whole picture; nothing enters or leaves, and after the closing beat it
// holds still for at least 1.2 s.
//
// Layers (back to front), design units of the canvas:
//   backdrop 100  ground  palette colour with a fine grid (1.5-unit lines in 16:9: one pixel in the 1280×720 preview; 2 in 9:16)
//   title    200  list    the heading and the three rows (box, tick, text)
//   graphics 400  phone   the device and its screen: status bar, cover photo, caption, clip trimmer, schedule switch, button
//
// Aspects: 16:9 puts the list on the left and the phone on the right; 9:16 puts the heading and the list on top and a
// phone 4/3 the size below, centred, all inside the platform's safe area (nothing that must be read within 200 px of the
// top or 340 px of the bottom of the 1080×1920 canvas). Palettes: paper (light), clay and night (dark phone screen, so the
// accent reads).
//
// clip.json: copy.title, copy.steps[3], copy.screen.{time, app, badge, badgeDone, chip, chipDone, captionLabel, caption,
// clipLabel, clipBefore, clipAfter, scheduleLabel, scheduleValue, button, buttonDone}; assets.cover (any photo: it is
// cropped to fill its boxes); timing.{first, gap, lead, trim, toggle, coverFocus}. Text is sized from the bundled fonts
// (ctx.text), and a line that cannot fit even at its smallest size is reported with s.warn (run.mjs --production
// refuses it). A heading or steps rewritten while every phone text is still the default is reported with s.advise (in
// `warnings`, but --production lets it through): the list and the phone would tell different stories.

export const meta = {
  id: "sl-synchronized-action-checklist-motion-clip",
  title: "Synchronized action checklist",
  duration: 7.5,
  aspects: ["16:9", "9:16"],
  previewExample: "default",
  defaultPalette: "paper",
  palettes: {
    // ground/line: the backdrop and its grid; ink: text and box outline on it; accent/onAccent: ticks, the selection,
    // the trimmer and the switch, and what is drawn on top of them; device/rim/shadow: the phone body, its 1.5-unit
    // edge and its drop shadow; screen…: the app (ink, muted ink, hairline, field, switch off, the dimmed ends of
    // the trimmer, which are the screen colour at 74 %).
    paper: {
      ground: "#F2EFE7", line: "#E3DFD5", ink: "#1E1D1A", box: "#1E1D1A", accent: "#FF5B3A", onAccent: "#1E1D1A",
      device: "#121316", rim: "#3B3E45", shadow: "rgba(30, 29, 26, 0.30)",
      screen: "#FFFFFF", screenInk: "#1E1D1A", screenMuted: "#6B6E74", screenLine: "#E8E9EC", field: "#F3F4F6", switchOff: "#D5D7DC", dim: "rgba(255, 255, 255, 0.74)",
    },
    clay: {
      ground: "#A9533B", line: "#B6614A", ink: "#FBEFE3", box: "#FBEFE3", accent: "#FFD166", onAccent: "#2B1710",
      device: "#1B100C", rim: "#F2CDBB", shadow: "rgba(45, 15, 6, 0.50)",
      screen: "#251610", screenInk: "#FBEFE3", screenMuted: "#C8A899", screenLine: "#3B2820", field: "#32211A", switchOff: "#5C4338", dim: "rgba(37, 22, 16, 0.74)",
    },
    night: {
      ground: "#0D0F13", line: "#1B1E24", ink: "#EEF1F5", box: "#EEF1F5", accent: "#C6F432", onAccent: "#0D0F13",
      device: "#0A0B0E", rim: "#6D7787", shadow: "rgba(0, 0, 0, 0)",
      screen: "#151921", screenInk: "#EEF1F5", screenMuted: "#9BA4B3", screenLine: "#262C37", field: "#1F2530", switchOff: "#3C4452", dim: "rgba(21, 25, 33, 0.74)",
    },
  },
  assets: { cover: "assets/images/cover.jpg" },
  // poster: the moment of the marketplace card's picture (seconds): the middle of the final stillness, 5.72 to 7.5 s
  preview: { subsetFonts: true, poster: 6.6 },
};

export const FONTS = {
  head: { family: "Smiley Sans", file: "assets/fonts/SmileySans-Oblique.ttf", weight: 400 },
  text: { family: "Barlow", file: "assets/fonts/Barlow-SemiBold.ttf", weight: 600 },
  ui: { family: "Barlow", file: "assets/fonts/Barlow-Medium.ttf", weight: 500 },
  uiLight: { family: "Barlow", file: "assets/fonts/Barlow-Regular.ttf", weight: 400 },
};

export const DEFAULT_COPY = {
  title: "Before you post",
  steps: ["Pick a cover frame", "Trim to the best part", "Schedule for Saturday"],
  screen: {
    time: "7:12",
    app: "New post",
    badge: "Draft",
    badgeDone: "Scheduled",
    chip: "Choose cover",
    chipDone: "Cover set",
    captionLabel: "Caption",
    caption: "Sunrise loop before the town wakes",
    clipLabel: "Clip",
    clipBefore: "0:42",
    clipAfter: "0:28",
    scheduleLabel: "Schedule",
    scheduleValue: "Sat 7:30 AM",
    button: "Post",
    buttonDone: "Scheduled · Sat 7:30 AM",
  },
};

// Default beat: the first action at 1.15 s, one step every 1.7 s, the tick 0.25 s after its action. The phone's actions
// take about 0.3 s, eased (the cover pick PICK, the switch `toggle`; the trim, with more to move, 0.4 s). After the third
// tick (4.80 s, done at 5.05 s) the closing beat: CLOSE.after later the Draft tag becomes Scheduled; CLOSE.button after
// that the Post button swells, turns into the scheduled state at its peak and settles (CLOSE.swell, then CLOSE.settle).
// Everything is still from 5.72 s to the end, 1.78 s. The marketplace poster is taken in the middle of that stillness
// (meta.preview.poster, 6.6 s): the finished picture. The platform's own choice, the 60 % frame (4.5 s), shows two ticks and
// the third to come.
export const TIMING = { first: 1.15, gap: 1.7, lead: 0.25, trim: 0.4, toggle: 0.3 };
const TIMING_RANGE = { first: [0.5, 3], gap: [1.2, 2.4], lead: [0.1, 0.6], trim: [0.2, 0.8], toggle: [0.1, 0.5] };
const PICK = 0.3; // the cover ring closing in and the chip popping
const SMOOTH = "cubic-bezier(0.37, 0, 0.63, 1)"; // sine in-out: spreads a 0.3 s move over all its frames
const CLOSE = { after: 0.5, tag: 0.3, button: 0.12, swell: 0.12, settle: 0.18, hold: 1.2 };

// Type in the phone, design units at the 16:9 scale (the 9:16 phone is 4/3 larger). body: what the app says; label:
// the small print. The floors are the smallest a fitted line may shrink to: 21 units is 14 px in the 720p preview.
export const PHONE_TEXT = {
  body: { app: [30, 24], field: [24, 21], duration: [24, 21], schedule: [27, 21], button: [27, 21] },
  label: { status: [21, 21], badge: [21, 18], chip: [21, 18], label: [21, 18], value: [21, 18] },
};

// The phone at scale 1 (screen-local units; the screen is the device less its bezel). Its width and its type are the same in
// both aspects; its height follows where the home bar sits (ROWS).
const DEVICE = { w: 486, radius: 72, bezel: 13.5 };
const SCREEN = { w: DEVICE.w - 2 * DEVICE.bezel }; // 459 wide; the screen ends 24 below the home bar (891 high in 16:9)
const M = 24; // side margin of the app content
const CW = SCREEN.w - 2 * M; // 411
const CELL = { n: 6, gap: 3 }; // six frames of the clip: (411 − 5 × 3) / 6 = 66 wide, as tall as the strip
// Where the rows of the app sit from the top of the screen: the title bar, the cover box, the caption field, the clip trimmer,
// the schedule row and the button. wide is the 16:9 phone. tall is the 9:16 phone: the same type, but the platforms' own
// interface covers the top 200 px and the bottom 340 px of a 1080×1920 clip, so the phone's content must fit between them.
// The room comes from the cover box (141 instead of 288 high) and from tighter gaps: the title bar 12 higher, 18 between groups
// instead of 24, 30 above the button instead of 39. Every value is a multiple of 1.5, so it is a whole pixel at 4/3.
const ROWS = {
  wide: { bar: 72, cover: 126, coverH: 288, capLabel: 438, field: 468, fieldH: 54, clipHead: 546, strip: 588, stripH: 66, rule: 666, row: 684, rowH: 60, button: 783, buttonH: 60, home: 867 },
  tall: { bar: 60, cover: 114, coverH: 141, capLabel: 273, field: 303, fieldH: 54, clipHead: 375, strip: 417, stripH: 66, rule: 495, row: 513, rowH: 60, button: 603, buttonH: 60, home: 687 },
};

// 16:9 is 1920×1080; every phone dimension below is a multiple of 1.5 units (a whole pixel in the 1280×720 preview),
// and the 9:16 phone is 4/3 of it, which turns every multiple of 1.5 into a whole pixel at 1080×1920.
// The outer 96 units on each side of 16:9 stay free (card thumbnails crop 5 % per side).
// 9:16 (safe area 200 px at the top, 340 px at the bottom): the heading's top edge is at 204 and the heading and the list
// are pinned there; the phone sits so that its button ends at 1570 (the device and its home bar run on to 1652, which holds
// nothing to read). The band is what a heading folded onto two lines may use: [204, 636].
const LAYOUT = {
  "16:9": {
    grid: 72,
    hair: 1.5,
    list: { x: 216, size: 132, room: 840, floor: 84, gap: 84, pitch: 114, box: 66, radius: 16.5, border: 4.5, textGap: 33, textSize: 58, textFloor: 42, textRoom: 720 },
    phone: { k: 1, x: 1198.5, y: 81 },
    rows: ROWS.wide,
    band: [60, 1020],
    centre: 540,
  },
  "9:16": {
    grid: 72,
    hair: 2,
    list: { x: 216, size: 128, room: 792, floor: 72, gap: 48, pitch: 84, box: 60, radius: 15, border: 4, textGap: 27, textSize: 54, textFloor: 40, textRoom: 705 },
    phone: { k: 4 / 3, x: 216, y: 668 },
    rows: ROWS.tall,
    band: [204, 636],
    top: true,
  },
};
const deviceHeight = (L) => L.rows.home + 24 + 2 * DEVICE.bezel; // screen-local units, at scale 1

// Where the phone is on each canvas, with 6 px round it for its shadow, in whole even pixels: run.mjs cuts it out of the held
// frames at the film's own size (qa/detail.jpg), because the phone's small type cannot be read on the overview sheet.
meta.detail = Object.fromEntries(
  Object.entries(LAYOUT).map(([aspect, L]) => {
    const x0 = Math.floor(L.phone.x - 6);
    const y0 = Math.floor(L.phone.y - 6);
    const x1 = Math.ceil(L.phone.x + DEVICE.w * L.phone.k + 6);
    const y1 = Math.ceil(L.phone.y + deviceHeight(L) * L.phone.k + 6);
    return [aspect, [x0, y0, x1 - x0 + ((x1 - x0) % 2), y1 - y0 + ((y1 - y0) % 2)]];
  }),
);

// where each frame of the strip looks at the cover photo, so the six read as six different shots of one clip whatever the
// photo's shape: the zoom (2.2 to 2.6 times what fits the frame) and where the zoomed window sits, x and y in % (0 puts
// its left or top edge on the photo's, 100 its right or bottom edge). For the bundled photo: the tree, the sun, a wheel
// and chainring, the saddle and top tube, the handlebars, the other wheel and the wall.
const FRAMES = [
  { x: 0, y: 0, zoom: 2.2 }, { x: 26, y: 2, zoom: 2.3 }, { x: 37, y: 58, zoom: 2.6 },
  { x: 58, y: 12, zoom: 2.5 }, { x: 87, y: 3, zoom: 2.5 }, { x: 93, y: 83, zoom: 2.2 },
];

const px = (v) => `${Number(Number(v).toFixed(3))}px`;
// After any `font:` shorthand in the same rule: the shorthand resets font-kerning and font-variant-ligatures, and the
// preview's font subsets have no kerning, so text that kerns in the buyer's full font comes out narrower there.
const TEXT_CSS = "font-kerning: none; font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0; white-space: nowrap;";

const seconds = (t) => {
  const m = /^\s*(\d+):([0-5]\d)\s*$/.exec(String(t));
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
};

function checked(copy, tm) {
  const text = (v, what) => {
    if (typeof v === "number") return String(v);
    if (typeof v !== "string") throw new Error(`${what}: text expected`);
    return v;
  };
  const steps = Array.isArray(copy.steps) ? copy.steps : DEFAULT_COPY.steps;
  if (steps.length !== 3) throw new Error("copy.steps: give exactly three steps");
  const out = { title: text(copy.title, "copy.title"), steps: steps.map((t, i) => text(t, `copy.steps[${i}]`)), screen: {} };
  for (const k of Object.keys(DEFAULT_COPY.screen)) out.screen[k] = text(copy.screen[k], `copy.screen.${k}`);
  const T = { ...TIMING };
  for (const [k, [lo, hi]] of Object.entries(TIMING_RANGE)) {
    if (tm?.[k] === undefined) continue;
    const v = Number(tm[k]);
    if (!(v >= lo && v <= hi)) throw new Error(`timing.${k} ${JSON.stringify(tm[k])}: use ${lo} to ${hi} seconds`);
    T[k] = v;
  }
  let focus = "50% 50%";
  if (tm?.coverFocus !== undefined) {
    const m = /^\s*(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%\s*$/.exec(String(tm.coverFocus));
    if (!m || Number(m[1]) > 100 || Number(m[2]) > 100) throw new Error(`timing.coverFocus ${JSON.stringify(tm.coverFocus)}: two percentages from 0% to 100%, for example "50% 40%"`);
    focus = `${m[1]}% ${m[2]}%`;
  }
  return { copy: out, T, focus };
}

/** Largest whole-pixel size ≤ want that fits; warns (run.mjs --production refuses) when even the floor overflows. */
function sized(s, text, font, line, want, room, floor, what) {
  const f = text.fit(font.file, [line], { size: want, maxWidth: room, minSize: floor });
  if (!f.fits) s.warn(`${what} "${line}" is too long: shorten it (it needs ${f.widths[0]} units at ${f.size}, the room is ${Math.round(room)})`);
  return f.size;
}

const leading = (lines) => (lines > 1 ? 1.06 : 1); // line height of the heading, in em

/** Title lines and size: one line when it fits at a good size, else two lines split where they come out most even. */
function titleFit(s, text, title, L, maxH) {
  const file = FONTS.head.file;
  const attempt = (lines) => {
    const size = Math.min(L.size, Math.floor(maxH / (lines.length * leading(lines.length))));
    return { lines, ...text.fit(file, lines, { size, maxWidth: L.room, minSize: L.floor }) };
  };
  const written = title.split(/\s*\n\s*/).map((l) => l.trim()).filter(Boolean); // a line break in copy.title is kept
  let pick = attempt(written.length > 1 ? written : [written[0] ?? ""]);
  const words = (written[0] ?? "").split(/\s+/);
  if (written.length <= 1 && words.length > 1 && (!pick.fits || pick.size < 0.8 * L.size)) {
    let split = null;
    for (let i = 1; i < words.length; i++) {
      const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      const w = Math.max(...lines.map((l) => text.measure(file, l, { size: 100 })));
      if (!split || w < split.w - 1e-6) split = { lines, w };
    }
    const two = attempt(split.lines);
    if (two.size > pick.size || (two.fits && !pick.fits)) pick = two;
  }
  if (!pick.fits) s.warn(`the title "${title.replace(/\s+/g, " ")}" is too long: shorten it (it needs ${Math.max(...pick.widths)} units at ${pick.size}, the room is ${L.room})`);
  return pick;
}

// What the phone says for each part of the list, the fields that carry the story (the table in SKILL.md "Keep the list and the
// phone in step"). The rest of the phone's texts (clock, app name, labels, tags, button) are furniture.
export const STORY = [
  ["step 1", ["chip", "chipDone"]],
  ["step 2", ["clipBefore", "clipAfter"]],
  ["step 3", ["scheduleValue", "buttonDone"]],
  ["the post", ["caption"]],
];
const same = (a, b) => String(a).trim().replace(/\s+/g, " ") === String(b).trim().replace(/\s+/g, " ");

/** The list and the phone are one picture. Rewriting the heading or a step and leaving every phone text at its default gives a
 *  clip whose list says one thing and whose screen says another; the clip is valid, so this is advice, not a warning. */
function storyAdvice(s, copy) {
  const listChanged = !same(copy.title, DEFAULT_COPY.title) || copy.steps.some((t, i) => !same(t, DEFAULT_COPY.steps[i]));
  const screenUntouched = Object.keys(DEFAULT_COPY.screen).every((k) => same(copy.screen[k], DEFAULT_COPY.screen[k]));
  if (!listChanged || !screenUntouched) return;
  const fields = STORY.map(([what, keys]) => `${keys.map((k) => `copy.screen.${k}`).join(" and ")} (${what})`).join(", ");
  s.advise(`the heading or the steps were rewritten but every text on the phone is still the default, so the screen and the list will tell different stories: set ${fields} to match your steps (SKILL.md, "Keep the list and the phone in step")`);
}

export function build(s, { aspect, canvas, palette: p, copy: given, timing: tm, esc, text }) {
  const L = LAYOUT[aspect];
  if (!L) throw new Error(`this effect lays out ${Object.keys(LAYOUT).join(" and ")}, not ${aspect}`);
  const Y = L.rows;
  const { copy, T, focus } = checked({ ...DEFAULT_COPY, ...given, screen: { ...DEFAULT_COPY.screen, ...(given?.screen ?? {}) } }, tm);
  const sc = copy.screen;
  storyAdvice(s, copy);
  for (const f of Object.values(FONTS)) s.font(f);

  // ---- the list: heading and three rows, centred in the room beside (16:9) or above (9:16) the phone
  const li = L.list;
  const [bandTop, bandBottom] = L.band;
  const rowsH = 2 * li.pitch + li.box;
  const title = titleFit(s, text, copy.title, li, bandBottom - bandTop - li.gap - rowsH);
  const stepSize = Math.min(...copy.steps.map((t, i) => sized(s, text, FONTS.text, t, li.textSize, li.textRoom, li.textFloor, `step ${i + 1}`)));
  const lineH = Number((title.size * leading(title.lines.length)).toFixed(2));
  const titleH = lineH * title.lines.length;
  const blockH = titleH + li.gap + rowsH;
  // 16:9 centres the block on the phone; 9:16 pins it to the top of its band (the safe area), the room below is the phone's
  const blockTop = L.top ? bandTop : Math.min(bandBottom - blockH, Math.max(bandTop, Math.round((L.centre - blockH / 2) / 1.5) * 1.5));
  if (blockH > bandBottom - bandTop + 1e-6) s.warn(`the title and the steps are too tall for ${aspect}: shorten the title`);
  const rowsTop = blockTop + titleH + li.gap;

  // ---- the phone: every size is the 16:9 size times k
  const k = L.phone.k;
  const u = (v) => px(v * k);
  const uv = (v) => Number((v * k).toFixed(3));
  const dev = { x: L.phone.x, y: L.phone.y, w: DEVICE.w * k, h: deviceHeight(L) * k };
  // each text class gets the largest size at which all its lines fit the room, never below its floor (see PHONE_TEXT)
  const type = {};
  const fitText = (cls, font, items, [want, floor], room) => (type[cls] = Math.min(...items.map(([line, what]) => sized(s, text, font, line, want, room, floor, what))) * k);
  const badgeW = Math.max(...[sc.badge, sc.badgeDone].map((t) => text.measure(FONTS.ui.file, t, { size: PHONE_TEXT.label.badge[0] }))) + 30;
  const inRow = CW - 54 - 78 - 24; // beside the schedule icon and the switch
  fitText("badge", FONTS.ui, [[sc.badge, "screen.badge"], [sc.badgeDone, "screen.badgeDone"]], PHONE_TEXT.label.badge, 120);
  fitText("app", FONTS.text, [[sc.app, "screen.app"]], PHONE_TEXT.body.app, CW - 24 - badgeW - 12);
  fitText("chip", FONTS.text, [[sc.chip, "screen.chip"]], PHONE_TEXT.label.chip, CW - 24 - 30);
  fitText("chipDone", FONTS.text, [[sc.chipDone, "screen.chipDone"]], PHONE_TEXT.label.chip, CW - 24 - 54);
  fitText("label", FONTS.ui, [[sc.captionLabel, "screen.captionLabel"], [sc.clipLabel, "screen.clipLabel"]], PHONE_TEXT.label.label, 200);
  fitText("field", FONTS.uiLight, [[sc.caption, "screen.caption"]], PHONE_TEXT.body.field, CW - 36);
  fitText("duration", FONTS.text, [[sc.clipBefore, "screen.clipBefore"], [sc.clipAfter, "screen.clipAfter"]], PHONE_TEXT.body.duration, 120);
  fitText("schedule", FONTS.text, [[sc.scheduleLabel, "screen.scheduleLabel"]], PHONE_TEXT.body.schedule, inRow);
  fitText("value", FONTS.uiLight, [[sc.scheduleValue, "screen.scheduleValue"]], PHONE_TEXT.label.value, inRow);
  fitText("button", FONTS.text, [[sc.button, "screen.button"], [sc.buttonDone, "screen.buttonDone"]], PHONE_TEXT.body.button, CW - 36);
  const timeSize = PHONE_TEXT.label.status[0] * k;

  // the trimmer cuts the same share off each end as the length changes: 0:42 → 0:28 is a sixth of the strip each side
  const kept = seconds(sc.clipAfter) / seconds(sc.clipBefore);
  const share = kept > 0 && kept < 1 ? Math.min(0.4, Math.max(0.05, (1 - kept) / 2)) : 1 / 6;
  const cut = Math.round((CW * share) / 1.5) * 1.5;
  const cell = (CW - CELL.gap * (CELL.n - 1)) / CELL.n;

  const G = L.grid;
  s.css(`
.ground { position: absolute; inset: 0; background-color: ${p.ground};
  background-image: linear-gradient(${p.line} ${px(L.hair)}, transparent ${px(L.hair)}), linear-gradient(90deg, ${p.line} ${px(L.hair)}, transparent ${px(L.hair)});
  background-size: ${G}px ${G}px; }
.title { position: absolute; left: ${px(li.x)}; top: ${px(blockTop)}; }
.title div { font: 400 ${title.size}px/${px(lineH)} "Smiley Sans", sans-serif; color: ${p.ink}; ${TEXT_CSS} }
.row { position: absolute; left: ${px(li.x)}; height: ${px(li.box)}; width: ${px(li.textRoom + li.box + li.textGap)}; }
.box { position: absolute; left: 0; top: 0; width: ${px(li.box)}; height: ${px(li.box)}; box-sizing: border-box;
  border: ${px(li.border)} solid ${p.box}; border-radius: ${px(li.radius)}; }
.fill { position: absolute; inset: -${px(li.border)}; border-radius: ${px(li.radius)}; background: ${p.accent}; }
.mark { position: absolute; inset: ${px(li.box / 11)}; }
.mark svg { display: block; width: 100%; height: 100%; }
.step { position: absolute; left: ${px(li.box + li.textGap)}; top: 50%; margin-top: -${px(stepSize * 0.6)};
  font: 600 ${stepSize}px/1.2 "Barlow", sans-serif; color: ${p.ink}; ${TEXT_CSS} }

.device { position: absolute; left: ${px(dev.x)}; top: ${px(dev.y)}; width: ${px(dev.w)}; height: ${px(dev.h)}; border-radius: ${u(DEVICE.radius)};
  background: ${p.device}; box-shadow: inset 0 0 0 ${u(1.5)} ${p.rim}, 0 ${u(36)} ${u(72)} ${u(-18)} ${p.shadow}; }
.screen { position: absolute; left: ${u(DEVICE.bezel)}; top: ${u(DEVICE.bezel)}; width: ${u(SCREEN.w)}; height: ${u(Y.home + 24)}; border-radius: ${u(DEVICE.radius - DEVICE.bezel)};
  background: ${p.screen}; overflow: hidden; color: ${p.screenInk}; --cover: url(asset:cover); }
.s { position: absolute; ${TEXT_CSS} font-family: "Barlow", sans-serif; }
.ph-time { left: ${u(36)}; top: ${u(21)}; line-height: ${u(24)}; font-weight: 600; font-size: ${px(timeSize)}; }
.sig, .wifi { position: absolute; top: ${u(22.5)}; width: ${u(27)}; height: ${u(21)}; }
.sig { left: ${u(310.5)}; }
.wifi { left: ${u(346.5)}; }
.sig svg, .wifi svg { display: block; width: 100%; height: 100%; }
.battery { position: absolute; left: ${u(382.5)}; top: ${u(24)}; width: ${u(40.5)}; height: ${u(18)}; }
.battery span { position: absolute; background: ${p.screenInk}; }
.battery .shell { left: 0; top: 0; width: ${u(36)}; height: ${u(18)}; box-sizing: border-box; border: ${u(1.5)} solid ${p.screenInk}; border-radius: ${u(6)}; background: none; opacity: 0.55; }
.battery .level { left: ${u(3)}; top: ${u(3)}; width: ${u(24)}; height: ${u(12)}; border-radius: ${u(3)}; }
.battery .nub { left: ${u(37.5)}; top: ${u(6)}; width: ${u(3)}; height: ${u(6)}; border-radius: ${u(1.5)}; opacity: 0.55; }
.back { position: absolute; left: ${u(M)}; top: ${u(Y.bar + 7.5)}; width: ${u(12)}; height: ${u(21)}; }
.ph-app { left: ${u(M + 24)}; top: ${u(Y.bar)}; line-height: ${u(36)}; font-weight: 600; font-size: ${px(type.app)}; }
.ph-badge { right: ${u(M)}; top: ${u(Y.bar)}; height: ${u(36)}; line-height: ${u(36)}; padding: 0 ${u(15)}; border-radius: 99px; box-sizing: border-box;
  font-weight: 500; font-size: ${px(type.badge)}; background: ${p.field}; color: ${p.screenMuted}; }
.ph-badge.done { background: ${p.accent}; color: ${p.onAccent}; }
.cover { position: absolute; left: ${u(M)}; top: ${u(Y.cover)}; width: ${u(CW)}; height: ${u(Y.coverH)}; border-radius: ${u(18)};
  background: ${p.field} var(--cover) ${focus} / cover no-repeat; box-shadow: inset 0 0 0 ${u(1.5)} rgba(0, 0, 0, 0.1); }
.ring { position: absolute; left: ${u(M - 6)}; top: ${u(Y.cover - 6)}; width: ${u(CW + 12)}; height: ${u(Y.coverH + 12)}; box-sizing: border-box;
  border: ${u(6)} solid ${p.accent}; border-radius: ${u(24)}; }
.chip { left: ${u(M + 12)}; top: ${u(Y.cover + Y.coverH - 48)}; height: ${u(36)}; line-height: ${u(36)}; padding: 0 ${u(15)}; border-radius: 99px; box-sizing: border-box;
  font-weight: 600; background: rgba(255, 255, 255, 0.94); color: #1E1D1A; }
.ph-chip { font-size: ${px(type.chip)}; }
.chip.done { background: ${p.accent}; color: ${p.onAccent}; padding-left: ${u(39)}; font-size: ${px(type.chipDone)}; }
.chip .ck { position: absolute; left: ${u(12)}; top: ${u(9)}; width: ${u(18)}; height: ${u(18)}; }
.chip .ck svg { display: block; width: 100%; height: 100%; }
.ph-label { left: ${u(M)}; line-height: ${u(24)}; font-weight: 500; font-size: ${px(type.label)}; color: ${p.screenMuted}; }
.field { position: absolute; left: ${u(M)}; top: ${u(Y.field)}; width: ${u(CW)}; height: ${u(Y.fieldH)}; box-sizing: border-box; border: ${u(1.5)} solid ${p.screenLine};
  border-radius: ${u(18)}; background: ${p.field}; }
.ph-field { left: ${u(18 - 1.5)}; top: 0; line-height: ${u(Y.fieldH - 3)}; font-weight: 400; font-size: ${px(type.field)}; }
.ph-dur { right: ${u(M)}; top: ${u(Y.clipHead)}; line-height: ${u(30)}; font-weight: 600; font-size: ${px(type.duration)}; }
.strip { position: absolute; left: ${u(M)}; top: ${u(Y.strip)}; width: ${u(CW)}; height: ${u(Y.stripH)}; border-radius: ${u(12)}; overflow: hidden; background: ${p.field}; }
.strip i { position: absolute; top: 0; width: ${u(cell)}; height: ${u(Y.stripH)}; overflow: hidden; background: ${p.field}; }
.strip b { position: absolute; inset: 0; background: var(--cover) 50% 50% / cover no-repeat; }
.dim { position: absolute; top: ${u(Y.strip)}; height: ${u(Y.stripH)}; width: ${u(cut)}; background: ${p.dim}; }
.dim.l { left: ${u(M)}; transform-origin: 0 50%; border-radius: ${u(12)} 0 0 ${u(12)}; }
.dim.r { left: ${u(M + CW - cut)}; transform-origin: 100% 50%; border-radius: 0 ${u(12)} ${u(12)} 0; }
.edge { position: absolute; left: ${u(M)}; width: ${u(CW)}; height: ${u(4.5)}; background: ${p.accent}; }
.handle { position: absolute; top: ${u(Y.strip - 6)}; width: ${u(18)}; height: ${u(Y.stripH + 12)}; border-radius: ${u(6)}; background: ${p.accent}; }
.handle i { position: absolute; left: ${u(7.5)}; top: ${u((Y.stripH + 12 - 21) / 2)}; width: ${u(3)}; height: ${u(21)}; border-radius: ${u(1.5)}; background: ${p.onAccent}; opacity: 0.85; }
.rule { position: absolute; left: ${u(M)}; width: ${u(CW)}; height: ${u(1.5)}; background: ${p.screenLine}; }
.icon { position: absolute; left: ${u(M)}; top: ${u(Y.row + 9)}; width: ${u(42)}; height: ${u(42)}; border-radius: ${u(12)}; background: ${p.field}; }
.icon svg { position: absolute; left: ${u(9)}; top: ${u(9)}; width: ${u(24)}; height: ${u(24)}; }
.ph-sched { left: ${u(M + 54)}; top: ${u(Y.row + 3)}; line-height: ${u(30)}; font-weight: 600; font-size: ${px(type.schedule)}; }
.ph-value { left: ${u(M + 54)}; top: ${u(Y.row + 33)}; line-height: ${u(24)}; font-weight: 400; font-size: ${px(type.value)}; color: ${p.screenMuted}; }
.switch { position: absolute; left: ${u(M + CW - 78)}; top: ${u(Y.row + 7.5)}; width: ${u(78)}; height: ${u(45)}; border-radius: 99px; }
.knob { position: absolute; left: ${u(3)}; top: ${u(3)}; width: ${u(39)}; height: ${u(39)}; border-radius: 99px; background: #FFFFFF; box-shadow: 0 ${u(1.5)} ${u(4.5)} rgba(0, 0, 0, 0.25); }
.ph-button { left: ${u(M)}; width: ${u(CW)}; top: ${u(Y.button)}; height: ${u(Y.buttonH)}; border-radius: 99px;
  background: ${p.screenInk}; font-weight: 600; font-size: ${px(type.button)}; }
.ph-button span { position: absolute; left: 0; top: 0; width: 100%; height: 100%; line-height: ${u(Y.buttonH)}; text-align: center; }
.ph-button .a { color: ${p.screen}; }
.ph-button .b { color: ${p.onAccent}; }
.home { position: absolute; left: ${u((SCREEN.w - 132) / 2)}; top: ${u(Y.home)}; width: ${u(132)}; height: ${u(6)}; border-radius: ${u(3)}; background: ${p.screenInk}; opacity: 0.9; }
`);

  const tickSvg = (w) => `<svg viewBox="0 0 24 24"><path d="M4.2 12.7l5 5L19.8 6.7" fill="none" stroke="${p.onAccent}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const topOf = (i) => px(rowsTop + i * li.pitch);
  s.layer("backdrop", "ground", `<div class="ground"></div>`);
  s.layer(
    "title",
    "list",
    `<div class="title">${title.lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div>` +
      copy.steps
        .map(
          (t, i) =>
            `<div class="row" style="top:${topOf(i)}"><div class="box" id="box-${i}"><div class="fill" id="fill-${i}"></div><div class="mark" id="mark-${i}">${tickSvg(3.6)}</div></div><div class="step" id="step-${i}">${esc(t)}</div></div>`,
        )
        .join(""),
  );

  const frames = FRAMES.slice(0, CELL.n)
    .map((f, i) => `<i style="left:${u(i * (cell + CELL.gap))}"><b style="background-position:${f.x}% ${f.y}%;transform:scale(${f.zoom});transform-origin:${f.x}% ${f.y}%"></b></i>`)
    .join("");
  // the status bar's signal (four bars) and Wi-Fi (a dot and three arcs), drawn in the screen ink
  const signal = `<svg viewBox="0 0 27 21">${[7.5, 12, 16.5, 21].map((h, i) => `<rect x="${i * 7.5}" y="${21 - h}" width="4.5" height="${h}" rx="1.5" fill="${p.screenInk}"/>`).join("")}</svg>`;
  const wifi = `<svg viewBox="0 0 27 21"><g fill="none" stroke="${p.screenInk}" stroke-width="3" stroke-linecap="round"><path d="M9.61 14.61A5.5 5.5 0 0 1 17.39 14.61"/><path d="M5.72 10.72A11 11 0 0 1 21.28 10.72"/><path d="M1.83 6.83A16.5 16.5 0 0 1 25.17 6.83"/></g><circle cx="13.5" cy="18.5" r="2.25" fill="${p.screenInk}"/></svg>`;
  const clock = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="${p.screenMuted}" stroke-width="2"/><path d="M12 7.5V12l3 2" fill="none" stroke="${p.screenMuted}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const chevron = `<svg class="back" viewBox="0 0 12 21"><path d="M10 2L2.5 10.5L10 19" fill="none" stroke="${p.screenInk}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  s.layer(
    "graphics",
    "phone",
    `<div class="device"><div class="screen">` +
      `<div class="s ph-time">${esc(sc.time)}</div><div class="sig">${signal}</div><div class="wifi">${wifi}</div><div class="battery"><span class="shell"></span><span class="level"></span><span class="nub"></span></div>` +
      `${chevron}<div class="s ph-app">${esc(sc.app)}</div><div class="s ph-badge" id="badge">${esc(sc.badge)}</div><div class="s ph-badge done" id="badge-done">${esc(sc.badgeDone)}</div>` +
      `<div class="cover"></div><div class="ring" id="cover-ring"></div>` +
      `<div class="s chip ph-chip" id="chip-pick">${esc(sc.chip)}</div><div class="s chip done" id="chip-done"><span class="ck">${tickSvg(3.8)}</span>${esc(sc.chipDone)}</div>` +
      `<div class="s ph-label" style="top:${u(Y.capLabel)}">${esc(sc.captionLabel)}</div>` +
      `<div class="field"><div class="s ph-field">${esc(sc.caption)}</div></div>` +
      `<div class="s ph-label" style="top:${u(Y.clipHead + 3)}">${esc(sc.clipLabel)}</div>` +
      `<div class="s ph-dur" id="dur-a">${esc(sc.clipBefore)}</div><div class="s ph-dur" id="dur-b">${esc(sc.clipAfter)}</div>` +
      `<div class="strip">${frames}</div><div class="dim l" id="dim-l"></div><div class="dim r" id="dim-r"></div>` +
      `<div class="edge" id="edge-t" style="top:${u(Y.strip)}"></div><div class="edge" id="edge-b" style="top:${u(Y.strip + Y.stripH - 4.5)}"></div>` +
      `<div class="handle" id="handle-l" style="left:${u(M)}"><i></i></div><div class="handle" id="handle-r" style="left:${u(M + CW - 18)}"><i></i></div>` +
      `<div class="rule" style="top:${u(Y.rule)}"></div>` +
      `<div class="icon">${clock}</div><div class="s ph-sched">${esc(sc.scheduleLabel)}</div><div class="s ph-value">${esc(sc.scheduleValue)}</div>` +
      `<div class="switch" id="switch"><div class="knob" id="knob"></div></div>` +
      `<div class="s ph-button" id="btn"><span class="a" id="btn-a">${esc(sc.button)}</span><span class="b" id="btn-b">${esc(sc.buttonDone)}</span></div><div class="home"></div>` +
      `</div></div>`,
  );

  // ---- beat
  const act = [0, 1, 2].map((n) => Number((T.first + n * T.gap).toFixed(3)));
  const tick = act.map((a) => Number((a + T.lead).toFixed(3)));
  const D = s.duration;
  // the closing beat: the tag at closeAt, the button CLOSE.button later (swelling to its peak, then settling)
  const closeAt = Number((tick[2] + CLOSE.after).toFixed(3));
  const btnAt = Number((closeAt + CLOSE.button).toFixed(3));
  const peak = Number((btnAt + CLOSE.swell).toFixed(3));
  const closeEnd = Number((peak + CLOSE.settle).toFixed(3));
  if (!(closeEnd + CLOSE.hold <= D + 1e-9)) throw new Error(`timing: the last tick at ${tick[2]} s puts the end of the closing beat at ${closeEnd} s, which leaves less than ${CLOSE.hold} s of hold before ${D} s`);
  // The section after the switch ends where the reviewer's still sits clear of the last movement before it (the third tick
  // or the switch) and of the closing beat after it: halfway between the two. holdOffset (engine/core/timing.mjs) is 0.68
  // of the section up to 1.25 s and the section less 0.4 s beyond, so the length that puts the still at `want` is:
  const settled = Math.max(tick[2] + 0.25, act[2] + T.toggle);
  const want = (settled + closeAt) / 2 - act[2];
  const split = Number((act[2] + (want / 0.68 <= 1.25 ? want / 0.68 : want + 0.4)).toFixed(3));
  s.section("ready", 0, act[0], { label: "the list unchecked, the post not set up" });
  s.section("cover", act[0], Number((act[1] - act[0]).toFixed(3)), { label: "cover picked, step 1 ticked" });
  s.section("trim", act[1], Number((act[2] - act[1]).toFixed(3)), { label: "clip trimmed, step 2 ticked" });
  s.section("switch", act[2], Number((split - act[2]).toFixed(3)), { label: "schedule on, all three ticked, still a draft" });
  s.section("scheduled", split, Number((D - split).toFixed(3)), { label: "scheduled: the tag and the button say so" });

  // ticks: the box pops, the accent fills it, the mark draws left to right
  tick.forEach((t, i) => {
    s.set(`fill-${i}`, "opacity", 0);
    s.tween(`fill-${i}`, "opacity", t, t + 0.1, 0, 1, "linear");
    s.tween(`fill-${i}`, "scale", t, t + 0.2, 0.55, 1, "expoOut");
    s.set(`mark-${i}`, "clipRight", 100);
    s.tween(`mark-${i}`, "clipRight", t + 0.05, t + 0.25, 100, 0, "out");
    s.key(`box-${i}`, "scale", 0, 1);
    s.key(`box-${i}`, "scale", t, 1, "out");
    s.key(`box-${i}`, "scale", t + 0.1, 1.1, "inOut");
    s.key(`box-${i}`, "scale", t + 0.25, 1);
  });

  // 1. the cover is picked: a ring fades in and closes on the photo over PICK (0.3 s, eased both ends), and 0.1 s in the
  // chip swaps to "cover set" with a small pop. The swap is a cut (a cross-fade would show two labels on top of each
  // other for a few frames).
  const a0 = act[0];
  const swap = Number((a0 + 0.1).toFixed(3));
  s.set("cover-ring", "opacity", 0);
  s.tween("cover-ring", "opacity", a0, a0 + PICK, 0, 1, SMOOTH);
  s.tween("cover-ring", "scale", a0, a0 + PICK, 1.06, 1, SMOOTH);
  s.set("chip-done", "opacity", 0);
  s.cut("chip-pick", "opacity", swap, 0);
  s.cut("chip-done", "opacity", swap, 1);
  s.tween("chip-done", "scale", swap, swap + 0.25, 0.8, 1, "backOut");

  // 2. the clip is trimmed: both handles slide in, the cut-off ends dim, the length changes
  const a1 = act[1];
  const cutPct = (cut / CW) * 100;
  s.tween("handle-l", "x", a1, a1 + T.trim, 0, uv(cut), "inOut");
  s.tween("handle-r", "x", a1, a1 + T.trim, 0, -uv(cut), "inOut");
  s.set("dim-l", "sx", 0);
  s.set("dim-r", "sx", 0);
  s.tween("dim-l", "sx", a1, a1 + T.trim, 0, 1, "inOut");
  s.tween("dim-r", "sx", a1, a1 + T.trim, 0, 1, "inOut");
  for (const id of ["edge-t", "edge-b"]) {
    s.tween(id, "clipLeft", a1, a1 + T.trim, 0, cutPct, "inOut");
    s.tween(id, "clipRight", a1, a1 + T.trim, 0, cutPct, "inOut");
  }
  // the new length replaces the old one (a cut) as the handles come to rest
  const relabel = Number((a1 + T.trim - 0.05).toFixed(3));
  s.set("dur-b", "opacity", 0);
  s.cut("dur-a", "opacity", relabel, 0);
  s.cut("dur-b", "opacity", relabel, 1);

  // 3. the schedule switch goes on: the knob and the colour move together, eased both ends
  const a2 = act[2];
  s.tween("knob", "x", a2, a2 + T.toggle, 0, uv(33), SMOOTH);
  s.tween("switch", "bg", a2, a2 + T.toggle, p.switchOff, p.accent, SMOOTH);

  // 4. the closing beat. The Draft tag becomes Scheduled (a cut under a small pop); then the Post button swells, turns
  // into the scheduled state at its peak (a cut, hidden by the motion) and settles.
  s.set("badge-done", "opacity", 0);
  s.cut("badge", "opacity", closeAt, 0);
  s.cut("badge-done", "opacity", closeAt, 1);
  s.tween("badge-done", "scale", closeAt, closeAt + CLOSE.tag, 0.8, 1, "backOut");
  s.set("btn", "bg", p.screenInk);
  s.cut("btn", "bg", peak, p.accent);
  s.set("btn-b", "opacity", 0);
  s.cut("btn-a", "opacity", peak, 0);
  s.cut("btn-b", "opacity", peak, 1);
  s.key("btn", "scale", btnAt, 1, "out");
  s.key("btn", "scale", peak, 1.05, "inOut");
  s.key("btn", "scale", closeEnd, 1);
}
