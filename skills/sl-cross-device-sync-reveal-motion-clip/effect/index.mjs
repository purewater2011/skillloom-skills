// Cross-device sync reveal: one held shot that starts on a phone and pulls back. In the close-up the phone completes one
// task, step by step (a tap ripple first, then the box ticks, the label is struck through and the progress bar grows).
// Then the share button is pressed and the camera pulls back to show four more screens that hold the same task, still
// waiting: a laptop board, a release log, a message thread and a watch. A pulse ring leaves the phone and passes behind the
// screens, and one after the other the screens answer (an edge light, a narrow band of light across the face behind its
// words, then the screen itself changes to its finished state; the edge light fades once the wave has passed, so a finished
// screen is told by its own content alone). The line "One tick. Every screen." lands under them, a marker sweeps behind the
// second half and a tick stamp closes the shot. Beats hand over without a stop: the next one begins as the last move of the
// one before it ends (on a whole frame wherever a reviewer's still sits). Frame 0 is the whole picture; after the stamp it
// holds still for at least 1.2 s.
//
// Layers (back to front), design units of the canvas:
//   backdrop 100  ground   palette colour, the grid and the pulse rings (under every screen and under the line)
//   graphics 400  world    the camera (#cam: scale and position) with the five screens
//   title    200  tagline  the closing line and the stamp (fixed to the canvas: the camera does not move it)
//
// Aspects: 16:9 puts the phone on the left, the laptop and the watch in the middle, the log and the thread on the right,
// the line underneath; 9:16 puts the phone and the laptop in the top row, the log and the thread below them and the line
// last, all inside the platforms' safe area (nothing that must be read within 200 px of the top or 340 px of the bottom
// of the 1080×1920 canvas). The camera starts on the phone: 2.45 times the final size in 16:9 (the phone's three steps
// fill the frame), 2.7 in 9:16 (the whole phone fills it, its clock below 200 px). Palettes: paper (light), clay and night (dark phone screen, so
// the accent reads). The optional copy.brand is one line of text (the line's typeface, no logo) above the closing line: it comes
// up with the stamp and, when it is not set, nothing of it is in the picture at all (no markup, no style, no track).
//
// clip.json: copy.{tagline, taglineEm, task, steps[3], pending, done, phone.{time, counter, notes}, log.title,
// message.{sender, time, question, reply}, watch.label, brand (optional)}; timing.{first, gap, pull, pause, spread}. Text is sized from the
// bundled fonts (ctx.text) and a line that cannot fit even at its smallest size is reported with s.warn (run.mjs
// --production refuses it). A task or steps rewritten while the texts of the other screens are still the defaults (or
// the status words rewritten and the reply not) is reported with s.advise: the screens would tell different stories.

export const meta = {
  id: "sl-cross-device-sync-reveal-motion-clip",
  title: "Cross-device sync reveal",
  duration: 7.9,
  aspects: ["16:9", "9:16"],
  previewExample: "default",
  defaultPalette: "paper",
  palettes: {
    // ground/line: the backdrop and its grid; ink: text on it; accent/onAccent: ticks, the sweep, the rings and what is drawn
    // on top of them; device/rim/shadow: a screen's body, its 1.5-unit edge and its drop shadow; screen…: the apps (ink,
    // muted ink, hairline, field, switch/dot off); panel…: the dark release log and the watch face.
    paper: {
      ground: "#F2EFE7", line: "#E3DFD5", ink: "#1E1D1A", box: "#1E1D1A", accent: "#FF5B3A", onAccent: "#1E1D1A",
      device: "#121316", rim: "#3B3E45", shadow: "rgba(30, 29, 26, 0.30)",
      screen: "#FFFFFF", screenInk: "#1E1D1A", screenMuted: "#6B6E74", screenLine: "#E8E9EC", field: "#F3F4F6", switchOff: "#D5D7DC", dim: "rgba(255, 255, 255, 0.74)",
      panel: "#17191E", panelInk: "#F1F2F4", panelMuted: "#9AA0AB", panelLine: "#2C2F36",
    },
    clay: {
      ground: "#A9533B", line: "#B6614A", ink: "#FBEFE3", box: "#FBEFE3", accent: "#FFD166", onAccent: "#2B1710",
      device: "#1B100C", rim: "#F2CDBB", shadow: "rgba(45, 15, 6, 0.50)",
      screen: "#251610", screenInk: "#FBEFE3", screenMuted: "#C8A899", screenLine: "#3B2820", field: "#32211A", switchOff: "#5C4338", dim: "rgba(37, 22, 16, 0.74)",
      panel: "#2E1810", panelInk: "#FBEFE3", panelMuted: "#C8A899", panelLine: "#47291D",
    },
    night: {
      ground: "#0D0F13", line: "#1B1E24", ink: "#EEF1F5", box: "#EEF1F5", accent: "#C6F432", onAccent: "#0D0F13",
      device: "#0A0B0E", rim: "#6D7787", shadow: "rgba(0, 0, 0, 0)",
      screen: "#151921", screenInk: "#EEF1F5", screenMuted: "#9BA4B3", screenLine: "#262C37", field: "#1F2530", switchOff: "#3C4452", dim: "rgba(21, 25, 33, 0.74)",
      panel: "#12151B", panelInk: "#EEF1F5", panelMuted: "#9BA4B3", panelLine: "#272D38",
    },
  },
  assets: {},
  // poster: the moment of the marketplace card's picture (seconds): the middle of the final stillness, 6.15 to 7.9 s
  preview: { subsetFonts: true, poster: 7.0 },
};

export const FONTS = {
  head: { family: "Smiley Sans", file: "assets/fonts/SmileySans-Oblique.ttf", weight: 400 },
  text: { family: "Barlow", file: "assets/fonts/Barlow-SemiBold.ttf", weight: 600 },
  ui: { family: "Barlow", file: "assets/fonts/Barlow-Medium.ttf", weight: 500 },
  uiLight: { family: "Barlow", file: "assets/fonts/Barlow-Regular.ttf", weight: 400 },
};

export const DEFAULT_COPY = {
  tagline: "One tick.",
  taglineEm: "Every screen.",
  task: "Friday digest",
  steps: ["Write the notes", "Run the checks", "Send it out"],
  pending: "Waiting",
  done: "Synced",
  phone: { time: "6:48", counter: "{n} of 3 done", notes: "Notes" },
  log: { title: "Release log" },
  message: { sender: "Mara", time: "now", question: "Is the digest ready?", reply: "Out. Everything is synced." },
  watch: { label: "Digest" },
};

// Default beat (seconds). One beat hands over to the next with no stillness between them: the first step starts at 0.30 s and
// one follows every 0.70 s, each step's last move (the strike, the dimming of the label, the progress bar) running to the
// moment the next step's tap lands, so a step is a 0.70 s move and the next begins on the frame it ends. The share button wakes
// while the third step finishes and is pressed at 2.40 s, where that step ends; the camera starts 0.15 s later, while the press
// is still settling, and takes `pull` (1.05 s, landing at 3.60 s). The pulse leaves the phone on the frame the camera lands
// (`pause` 0), and 0.3 s after that the laptop answers, then the watch, the log and the thread, `spread` (0.30 s) apart. The
// line starts 0.1 s after the last answer began (4.90 s), its second half 0.3 s later (so each half comes up while the one
// before it is still settling), the marker 0.3 s after that and the stamp 0.3 s after the marker began, 0.1 s before it
// ends. Everything is still from 6.15 s to the end, 1.75 s. The four moments where one beat hands over to the next and a
// reviewer's still has to sit (1.00, 1.70, 2.40 and 3.60 s) are on whole frames: the earlier beat ends on that frame and the
// later one begins on it, so the still shows a settled picture and no time is lost to stillness. The marketplace poster is
// taken in the middle of the final stillness (meta.preview.poster, 7.0 s): every screen answered, the line and the stamp.
// The platform's own choice, the 60 % frame (4.74 s), shows the laptop and the watch answered, the log answering.
export const TIMING = { first: 0.3, gap: 0.7, pull: 1.05, pause: 0, spread: 0.3 };
export const TIMING_RANGE = { first: [0.3, 1], gap: [0.6, 1.1], pull: [0.8, 1.5], pause: [0, 0.5], spread: [0.25, 0.5] };
export const HOLD = 1.2; // seconds of stillness the shot must end with
const SHEEN_BAND = 0.16; // the band's width, a share of the face's width
const STRIKE_H = 1.5; // the line through a finished label: one pixel at 720p, drawn at 55 % of the label's dimmed ink, under its letters' tops
const STEP = { ripple: 0.3, tick: 0.12, tickLen: 0.3, strike: 0.3, press: 0.3 };
const FLIP = { delay: 0.18, sheen: 0.5, rim: 0.3, rimFade: 0.4, reply: 0.4 };
const r3 = (v) => Number(Number(v).toFixed(3));
// the 0.1 s grid (3 frames): the moments where one beat ends and the next begins are on it, so that a reviewer's still taken
// there lands on one frame (a still is cut at the frame at or after its time, rounded to 0.01 s, and may not catch anything moving)
const g = (v) => Math.round(v * 10 + 1e-9) / 10;

/** The moments of the shot (seconds) for a timing: what happens when, and where the reviewer's stills have to be. */
export function schedule(T = TIMING, D = meta.duration) {
  const act = [0, 1, 2].map((n) => g(T.first + n * T.gap));
  const press = g(act[2] + T.gap);
  const camStart = r3(press + 0.15);
  const camEnd = g(camStart + T.pull);
  const ringAt = g(camEnd + T.pause);
  const flip = [0, 1, 2, 3].map((i) => r3(ringAt + 0.3 + i * T.spread)); // laptop, watch, log, thread
  const tag1 = r3(flip[3] + 0.1);
  const tag2 = r3(tag1 + 0.3);
  const bar = r3(tag2 + 0.3);
  const stamp = r3(bar + 0.3);
  const end = r3(stamp + 0.35);
  const answered = r3(flip[3] + FLIP.delay + FLIP.reply);
  // the reviewer's stills: one settled picture each, on the frame where the beat it shows hands over to the next
  const holds = [r3(act[0] - 0.1), act[1], act[2], press, r3((camEnd + ringAt) / 2), r3((end + D) / 2)];
  return { act, press, camStart, camEnd, ringAt, flip, tag1, tag2, bar, stamp, end, answered, holds };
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
  ["ready", "the phone open on its task, nothing done"],
  ["step1", "first step done"],
  ["step2", "second step done"],
  ["steps", "all three steps done, share ready"],
  ["pulled", "pulled back: four more screens, all waiting"],
  ["synced", "every screen answered, the line and the stamp"],
];

// Type, design units (all screens are drawn at one size in both aspects). body: what the app says; label: the small print.
// The floors are the smallest a fitted line may shrink to: 21 units is 14 px in the 720p preview.
export const TYPE = {
  phone: { time: 21, title: [30, 24], counter: [24, 21], row: [27, 21], notes: 21 },
  laptop: { title: [27, 21], badge: [21, 21], counter: [24, 21], row: [27, 21] },
  log: { title: 21, row: [24, 21], value: [24, 21] },
  message: { sender: [27, 21], time: 21, bubble: [24, 21] },
  watch: { num: 36, label: [21, 21] },
  tagline: { want: 96, floor: 64 },
  brand: { want: 44, floor: 28 },
};

// The screens at scale 1 (screen-local units).
const PH = { w: 360, h: 640, radius: 54, bezel: 10.5, bar: 54, counter: 108, track: 144, rows: [170, 260, 350], rowH: 78, pad: 18 };
const LP = { w: 560, h: 350, radius: 18, bezel: 9, base: 600, baseH: 18 };
const LG = { w: 500, h: 240, radius: 27 };
const MS = { w: 450, h: 270, radius: 27 };
const WT = { w: 168, h: 200, radius: 48, bezel: 9, band: 84, bandH: 34 };

// Where everything stands in the final framing (the camera at scale 1 is the canvas), and where the camera starts: `cam.s`
// times the final size, `focus` (a point of the final framing) at `at` on the canvas.
// 16:9 is 1920×1080; the outer 96 units on each side stay free (card thumbnails crop 5 % per side).
// 9:16 (safe area 200 px at the top, 340 px at the bottom): every screen lies between 230 and 1260 and the line between 1370 and 1560.
// The group is centred sideways: 37 units from each edge to the phone, the log (left) and the laptop's base (right); the thread
// ends 47 from the right edge. The line starts where the phone's own content does, so its marker lines up with the phone's rows.
const LAYOUT = {
  "16:9": {
    grid: 72,
    hair: 1.5,
    phone: { x: 96, y: 130 },
    laptop: { x: 690, y: 110 },
    watch: { x: 886, y: 602 },
    log: { x: 1290, y: 140 },
    message: { x: 1330, y: 450 },
    cam: { s: 2.45, focus: [276, 360.5], at: [960, 540] },
    hub: [276, 450],
    ring: 1750,
    tag: { row: true, y: 892, room: 1728 },
  },
  "9:16": {
    grid: 72,
    hair: 2,
    phone: { x: 37, y: 230 },
    laptop: { x: 463, y: 230 },
    watch: { x: 683, y: 690 },
    log: { x: 37, y: 990 },
    message: { x: 583, y: 990 },
    cam: { s: 2.7, focus: [217, 550], at: [540, 1010] },
    hub: [217, 550],
    ring: 1900,
    tag: { row: false, x: 79, y: 1370, room: 888 },
  },
};
export { LAYOUT };

const px = (v) => `${Number(Number(v).toFixed(3))}px`;
// After any `font:` shorthand in the same rule: the shorthand resets font-kerning and font-variant-ligatures, and the
// preview's font subsets have no kerning, so text that kerns in the buyer's full font comes out narrower there.
const TEXT_CSS = "font-kerning: none; font-variant-ligatures: none; font-feature-settings: 'calt' 0, 'liga' 0; white-space: nowrap;";
const hexA = (hex, a) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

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
  const steps = Array.isArray(copy.steps) ? copy.steps : DEFAULT_COPY.steps;
  if (steps.length !== 3) throw new Error("copy.steps: give exactly three steps");
  const out = {
    tagline: text(copy.tagline ?? DEFAULT_COPY.tagline, "copy.tagline"),
    taglineEm: text(copy.taglineEm ?? DEFAULT_COPY.taglineEm, "copy.taglineEm"),
    task: text(copy.task ?? DEFAULT_COPY.task, "copy.task"),
    steps: steps.map((t, i) => text(t, `copy.steps[${i}]`)),
    pending: text(copy.pending ?? DEFAULT_COPY.pending, "copy.pending"),
    done: text(copy.done ?? DEFAULT_COPY.done, "copy.done"),
    phone: group(copy.phone, DEFAULT_COPY.phone, "phone"),
    log: group(copy.log, DEFAULT_COPY.log, "log"),
    message: group(copy.message, DEFAULT_COPY.message, "message"),
    watch: group(copy.watch, DEFAULT_COPY.watch, "watch"),
    // optional, no default: empty means no brand line at all
    brand: text(copy.brand ?? "", "copy.brand").trim(),
  };
  if (!out.phone.counter.includes("{n}")) throw new Error('copy.phone.counter: write {n} where the number of finished steps goes, for example "{n} of 3 done"');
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
// gives a clip whose screens say different things; the clip is valid, so this is advice, not a warning.
export const STORY = [
  { what: "the task and its steps", from: ["task", "steps"], keep: ["watch.label", "log.title", "message.question", "message.reply"] },
  { what: "the status words", from: ["pending", "done"], keep: ["message.reply"] },
];
const same = (a, b) => JSON.stringify(a).replace(/\s+/g, " ") === JSON.stringify(b).replace(/\s+/g, " ");
const pick = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);

function storyAdvice(s, copy) {
  for (const g of STORY) {
    const changed = g.from.some((k) => !same(pick(copy, k), pick(DEFAULT_COPY, k)));
    const untouched = g.keep.every((k) => same(pick(copy, k), pick(DEFAULT_COPY, k)));
    if (!changed || !untouched) continue;
    const fields = g.keep.map((k) => `copy.${k}`).join(", ");
    s.advise(`${g.what} (${g.from.map((k) => `copy.${k}`).join(", ")}) were rewritten but ${fields} still say the defaults, so the screens will tell different stories: rewrite them to match (SKILL.md, "Keep the screens in step")`);
  }
}

export function build(s, { aspect, canvas, palette: p, copy: given, timing: tm, esc, text }) {
  const L = LAYOUT[aspect];
  if (!L) throw new Error(`this effect lays out ${Object.keys(LAYOUT).join(" and ")}, not ${aspect}`);
  const { copy: c, T } = checked(given ?? {}, tm);
  storyAdvice(s, c);
  for (const f of Object.values(FONTS)) s.font(f);
  const W = canvas.w;
  const H = canvas.h;
  const D = s.duration;
  const m = schedule(T, D);
  if (!(m.end + HOLD <= D + 1e-9)) throw new Error(`timing: the stamp ends at ${m.end} s, which leaves less than ${HOLD} s of stillness before ${D} s: shorten first, gap, pull, pause or spread`);

  // ---- what the type can be (one size per class: every line of the class has to fit)
  const counterOf = (n) => c.phone.counter.replace("{n}", String(n));
  const cls = (font, items, [want, floor], room) => Math.min(...items.map(([line, what]) => sized(s, text, font, line, want, room, floor, what)));
  const stepRoomPhone = PH.w - 2 * PH.bezel - 2 * PH.pad - 72 - 18;
  const phoneTitle = cls(FONTS.text, [[c.task, "copy.task"]], TYPE.phone.title, PH.w - 2 * PH.bezel - 18 - 24 - 12 - 42 - 18);
  const phoneCounter = cls(FONTS.ui, [0, 1, 2, 3].map((n) => [counterOf(n), "copy.phone.counter"]), TYPE.phone.counter, PH.w - 2 * PH.bezel - 36);
  const phoneRow = cls(FONTS.text, c.steps.map((t, i) => [t, `copy.steps[${i}]`]), TYPE.phone.row, stepRoomPhone);
  const phoneNotes = sized(s, text, FONTS.ui, c.phone.notes, TYPE.phone.notes, 200, TYPE.phone.notes, "copy.phone.notes");
  const phoneTime = sized(s, text, FONTS.text, c.phone.time, TYPE.phone.time, 80, TYPE.phone.time, "copy.phone.time");
  const lpScreenW = LP.w - 2 * LP.bezel;
  const badgeW = (size) => Math.max(...[c.pending, c.done].map((t) => text.measure(FONTS.ui.file, t, { size }))) + 30;
  const lapBadge = cls(FONTS.ui, [[c.pending, "copy.pending"], [c.done, "copy.done"]], TYPE.laptop.badge, 150);
  const lapTitle = cls(FONTS.text, [[c.task, "copy.task"]], TYPE.laptop.title, lpScreenW - 36 - badgeW(lapBadge) - 18);
  const lapCounter = cls(FONTS.ui, [0, 3].map((n) => [counterOf(n), "copy.phone.counter"]), TYPE.laptop.counter, lpScreenW - 36);
  const lapRow = cls(FONTS.text, c.steps.map((t, i) => [t, `copy.steps[${i}]`]), TYPE.laptop.row, lpScreenW - 36 - 33 - 18);
  const logTitle = sized(s, text, FONTS.ui, c.log.title, TYPE.log.title, LG.w - 54, TYPE.log.title, "copy.log.title");
  const logValue = cls(FONTS.text, [[c.pending, "copy.pending"], [c.done, "copy.done"]], TYPE.log.value, 150);
  const logValueW = Math.max(...[c.pending, c.done].map((t) => text.measure(FONTS.text.file, t, { size: logValue })));
  const logRow = cls(FONTS.text, c.steps.map((t, i) => [t, `copy.steps[${i}]`]), TYPE.log.row, LG.w - 27 - 27 - 27 - 18 - logValueW - 12);
  const msSender = sized(s, text, FONTS.text, c.message.sender, TYPE.message.sender[0], 200, TYPE.message.sender[1], "copy.message.sender");
  const msTime = sized(s, text, FONTS.ui, c.message.time, TYPE.message.time, 80, TYPE.message.time, "copy.message.time");
  const msBubble = cls(FONTS.ui, [[c.message.question, "copy.message.question"], [c.message.reply, "copy.message.reply"]], TYPE.message.bubble, MS.w - 48 - 32 - 24);
  const wtLabel = sized(s, text, FONTS.ui, c.watch.label, TYPE.watch.label[0], WT.w - 2 * WT.bezel - 24, TYPE.watch.label[1], "copy.watch.label");

  // ---- the line (fixed to the canvas)
  const tg = L.tag;
  const head = FONTS.head.file;
  const lineW = (str, size) => text.measure(head, str, { size });
  let tagSize = TYPE.tagline.want;
  if (tg.row) {
    // one row: the first half, the second half on its marker, the stamp
    const total = (z) => lineW(c.tagline, z) + 0.34 * z + lineW(c.taglineEm, z) + 0.14 * z + 0.24 * z + 0.8 * z;
    while (tagSize > TYPE.tagline.floor && total(tagSize) > tg.room) tagSize -= 1;
    if (total(tagSize) > tg.room) s.warn(`the line "${c.tagline} ${c.taglineEm}" is too long: shorten it (it needs ${Math.round(total(tagSize))} units at ${tagSize}, the room is ${tg.room})`);
  } else {
    const need = (z) => Math.max(lineW(c.tagline, z), lineW(c.taglineEm, z) + 0.14 * z + 0.24 * z + 0.8 * z + 0.14 * z);
    while (tagSize > 56 && need(tagSize) > tg.room) tagSize -= 1;
    if (need(tagSize) > tg.room) s.warn(`the line "${c.tagline} ${c.taglineEm}" is too long: shorten it (it needs ${Math.round(need(tagSize))} units at ${tagSize}, the room is ${tg.room})`);
  }
  const Z = tagSize;
  const w1 = lineW(c.tagline, Z);
  const w2 = lineW(c.taglineEm, Z);
  const lineH = Number((Z * 1.05).toFixed(2));
  let x1;
  let y1;
  let x2;
  let y2;
  if (tg.row) {
    const total = w1 + 0.34 * Z + w2 + 0.14 * Z + 0.24 * Z + 0.8 * Z;
    x1 = Math.round((W - total) / 2);
    y1 = tg.y;
    x2 = x1 + w1 + 0.34 * Z;
    y2 = y1;
  } else {
    x1 = tg.x;
    y1 = tg.y;
    x2 = tg.x;
    y2 = tg.y + lineH;
  }
  const stampX = x2 + w2 + 0.14 * Z + 0.24 * Z;
  const stampD = 0.8 * Z;

  // ---- the brand (optional): one line of text in the line's typeface, above the line and left-aligned with it. Above, because the
  // room under the line is the platforms' safe area (9:16) or the free margin (16:9) and the room above it is empty in both: in 16:9
  // the band between the watch's lower band (y 832) and the line is free across the whole width, in 9:16 so is the one between
  // the thread (y 1260) and the line. Its room ends where the line's does (16:9: the outer 96 units stay free).
  let brandSize = 0;
  let brandH = 0;
  let brandY = 0;
  if (c.brand) {
    const room = tg.row ? Math.min(tg.room, W - 96 - x1) : tg.room;
    brandSize = sized(s, text, FONTS.head, c.brand, TYPE.brand.want, room, TYPE.brand.floor, "copy.brand");
    brandH = Math.round(brandSize * 1.2);
    brandY = y1 - 4 - brandH;
  }

  // ---- css
  const G = L.grid;
  const gw = G * Math.ceil((W + 1296) / G);
  const gh = G * Math.ceil((H + 1296) / G);
  const [hx, hy] = L.hub;
  s.defineVar("--rr1", "<length>", "0px");
  s.defineVar("--rr2", "<length>", "0px");
  s.defineVar("--wring", "<number>", "0");
  const dev = (o, w, h, r) => `left: ${px(o.x)}; top: ${px(o.y)}; width: ${px(w)}; height: ${px(h)}; border-radius: ${px(r)};`;
  s.css(`
.ground { position: absolute; inset: 0; background: ${p.ground}; }
.cam { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; transform-origin: 0 0; }
.grid { position: absolute; transform-origin: 0 0; left: -648px; top: -648px; width: ${gw}px; height: ${gh}px;
  background-image: linear-gradient(${p.line} ${px(L.hair)}, transparent ${px(L.hair)}), linear-gradient(90deg, ${p.line} ${px(L.hair)}, transparent ${px(L.hair)});
  background-size: ${G}px ${G}px; }
.dev { position: absolute; background: ${p.device}; box-shadow: inset 0 0 0 1.5px ${p.rim}, 0 36px 72px -18px ${p.shadow}; }
.scr { position: absolute; overflow: hidden; background: ${p.screen}; color: ${p.screenInk}; }
.a { position: absolute; }
.s { position: absolute; ${TEXT_CSS} font-family: "Barlow", sans-serif; }
.rim { position: absolute; box-sizing: border-box; border: 3px solid ${p.accent}; box-shadow: 0 0 27px ${hexA(p.accent, 0.55)}; pointer-events: none; }
.sheen { position: absolute; left: 0; top: 0; overflow: hidden; pointer-events: none; }
.sheen i { position: absolute; top: -10%; height: 120%; background: linear-gradient(100deg, ${hexA(p.accent, 0)} 0%, ${hexA(p.accent, 0.3)} 50%, ${hexA(p.accent, 0)} 100%); }
.box { position: absolute; box-sizing: border-box; border: 3px solid ${p.screenInk}; }
.fill { position: absolute; inset: -3px; background: ${p.accent}; }
.mark { position: absolute; }
.mark svg { display: block; width: 100%; height: 100%; }
.rip { position: absolute; box-sizing: border-box; border: 3px solid ${p.accent}; border-radius: 50%; }
.pfill { position: absolute; background: ${p.accent}; transform-origin: 0 50%; }
.rg { position: absolute; box-sizing: border-box; border-radius: 50%; border: 6px solid ${p.accent}; pointer-events: none; }
#rg-1 { left: calc(${hx}px - var(--rr1)); top: calc(${hy}px - var(--rr1)); width: calc(var(--rr1) * 2); height: calc(var(--rr1) * 2); }
#rg-2 { left: calc(${hx}px - var(--rr2)); top: calc(${hy}px - var(--rr2)); width: calc(var(--rr2) * 2); height: calc(var(--rr2) * 2); border-width: 4.5px; }
.wring { position: absolute; border-radius: 50%; background: conic-gradient(from 0deg, ${p.accent} calc(var(--wring) * 360deg), ${p.panelLine} 0deg); }
.tg { position: absolute; font-family: "Smiley Sans", sans-serif; font-weight: 400; font-size: ${Z}px; line-height: ${px(lineH)}; color: ${p.ink}; ${TEXT_CSS} }
.tg-bar { position: absolute; background: ${p.accent}; border-radius: ${px(0.12 * Z)}; transform-origin: 0 50%; }
.stamp { position: absolute; border-radius: 50%; background: ${p.accent}; }
`);

  // ---- html helpers
  const tick = (w) => `<svg viewBox="0 0 24 24"><path d="M4.2 12.7l5 5L19.8 6.7" fill="none" stroke="${p.onAccent}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const div = (cls2, l, t, w, h, css = "", inner = "", id = "", attr = "") =>
    `<div${id ? ` id="${id}"` : ""}${attr ? ` ${attr}` : ""} class="${cls2}" style="left:${px(l)};top:${px(t)};${w == null ? "" : `width:${px(w)};`}${h == null ? "" : `height:${px(h)};`}${css}">${inner}</div>`;
  const txt = (str, o) =>
    `<div${o.id ? ` id="${o.id}"` : ""}${o.attr ? ` ${o.attr}` : ""} class="s" style="${o.right == null ? `left:${px(o.l)}` : `right:${px(o.right)}`};top:${px(o.t)};font-size:${px(o.size)};line-height:${px(o.lh ?? Math.round(o.size * 1.2))};font-weight:${o.w ?? 600};color:${o.c ?? p.screenInk};${o.css ?? ""}">${esc(str)}</div>`;
  const rimOf = (id, w, h, r) => div("rim", -6, -6, w + 12, h + 12, `border-radius:${px(r + 6)};opacity:0;`, "", id);
  // the band of light lies on the face itself, first in its stacking order, so the words and shapes of the screen stay above it
  const sheenOf = (id, w, h, r) => `<div class="sheen" style="width:${px(w)};height:${px(h)};border-radius:${px(r)}"><i id="${id}-x" style="left:0;width:${px(w * SHEEN_BAND)}"></i></div>`;
  const boxOf = (pfx, i, l, t, size, r) =>
    `<div class="box" id="${pfx}box-${i}" style="left:${px(l)};top:${px(t)};width:${px(size)};height:${px(size)};border-radius:${px(r)}"><div class="fill" id="${pfx}fill-${i}" style="border-radius:${px(r)}"></div><div class="mark" id="${pfx}mark-${i}" style="inset:${px(size / 11)}">${tick(3.6)}</div></div>`;
  const signal = `<svg viewBox="0 0 27 21">${[7.5, 12, 16.5, 21].map((h, i) => `<rect x="${i * 7.5}" y="${21 - h}" width="4.5" height="${h}" rx="1.5" fill="${p.screenInk}"/>`).join("")}</svg>`;
  const wifi = `<svg viewBox="0 0 27 21"><g fill="none" stroke="${p.screenInk}" stroke-width="3" stroke-linecap="round"><path d="M9.61 14.61A5.5 5.5 0 0 1 17.39 14.61"/><path d="M5.72 10.72A11 11 0 0 1 21.28 10.72"/><path d="M1.83 6.83A16.5 16.5 0 0 1 25.17 6.83"/></g><circle cx="13.5" cy="18.5" r="2.25" fill="${p.screenInk}"/></svg>`;
  const broadcast = `<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8.3 8.3a5.4 5.4 0 0 0 0 7.4"/><path d="M5.2 5.2a9.8 9.8 0 0 0 0 13.6"/><path d="M15.7 8.3a5.4 5.4 0 0 1 0 7.4"/><path d="M18.8 5.2a9.8 9.8 0 0 1 0 13.6"/></g><circle cx="12" cy="12" r="2.3" fill="currentColor"/></svg>`;
  const chevron = `<svg viewBox="0 0 12 21"><path d="M10 2L2.5 10.5L10 19" fill="none" stroke="${p.screenInk}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  // ---- the phone
  const ph = L.phone;
  const sw = PH.w - 2 * PH.bezel;
  const sh = PH.h - 2 * PH.bezel;
  const rowW = sw - 2 * PH.pad;
  const strikeW = (i) => Number(text.measure(FONTS.text.file, c.steps[i], { size: phoneRow }).toFixed(2));
  const phoneHtml =
    `<div class="dev" style="${dev(ph, PH.w, PH.h, PH.radius)}">` +
    `<div class="scr" style="left:${px(PH.bezel)};top:${px(PH.bezel)};width:${px(sw)};height:${px(sh)};border-radius:${px(PH.radius - PH.bezel)}">` +
    txt(c.phone.time, { l: 27, t: 13, size: phoneTime, lh: 24 }) +
    div("a", sw - 27 - 40.5 - 72, 14.5, 27, 21, "", signal) +
    div("a", sw - 27 - 40.5 - 36 + 0, 14.5, 27, 21, "", wifi) +
    `<div class="a" style="left:${px(sw - 27 - 40.5)};top:16px;width:40.5px;height:18px"><span class="a" style="left:0;top:0;width:36px;height:18px;box-sizing:border-box;border:1.5px solid ${p.screenInk};border-radius:6px;opacity:0.55"></span><span class="a" style="left:3px;top:3px;width:24px;height:12px;border-radius:3px;background:${p.screenInk}"></span><span class="a" style="left:37.5px;top:6px;width:3px;height:6px;border-radius:1.5px;background:${p.screenInk};opacity:0.55"></span></div>` +
    div("a", PH.pad, PH.bar + 7.5, 12, 21, "", chevron) +
    txt(c.task, { l: PH.pad + 24, t: PH.bar, size: phoneTitle, lh: 36 }) +
    div("a", sw - PH.pad - 42, PH.bar - 3, 42, 42, `border-radius:50%;background:${p.field};color:${p.screenMuted};`, div("a", 9, 9, 24, 24, "", broadcast), "ph-share") +
    div("rip", sw - PH.pad - 42, PH.bar - 3, 42, 42, "opacity:0;", "", "ph-share-rip") +
    [0, 1, 2, 3].map((n) => txt(counterOf(n), { id: `ph-cnt-${n}`, l: PH.pad, t: PH.counter, size: phoneCounter, lh: 28, w: 500, c: p.screenMuted, css: n ? "opacity:0;" : "" })).join("") +
    div("a", PH.pad, PH.track, rowW, 9, `border-radius:4.5px;background:${p.screenLine};`, div("pfill", 0, 0, rowW, 9, "border-radius:4.5px;", "", "ph-pfill")) +
    c.steps
      .map((t, i) => {
        const top = PH.rows[i];
        return (
          `<div class="a" id="ph-row-${i}" style="left:${px(PH.pad)};top:${px(top)};width:${px(rowW)};height:${px(PH.rowH)};border-radius:21px;background:${p.field}">` +
          boxOf("ph-", i, 18, 21, 36, 10.5) +
          div("rip", 18, 21, 36, 36, "opacity:0;", "", `ph-rip-${i}`) +
          txt(t, { id: `ph-txt-${i}`, attr: "data-layout-allow-occlusion", l: 72, t: (PH.rowH - Math.round(phoneRow * 1.2)) / 2, size: phoneRow, lh: Math.round(phoneRow * 1.2) }) +
          div("a", 72, PH.rowH / 2, strikeW(i), STRIKE_H, `border-radius:${px(STRIKE_H / 2)};background:${hexA(p.screenMuted, 0.55)};`, "", `ph-strike-${i}`, "data-layout-allow-occlusion") +
          `</div>`
        );
      })
      .join("") +
    txt(c.phone.notes, { l: PH.pad, t: 449, size: phoneNotes, lh: 24, w: 500, c: p.screenMuted }) +
    div("a", PH.pad, 478, rowW, 96, `box-sizing:border-box;border:1.5px solid ${p.screenLine};border-radius:21px;`, [0, 1, 2].map((j) => div("a", 18, 21 + j * 24, [0.92, 0.78, 0.5][j] * (rowW - 36), 9, `border-radius:4.5px;background:${p.field};`)).join("")) +
    div("a", (sw - 132) / 2, sh - 24, 132, 6, `border-radius:3px;background:${p.screenInk};opacity:0.9;`) +
    `</div>${rimOf("ph-rim", PH.w, PH.h, PH.radius)}</div>`;

  // ---- the laptop board
  const lp = L.laptop;
  const lsw = LP.w - 2 * LP.bezel;
  const lsh = LP.h - 2 * LP.bezel;
  const lrows = [152, 202, 252];
  const laptopHtml =
    `<div class="dev" style="${dev(lp, LP.w, LP.h, LP.radius)}">` +
    `<div class="scr" style="left:${px(LP.bezel)};top:${px(LP.bezel)};width:${px(lsw)};height:${px(lsh)};border-radius:${px(LP.radius - LP.bezel)}">` +
    sheenOf("lp-sheen", lsw, lsh, LP.radius - LP.bezel) +
    [0, 1, 2].map((i) => div("a", 18 + i * 18, 17, 9, 9, `border-radius:50%;background:${p.switchOff};`)).join("") +
    txt(c.task, { l: 18, t: 44, size: lapTitle, lh: 36 }) +
    [["a", c.pending, `background:${p.field};color:${p.screenMuted};`], ["b", c.done, `background:${p.accent};color:${p.onAccent};${""}`]]
      .map(([k, t, css]) => `<div class="s" id="lp-bg-${k}" style="right:18px;top:44px;height:36px;line-height:36px;padding:0 15px;border-radius:99px;box-sizing:border-box;font-weight:500;font-size:${px(lapBadge)};${css}${k === "b" ? "opacity:0;" : ""}">${esc(t)}</div>`)
      .join("") +
    txt(counterOf(0), { id: "lp-cnt-0", l: 18, t: 92, size: lapCounter, lh: 28, w: 500, c: p.screenMuted }) +
    txt(counterOf(3), { id: "lp-cnt-1", l: 18, t: 92, size: lapCounter, lh: 28, w: 500, c: p.screenMuted, css: "opacity:0;" }) +
    div("a", 18, 126, lsw - 36, 9, `border-radius:4.5px;background:${p.screenLine};`, div("pfill", 0, 0, lsw - 36, 9, "border-radius:4.5px;", "", "lp-pfill")) +
    c.steps
      .map((t, i) => boxOf("lp-", i, 18, lrows[i], 33, 9) + txt(t, { l: 18 + 33 + 18, t: lrows[i] + (33 - Math.round(lapRow * 1.2)) / 2, size: lapRow, lh: Math.round(lapRow * 1.2) }))
      .join("") +
    `</div>${rimOf("lp-rim", LP.w, LP.h, LP.radius)}</div>` +
    div("dev", lp.x - (LP.base - LP.w) / 2, lp.y + LP.h, LP.base, LP.baseH, `border-radius:0 0 21px 21px;`, div("a", (LP.base - 90) / 2, 0, 90, 6, `border-radius:0 0 6px 6px;background:${p.rim};opacity:0.5;`));

  // ---- the release log
  const lg = L.log;
  const lgRows = [66, 122, 178];
  const logHtml =
    `<div class="a" style="${dev(lg, LG.w, LG.h, LG.radius)}background:${p.panel};box-shadow: inset 0 0 0 1.5px ${p.panelLine}, 0 36px 72px -18px ${p.shadow};color:${p.panelInk}">` +
    sheenOf("lg-sheen", LG.w, LG.h, LG.radius) +
    txt(c.log.title, { l: 27, t: 24, size: logTitle, lh: 26, w: 600, c: p.panelMuted, css: "letter-spacing:0.04em;" }) +
    c.steps
      .map(
        (t, i) =>
          div("a", 27, lgRows[i] + 9, 18, 18, `border-radius:50%;background:${p.panelLine};`, "", `lg-dot-${i}`) +
          txt(t, { l: 27 + 18 + 18, t: lgRows[i] + (36 - Math.round(logRow * 1.2)) / 2, size: logRow, lh: Math.round(logRow * 1.2), w: 500, c: p.panelInk }) +
          txt(c.pending, { id: `lg-va-${i}`, right: 27, t: lgRows[i] + (36 - Math.round(logValue * 1.2)) / 2, size: logValue, lh: Math.round(logValue * 1.2), w: 500, c: p.panelMuted }) +
          txt(c.done, { id: `lg-vb-${i}`, right: 27, t: lgRows[i] + (36 - Math.round(logValue * 1.2)) / 2, size: logValue, lh: Math.round(logValue * 1.2), w: 600, c: p.accent, css: "opacity:0;" }),
      )
      .join("") +
    `${rimOf("lg-rim", LG.w, LG.h, LG.radius)}</div>`;

  // ---- the message thread
  const ms = L.message;
  const qW = Math.min(MS.w - 48 - 32, text.measure(FONTS.ui.file, c.message.question, { size: msBubble }) + 32);
  const rW = Math.min(MS.w - 48 - 32, text.measure(FONTS.ui.file, c.message.reply, { size: msBubble }) + 32);
  const bubbleH = Math.round(msBubble * 1.2) + 24;
  const initial = (c.message.sender.trim()[0] ?? "?").toUpperCase();
  const messageHtml =
    `<div class="a" style="${dev(ms, MS.w, MS.h, MS.radius)}background:${p.screen};box-shadow: inset 0 0 0 1.5px ${p.screenLine}, 0 36px 72px -18px ${p.shadow};color:${p.screenInk}">` +
    sheenOf("ms-sheen", MS.w, MS.h, MS.radius) +
    div("a", 24, 24, 48, 48, `border-radius:50%;background:${p.accent};`, txt(initial, { l: 0, t: 0, size: 24, lh: 48, c: p.onAccent, css: "width:48px;text-align:center;" })) +
    txt(c.message.sender, { l: 84, t: 30, size: msSender, lh: 36 }) +
    txt(c.message.time, { right: 24, t: 36, size: msTime, lh: 24, w: 500, c: p.screenMuted }) +
    div("a", 24, 96, qW, bubbleH, `border-radius:24px 24px 24px 6px;background:${p.field};`, txt(c.message.question, { l: 16, t: 12, size: msBubble, lh: Math.round(msBubble * 1.2), w: 500 })) +
    div("a", MS.w - 24 - rW, 96 + bubbleH + 18, rW, bubbleH, `border-radius:24px 24px 6px 24px;background:${p.accent};opacity:0;`, txt(c.message.reply, { l: 16, t: 12, size: msBubble, lh: Math.round(msBubble * 1.2), w: 500, c: p.onAccent }), "ms-reply") +
    `${rimOf("ms-rim", MS.w, MS.h, MS.radius)}</div>`;

  // ---- the watch
  const wt = L.watch;
  const fw = WT.w - 2 * WT.bezel;
  const fh = WT.h - 2 * WT.bezel;
  const ringD = 104;
  const watchHtml =
    div("a", wt.x + (WT.w - WT.band) / 2, wt.y - 30, WT.band, WT.bandH + 6, `border-radius:12px;background:${p.device};box-shadow:inset 0 0 0 1.5px ${p.rim};`) +
    div("a", wt.x + (WT.w - WT.band) / 2, wt.y + WT.h - 10, WT.band, WT.bandH + 6, `border-radius:12px;background:${p.device};box-shadow:inset 0 0 0 1.5px ${p.rim};`) +
    `<div class="dev" style="${dev(wt, WT.w, WT.h, WT.radius)}">` +
    `<div class="a" style="left:${px(WT.bezel)};top:${px(WT.bezel)};width:${px(fw)};height:${px(fh)};border-radius:${px(WT.radius - WT.bezel)};background:${p.panel};overflow:hidden">` +
    sheenOf("wt-sheen", fw, fh, WT.radius - WT.bezel) +
    div("wring", (fw - ringD) / 2, 24, ringD, ringD, "", "", "wt-ring") +
    div("a", (fw - ringD) / 2 + 14, 24 + 14, ringD - 28, ringD - 28, `border-radius:50%;background:${p.panel};`) +
    [["a", "0/3", p.panelMuted], ["b", "3/3", p.panelInk]]
      .map(([k, t, col]) => txt(t, { id: `wt-num-${k}`, l: (fw - ringD) / 2, t: 24 + (ringD - 44) / 2, size: TYPE.watch.num, lh: 44, c: col, css: `width:${ringD}px;text-align:center;${k === "b" ? "opacity:0;" : ""}` }))
      .join("") +
    txt(c.watch.label, { l: 0, t: 144, size: wtLabel, lh: 26, w: 500, c: p.panelMuted, css: `width:${fw}px;text-align:center;` }) +
    `</div>${rimOf("wt-rim", WT.w, WT.h, WT.radius)}</div>`;

  const rings = `<div class="rg" id="rg-1" style="opacity:0"></div><div class="rg" id="rg-2" style="opacity:0"></div>`;
  // the pulse rings lie in the backdrop, under every screen and under the line: they pass behind the screens and are seen only
  // between them. They leave after the camera has landed (the world is then the canvas), so they use the canvas's coordinates.
  s.layer("backdrop", "ground", `<div class="ground"></div><div class="grid" id="bg-grid"></div>${rings}`);
  s.layer("graphics", "world", `<div class="cam" id="cam">${phoneHtml}${laptopHtml}${watchHtml}${logHtml}${messageHtml}</div>`);

  const barPad = 0.14 * Z;
  const tagHtml =
    `<div class="tg" id="tg-1" style="left:${px(x1)};top:${px(y1)}">${esc(c.tagline)}</div>` +
    `<div class="tg-bar" id="tg-bar" style="left:${px(x2 - barPad)};top:${px(y2 + 0.2 * Z)};width:${px(w2 + 2 * barPad)};height:${px(0.74 * Z)}"></div>` +
    `<div class="tg" id="tg-2" style="left:${px(x2)};top:${px(y2)}">${esc(c.taglineEm)}</div>` +
    `<div class="stamp" id="tg-stamp" style="left:${px(stampX)};top:${px(y2 + (lineH - stampD) / 2 + 0.06 * Z)};width:${px(stampD)};height:${px(stampD)}"><div class="mark" id="tg-mark" style="inset:${px(stampD * 0.18)}">${tick(3.4)}</div></div>`;
  // the brand reuses the line's class (same face and ink); only its size and line height are its own
  const brandHtml = c.brand ? `<div class="tg" id="tg-brand" style="left:${px(x1)};top:${px(brandY)};font-size:${px(brandSize)};line-height:${px(brandH)}">${esc(c.brand)}</div>` : "";
  s.layer("title", "tagline", tagHtml + brandHtml);

  // ---- beat: sections
  let from = 0;
  SECTIONS.forEach(([id, label], i) => {
    const last = i === SECTIONS.length - 1;
    const d = last ? r3(D - from) : lengthForHold(from, m.holds[i], D - from - 0.2);
    if (d == null || !(d > 0.1)) throw new Error(`timing: no room for the ${id} section's still at ${m.holds[i]} s`);
    s.section(id, from, d, { label });
    from = r3(from + d);
  });

  // ---- beat: the three steps on the phone. A tap ripple, then (0.12 s later) the box ticks, the label is struck and dimmed and
  // the progress bar grows; the counter changes as the bar arrives. The strike, the dimming and the bar run to the moment the
  // next beat starts (the next tap, the press of the share button), so one step hands over to the next without a stop. They move
  // at a steady pace (a progress bar and a pen stroke have no slow end), so the step is still moving on the frame the next tap lands.
  const stepEnd = [m.act[1], m.act[2], m.press];
  const tickAnim = (pfx, i, t) => {
    s.set(`${pfx}fill-${i}`, "opacity", 0);
    s.tween(`${pfx}fill-${i}`, "opacity", t, t + 0.1, 0, 1, "linear");
    s.tween(`${pfx}fill-${i}`, "scale", t, t + STEP.tickLen, 0.55, 1, "expoOut");
    s.set(`${pfx}mark-${i}`, "clipRight", 100);
    s.tween(`${pfx}mark-${i}`, "clipRight", t + 0.05, t + 0.05 + STEP.tickLen, 100, 0, "out");
    s.key(`${pfx}box-${i}`, "scale", 0, 1);
    s.key(`${pfx}box-${i}`, "scale", t, 1, "out");
    s.key(`${pfx}box-${i}`, "scale", t + 0.12, 1.1, "inOut");
    s.key(`${pfx}box-${i}`, "scale", t + STEP.tickLen, 1);
  };
  s.set("ph-pfill", "sx", 0);
  m.act.forEach((a, i) => {
    s.set(`ph-rip-${i}`, "opacity", 0);
    s.tween(`ph-rip-${i}`, "opacity", a, a + 0.08, 0, 0.9, "linear");
    s.tween(`ph-rip-${i}`, "opacity", a + 0.08, a + STEP.ripple, 0.9, 0, "out");
    s.tween(`ph-rip-${i}`, "scale", a, a + STEP.ripple, 0.7, 1.9, "out");
    s.key(`ph-row-${i}`, "scale", 0, 1);
    s.key(`ph-row-${i}`, "scale", a, 1, "out");
    s.key(`ph-row-${i}`, "scale", a + 0.1, 0.985, "inOut");
    s.key(`ph-row-${i}`, "scale", a + STEP.ripple, 1);
    tickAnim("ph-", i, a + STEP.tick);
    const e = stepEnd[i];
    s.set(`ph-strike-${i}`, "clipRight", 100);
    s.tween(`ph-strike-${i}`, "clipRight", a + STEP.strike, e, 100, 0, "linear");
    s.set(`ph-txt-${i}`, "color", p.screenInk);
    s.tween(`ph-txt-${i}`, "color", a + STEP.strike, e, p.screenInk, p.screenMuted, "linear");
    s.tween("ph-pfill", "sx", a + STEP.strike, e, i / 3, (i + 1) / 3, "linear");
    const cut = r3(a + 0.35);
    s.cut(`ph-cnt-${i}`, "opacity", cut, 0);
    s.cut(`ph-cnt-${i + 1}`, "opacity", cut, 1);
  });
  for (const n of [1, 2, 3]) s.set(`ph-cnt-${n}`, "opacity", 0);
  s.set("ph-cnt-0", "opacity", 1);

  // share: wakes while the third step finishes (up to the press), is pressed, and a ripple leaves the button
  const wake = r3(m.act[2] + 0.2);
  s.set("ph-share", "bg", p.field);
  s.tween("ph-share", "bg", wake, m.press, p.field, p.accent, "inOut");
  s.set("ph-share", "color", p.screenMuted);
  s.tween("ph-share", "color", wake, m.press, p.screenMuted, p.onAccent, "inOut");
  s.key("ph-share", "scale", 0, 1);
  s.key("ph-share", "scale", m.press, 1, "out");
  s.key("ph-share", "scale", m.press + 0.1, 0.88, "inOut");
  s.key("ph-share", "scale", m.press + STEP.press, 1);
  s.set("ph-share-rip", "opacity", 0);
  s.tween("ph-share-rip", "opacity", m.press, m.press + 0.08, 0, 0.9, "linear");
  s.tween("ph-share-rip", "opacity", m.press + 0.08, m.press + 0.45, 0.9, 0, "out");
  s.tween("ph-share-rip", "scale", m.press, m.press + 0.45, 0.8, 2, "out");

  // ---- beat: the camera pulls back from the phone to the whole picture
  const cm = L.cam;
  const t0x = Number((cm.at[0] - cm.s * cm.focus[0]).toFixed(3));
  const t0y = Number((cm.at[1] - cm.s * cm.focus[1]).toFixed(3));
  s.tween("cam", "scale", m.camStart, m.camEnd, cm.s, 1, "inOut");
  s.tween("cam", "x", m.camStart, m.camEnd, t0x, 0, "inOut");
  s.tween("cam", "y", m.camStart, m.camEnd, t0y, 0, "inOut");
  // the grid lies behind the line, so it is in the backdrop and follows the camera with the same three tracks
  s.tween("bg-grid", "scale", m.camStart, m.camEnd, cm.s, 1, "inOut");
  s.tween("bg-grid", "x", m.camStart, m.camEnd, t0x, 0, "inOut");
  s.tween("bg-grid", "y", m.camStart, m.camEnd, t0y, 0, "inOut");

  // ---- beat: the pulse leaves the phone (two rings), the phone's edge lights; the screens answer one after the other
  const drift = { drift: true };
  const ring = (id, v, t, len, peak) => {
    s.set(id, "opacity", 0);
    s.tween(id, "opacity", t, t + 0.12, 0, peak, "linear", drift);
    s.tween(id, "opacity", t + 0.12, t + len, peak, 0, "in", drift);
    s.tween(id, v, t, t + len, "60px", `${L.ring}px`, "linear", drift);
  };
  ring("rg-1", "--rr1", m.ringAt, 1.6, 0.9);
  ring("rg-2", "--rr2", r3(m.ringAt + 0.22), 1.5, 0.6);
  const rim = (id, t) => {
    s.set(id, "opacity", 0);
    s.tween(id, "opacity", t, t + FLIP.rim, 0, 1, "out");
    s.tween(id, "opacity", t + FLIP.sheen, t + FLIP.sheen + FLIP.rimFade, 1, 0, "inOut");
  };
  const sheen = (id, t, w) => {
    s.tween(id, "x", t, t + FLIP.sheen, -w * SHEEN_BAND, w, "inOut");
  };
  rim("ph-rim", m.ringAt);
  const [tLp, tWt, tLg, tMs] = m.flip;
  // laptop: three ticks one after the other, the bar fills, the badge turns
  rim("lp-rim", tLp);
  sheen("lp-sheen-x", tLp, lsw);
  const lt = r3(tLp + FLIP.delay);
  [0, 1, 2].forEach((i) => tickAnim("lp-", i, r3(lt + i * 0.1)));
  s.set("lp-pfill", "sx", 0);
  s.tween("lp-pfill", "sx", lt, lt + 0.5, 0, 1, "inOut");
  s.cut("lp-cnt-0", "opacity", r3(lt + 0.3), 0);
  s.set("lp-cnt-1", "opacity", 0);
  s.cut("lp-cnt-1", "opacity", r3(lt + 0.3), 1);
  s.set("lp-bg-b", "opacity", 0);
  s.cut("lp-bg-a", "opacity", r3(lt + 0.3), 0);
  s.cut("lp-bg-b", "opacity", r3(lt + 0.3), 1);
  s.tween("lp-bg-b", "scale", r3(lt + 0.3), r3(lt + 0.6), 0.8, 1, "backOut");
  // watch: the ring fills, the number turns
  rim("wt-rim", tWt);
  sheen("wt-sheen-x", tWt, fw);
  const wtt = r3(tWt + FLIP.delay);
  s.tween("wt-ring", "--wring", wtt, wtt + 0.7, 0, 1, "inOut");
  s.set("wt-num-b", "opacity", 0);
  s.cut("wt-num-a", "opacity", r3(wtt + 0.4), 0);
  s.cut("wt-num-b", "opacity", r3(wtt + 0.4), 1);
  s.tween("wt-num-b", "scale", r3(wtt + 0.4), r3(wtt + 0.7), 0.8, 1, "backOut");
  // log: each row's dot lights and its status word turns, 0.1 s apart
  rim("lg-rim", tLg);
  sheen("lg-sheen-x", tLg, LG.w);
  const lgt = r3(tLg + FLIP.delay);
  [0, 1, 2].forEach((i) => {
    const t = r3(lgt + i * 0.1);
    s.tween(`lg-dot-${i}`, "bg", t, t + 0.3, p.panelLine, p.accent, "inOut");
    s.set(`lg-vb-${i}`, "opacity", 0);
    s.cut(`lg-va-${i}`, "opacity", r3(t + 0.15), 0);
    s.cut(`lg-vb-${i}`, "opacity", r3(t + 0.15), 1);
    s.tween(`lg-vb-${i}`, "scale", r3(t + 0.15), r3(t + 0.45), 0.85, 1, "backOut");
  });
  // thread: the reply slides up under the question
  rim("ms-rim", tMs);
  sheen("ms-sheen-x", tMs, MS.w);
  const mt = r3(tMs + FLIP.delay);
  s.set("ms-reply", "opacity", 0);
  s.tween("ms-reply", "opacity", mt, mt + 0.2, 0, 1, "linear");
  s.tween("ms-reply", "y", mt, mt + FLIP.reply, 24, 0, "out");
  s.tween("ms-reply", "scale", mt, mt + FLIP.reply, 0.92, 1, "out");

  // ---- beat: the line. Each half comes up from under its own edge; the marker sweeps behind the second half (the text turns to
  // the colour that reads on it); the stamp pops and its tick is drawn.
  for (const [id, t] of [["tg-1", m.tag1], ["tg-2", m.tag2]]) {
    s.set(id, "clipTop", 100);
    s.tween(id, "clipTop", t, t + 0.4, 100, 0, "out");
    s.set(id, "y", 30);
    s.tween(id, "y", t, t + 0.4, 30, 0, "out");
  }
  s.set("tg-bar", "sx", 0);
  s.tween("tg-bar", "sx", m.bar, m.bar + 0.4, 0, 1, "inOut");
  s.set("tg-2", "color", p.ink);
  s.tween("tg-2", "color", m.bar, m.bar + 0.4, p.ink, p.onAccent, "inOut");
  s.set("tg-1", "color", p.ink);
  s.set("tg-stamp", "opacity", 0);
  s.tween("tg-stamp", "opacity", m.stamp, m.stamp + 0.1, 0, 1, "linear");
  s.tween("tg-stamp", "scale", m.stamp, m.end, 0.3, 1, "backOut");
  s.set("tg-mark", "clipRight", 100);
  s.tween("tg-mark", "clipRight", r3(m.stamp + 0.05), r3(m.stamp + 0.35), 100, 0, "out");
  // the brand (only when set) comes up with the stamp and is done where the stamp is: the shot's last move stays at `end`
  if (c.brand) {
    s.set("tg-brand", "opacity", 0);
    s.tween("tg-brand", "opacity", m.stamp, m.end, 0, 1, "out");
    s.set("tg-brand", "y", 16);
    s.tween("tg-brand", "y", m.stamp, m.end, 16, 0, "out");
  }
}
