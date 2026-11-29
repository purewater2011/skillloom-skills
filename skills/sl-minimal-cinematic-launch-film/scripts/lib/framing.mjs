// Framing geometry shared by the scenes (ui_shot camera, montage), validate and scripts/rect.mjs. Pure functions.
//
// ui_shot camera: a key frames rect = [x, y, w, h] (source px) at scale S = min(1600 / w, 900 / h), centred, so the
// frame shows the source region centred on the rect's centre with size 1920/S × 1080/S. Screenshot px come from
// research rect_css (document CSS px): x_px = (x_css − offset_css.x) × dpr, y_px = (y_css − offset_css.y) × dpr.

export const FRAME_W = 1920, FRAME_H = 1080, FIT_W = 1600, FIT_H = 900;
/** A camera `target` never zooms past this scale (1 screenshot px → 2 screen px): small targets get more context. */
export const MAX_TARGET_SCALE = 2;

export const fitScale = ([, , w, h]) => Math.min(FIT_W / w, FIT_H / h);
export const rectCentre = ([x, y, w, h]) => [x + w / 2, y + h / 2];

/** The source region a camera rect shows: [x, y, w, h] in source px (may extend past the source's edges). */
export function visibleRegion(rect) {
  const S = fitScale(rect);
  const [cx, cy] = rectCentre(rect);
  return [cx - FRAME_W / 2 / S, cy - FRAME_H / 2 / S, FRAME_W / S, FRAME_H / S];
}

/** research item (el:N, copy:N, sec:N) → { page, rect_css, text, role } or null. */
export function researchItem(ix, id) {
  const it = ix?.ids?.get(id);
  return it?.rect_css ? { page: it.page, rect_css: it.rect_css, text: it.text ?? "", role: it.role ?? it.kind ?? (id.startsWith("sec:") ? "section" : "") } : null;
}

/** Document CSS rect → source px of a screenshot { dpr, offset }. */
export const cssToPx = (r, { dpr = 1, offset = [0, 0] }) => [(r[0] - offset[0]) * dpr, (r[1] - offset[1]) * dpr, r[2] * dpr, r[3] * dpr];


/**
 * Why a research item cannot be placed on a screenshot (null when it can): it must exist with rect_css, sit on the
 * screenshot's page and overlap it. Research rects are measured on the desktop page, so mobile screenshots take
 * hand-written rects only.
 */
export function itemOnShot(ix, id, shot) {
  const it = researchItem(ix, id);
  if (!it) return `${id} has no rect_css in research.json`;
  if (shot.mobile) return `${id}: research rects are measured on the desktop page; on a mobile screenshot write a rect`;
  if (shot.page && it.page && it.page !== shot.page) return `${id} is on ${it.page}, the screenshot shows ${shot.page}`;
  const r = cssToPx(it.rect_css, shot);
  const [w, h] = shot.size;
  if (r[0] + r[2] <= 0 || r[1] + r[3] <= 0 || r[0] >= w || r[1] >= h) return `${id} is outside this screenshot (it starts ${Math.round(it.rect_css[1])} CSS px down the page)`;
  return null;
}

// ---------------------------------------------------------------- one frame of a screenshot, judged one way everywhere
// validate judges every camera key (the camera rests there), the build frames `target` keys, and QA judges the rendered
// frames — all with the functions below and the same tolerances, so a rect validate accepts or suggests is one QA
// accepts.

/**
 * Tolerances in frame px. `cut`: a box must reach this far past a frame edge, and this far inside it, to count as cut.
 * `snap`: a frame edge this close to the screenshot's own edge (or beyond it) is that edge, not a cut. `flush`: a drawn
 * box (card, field, button, image) ending closer than this inside a frame edge is cut too — its border and shadow are.
 * `edge`: background or overhang under this is none.
 */
export const TOL = { cut: 2, snap: 2, edge: 0.5, flush: 4 };
/**
 * The rect search also prefers rects that pass these slightly stricter tolerances (a quarter frame px of margin), so a
 * suggested rect stays clean under QA's measurement of the rendered frame (float noise far below that).
 */
export const TOL_STRICT = { cut: 1.75, snap: 1.75, edge: 0.25, flush: 4.25 };
/** A strip of background narrower than this (frame px) beside the screenshot's window reads as a mistake (grey edge). */
export const SLIVER_PX = 32;
/** Other parts of the page (another section, the page header or footer) taking this share of the frame: a warning. */
export const NEIGHBOUR_MAX = 0.25;
/**
 * Composition limits: a subject below SUBJECT_MIN of the safe area, or with its centre further off than SUBJECT_OFF,
 * is a warning; cards on a plate below CARDS_MIN of the area under their title too.
 */
export const SUBJECT_MIN = 0.15, SUBJECT_OFF = { x: 0.12, y: 0.15 }, CARDS_MIN = 0.3;

const ONE_LINE_CSS = 64;
/** Copy kinds whose element is a small box around its text (labels, badges, tags, buttons, nav items). */
const PILL_KINDS = new Set(["ui_label", "button", "nav"]);
/** Roles whose box is drawn (a card, a field, a button, an image, the page's bars): cut by a frame edge, it looks broken. */
const DRAWN_ROLES = new Set(["card", "image", "video", "input", "button", "header", "footer"]);
const one = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * An item's line boxes that lie in its own box. Research files written before visible-line clipping also recorded the
 * lines a line-clamp or an overflow hides (8 line boxes for a 2-line preview): those are not on screen.
 */
export function visibleLines(it) {
  const R = it.rect_css;
  return (it.lines_css ?? []).filter((l) => {
    if (!R) return true;
    const ix = Math.min(l[0] + l[2], R[0] + R[2]) - Math.max(l[0], R[0]);
    const iy = Math.min(l[1] + l[3], R[1] + R[3]) - Math.max(l[1], R[1]);
    return ix > 0 && iy >= 0.5 * l[3];
  });
}

/**
 * Boxes of research on a screenshot, in screenshot px — what a frame edge must not cut:
 * - kind "line": every visible line of every copy item (lines_css and more_lines_css — other places the same text is
 *   shown; a rect_css one line tall when there are no line boxes) and of elements with text (buttons, links, nav)
 * - kind "box": elements whose box is drawn (research `painted`, or a card, field, button, image, video, the page
 *   header and footer)
 * - kind "block": a copy item without line boxes, taller than a line (cutting it between two lines is fine)
 * Only boxes that overlap the screenshot.
 * @returns [{ id, text, box: [x0, y0, x1, y1], line, kind, role }]
 */
export function researchBoxes(ix, shot) {
  const out = [];
  if (!ix?.ids || shot.mobile) return out;
  const [W, H] = shot.size;
  const push = (id, text, r, kind, role) => {
    const p = cssToPx(r, shot);
    const b = [p[0], p[1], p[0] + p[2], p[1] + p[3]];
    if (p[2] < 1 || p[3] < 1 || b[2] <= 0 || b[3] <= 0 || b[0] >= W || b[1] >= H) return;
    out.push({ id, text, box: b, line: kind === "line", kind, ...(role ? { role } : {}) });
  };
  for (const it of ix.ids.values()) {
    if (!it?.rect_css || (shot.page && it.page !== shot.page)) continue;
    if (/^copy:/.test(it.id)) {
      if (["title", "meta"].includes(it.kind)) continue;
      const lines = visibleLines(it);
      // a one-line label, tag, badge or button hugs its text with its own box (a pill, a padded button): the frame
      // must not cut that box either, so it is one text box; headings and paragraphs are blocks wider than their text
      if (PILL_KINDS.has(it.kind) && it.rect_css[3] <= ONE_LINE_CSS) push(it.id, it.text ?? "", lines.reduce((u, l) => [Math.min(u[0], l[0]), Math.min(u[1], l[1]), Math.max(u[0] + u[2], l[0] + l[2]) - Math.min(u[0], l[0]), Math.max(u[1] + u[3], l[1] + l[3]) - Math.min(u[1], l[1])], it.rect_css), "line");
      else if (lines.length) for (const r of lines) push(it.id, it.text ?? "", r, "line");
      else push(it.id, it.text ?? "", it.rect_css, it.rect_css[3] <= ONE_LINE_CSS ? "line" : "block");
      for (const r of it.more_lines_css ?? []) push(it.id, it.text ?? "", r, "line");
    } else if (/^el:/.test(it.id)) {
      const text = it.text || it.role || "";
      const lines = visibleLines(it);
      if (lines.length && it.role !== "card") for (const r of lines) push(it.id, text, r, "line");
      else if (["button", "nav"].includes(it.role) || (it.role !== "card" && !!it.text && it.text.length <= 40 && it.rect_css[3] <= ONE_LINE_CSS)) push(it.id, text, it.rect_css, "line");
      if (it.painted || (it.painted == null && DRAWN_ROLES.has(it.role))) push(it.id, text, it.rect_css, "box", it.role);
    }
  }
  return out;
}

/**
 * The page's blocks on a screenshot (screenshot px): research sections and the page header / footer bars — what a frame
 * of one section should not show much of besides it.
 * @returns [{ id, label, box: [x0, y0, x1, y1], crop: section crop path | null }]
 */
export function researchBlocks(ix, shot) {
  const out = [];
  if (!ix?.ids || shot.mobile) return out;
  for (const it of ix.ids.values()) {
    if (!it?.rect_css || (shot.page && it.page !== shot.page)) continue;
    const sec = /^sec:/.test(it.id);
    if (!sec && !(/^el:/.test(it.id) && (it.role === "header" || it.role === "footer"))) continue;
    const p = cssToPx(it.rect_css, shot);
    const heading = sec && it.heading_copy ? ix.ids.get(it.heading_copy)?.text : null;
    out.push({ id: it.id, label: sec ? `section ${it.id}${heading ? ` "${one(heading, 32)}"` : ""}` : `the page ${it.role}`, box: [p[0], p[1], p[0] + p[2], p[1] + p[3]], crop: it.crop?.path ?? null });
  }
  return out;
}

/** The blocks the framed items belong to: those holding half of them or more, those targeted by id, a header bar they touch. */
export function ownBlocks(blocks, subject, ids = []) {
  if (!subject) return [];
  const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const A = Math.max(1, area(subject));
  return blocks.filter((b) => ids.includes(b.id) || area(meet(b.box, subject)) >= 0.5 * A || (/header/.test(b.label) && area(meet(b.box, subject)) > 0)).map((b) => b.id);
}

/** Height of the window chrome drawn above a screenshot (screenshot px): browser 44, window 30, none 0 CSS px × dpr. */
export const chromeBar = (frame = "window", dpr = 1) => (frame === "none" ? 0 : (frame === "browser" ? 44 : 30) * dpr);
/** The window a screenshot is drawn in, [x0, y0, x1, y1] screenshot px: the screenshot and its chrome bar above it. */
export const windowBox = ([W, H], frame = "window", dpr = 1) => [0, -chromeBar(frame, dpr), W, H];

/** Background the frame shows beyond the window on each side, frame px (0: the window reaches that edge). */
export function windowGaps(view, win) {
  const S = FRAME_W / view[2];
  return {
    left: Math.max(0, (win[0] - view[0]) * S), top: Math.max(0, (win[1] - view[1]) * S),
    right: Math.max(0, (view[0] + view[2] - win[2]) * S), bottom: Math.max(0, (view[1] + view[3] - win[3]) * S),
  };
}

/**
 * Grey edges: sides where the frame shows background beside the screenshot's window and that reads as a mistake — a
 * strip narrower than SLIVER_PX, or any background while the window runs past the frame on another side (a screenshot
 * either fills the frame or floats whole in it). @param over the window's overhang past the frame per side (frame px)
 * @returns [{ side, px }]
 */
export function greyEdges(gaps, over = null, edge = TOL.edge) {
  const cut = over ? Object.values(over).some((v) => v > edge) : false;
  return Object.entries(gaps ?? {}).filter(([, g]) => g > edge && (g < SLIVER_PX || cut)).map(([side, px]) => ({ side, px }));
}

/** How far the window runs past the frame on each side, frame px (0: inside or touching). */
export function windowOverhang(view, win) {
  const S = FRAME_W / view[2];
  return {
    left: Math.max(0, (view[0] - win[0]) * S), top: Math.max(0, (view[1] - win[1]) * S),
    right: Math.max(0, (win[2] - view[0] - view[2]) * S), bottom: Math.max(0, (win[3] - view[1] - view[3]) * S),
  };
}

/**
 * Boxes the visible region cuts: they overlap it, are not inside it, and the cutting edge lies inside the screenshot
 * (an edge within `snap` of the screenshot's border is a window edge, not a cut). A box running past the screenshot's
 * edge counts with the part the screenshot shows. A drawn box larger than the view along an axis is a panel the frame
 * looks into: its edges along that axis are outside the frame, not cut by it. `min` = the smallest overlap / overhang
 * that counts (screenshot px), so a box that merely touches an edge is not a cut.
 * @param view [x, y, w, h] screenshot px
 * @returns [{ ...box, edges: ["left"|"right"|"top"|"bottom"] }]
 */
export function cutBoxes(view, boxes, [W, H], { min = 2, snap = min, flush = 0 } = {}) {
  const [vx0, vy0] = view, vx1 = view[0] + view[2], vy1 = view[1] + view[3];
  const out = [];
  for (const b of boxes) {
    const x0 = Math.max(0, b.box[0]), y0 = Math.max(0, b.box[1]), x1 = Math.min(W, b.box[2]), y1 = Math.min(H, b.box[3]);
    if (x1 - x0 < 1 || y1 - y0 < 1) continue;
    if (x1 <= vx0 + min || x0 >= vx1 - min || y1 <= vy0 + min || y0 >= vy1 - min) continue; // not (really) visible
    const box = b.kind === "box";
    const fitsX = !box || x1 - x0 < view[2] - 2 * min, fitsY = !box || y1 - y0 < view[3] - 2 * min;
    // a drawn box (its border, its shadow) also counts as cut when it ends flush with the frame edge
    const past = box ? -flush : min;
    const edges = [];
    if (fitsX && vx0 > snap && x0 < vx0 - past && x1 > vx0 + min) edges.push("left");
    if (fitsX && vx1 < W - snap && x1 > vx1 + past && x0 < vx1 - min) edges.push("right");
    if (fitsY && vy0 > snap && y0 < vy0 - past && y1 > vy0 + min) edges.push("top");
    if (fitsY && vy1 < H - snap && y1 > vy1 + past && y0 < vy1 - min) edges.push("bottom");
    if (edges.length) out.push({ ...b, edges });
  }
  return out;
}

/**
 * Composition of a shot's subject (its cards, list, rebuilt UI, a camera target …): boxes in frame px.
 * @returns { cut: boxes the frame edge cuts, share: area of their union inside the safe area / the safe area,
 *   offX / offY: distance of the union's centre from the frame centre as a share of the frame, union }
 */
export function composition(boxes, { W = 1920, H = 1080, safe = 96, tol = 2 } = {}) {
  const cut = boxes.filter((b) => b.x < -tol || b.y < -tol || b.x + b.w > W + tol || b.y + b.h > H + tol);
  const inside = boxes.map((b) => ({ x0: Math.max(0, b.x), y0: Math.max(0, b.y), x1: Math.min(W, b.x + b.w), y1: Math.min(H, b.y + b.h) })).filter((b) => b.x1 > b.x0 && b.y1 > b.y0);
  if (!inside.length) return { cut, share: 0, offX: 0, offY: 0, union: null };
  const u = inside.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
  const sx0 = Math.max(u.x0, safe), sy0 = Math.max(u.y0, safe), sx1 = Math.min(u.x1, W - safe), sy1 = Math.min(u.y1, H - safe);
  const share = Math.max(0, sx1 - sx0) * Math.max(0, sy1 - sy0) / ((W - 2 * safe) * (H - 2 * safe));
  return { cut, share, offX: Math.abs((u.x0 + u.x1) / 2 - W / 2) / W, offY: Math.abs((u.y0 + u.y1) / 2 - H / 2) / H, union: [u.x0, u.y0, u.x1 - u.x0, u.y1 - u.y0] };
}

/** Share of the frame each foreign block takes (sampled on a grid; parts inside one of the own blocks do not count). */
function neighbourShares(view, blocks, own, [W, H]) {
  const foreign = blocks.filter((b) => !own.includes(b.id));
  if (!foreign.length) return [];
  const mine = blocks.filter((b) => own.includes(b.id));
  const N = 48, M = 27, hits = new Map();
  const at = (b, x, y) => x >= b.box[0] && x <= b.box[2] && y >= b.box[1] && y <= b.box[3];
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const x = view[0] + ((i + 0.5) / N) * view[2], y = view[1] + ((j + 0.5) / M) * view[3];
    if (x < 0 || y < 0 || x > W || y > H || mine.some((b) => at(b, x, y))) continue;
    const f = foreign.find((b) => at(b, x, y));
    if (f) hits.set(f, (hits.get(f) ?? 0) + 1);
  }
  return [...hits].map(([b, n]) => ({ id: b.id, label: b.label, crop: b.crop, share: n / (N * M) })).sort((a, b) => b.share - a.share);
}

/**
 * Everything wrong with one view of a screenshot — validate at a camera key, QA on a rendered frame.
 * @param view [x, y, w, h] the source region the frame shows (screenshot px)
 * @param env { size, boxes: researchBoxes, win: windowBox | null, blocks: researchBlocks, subject: [x0, y0, x1, y1] |
 *   null (what the key frames: its target and what the framing took in with it), own: ids of the subject's blocks,
 *   tol: TOL (judging) | TOL_STRICT (searching) }
 * @returns { S, gaps, grey, lines: text lines cut (one per text), boxes: drawn boxes cut, soft: blocks cut between
 *   lines, neighbours: [{ id, label, crop, share }], neighbourShare, composition: composition() of the subject | null }
 */
export function frameCheck(view, { size, boxes = [], win = null, blocks = [], subject = null, own = [], tol = TOL } = {}) {
  const S = FRAME_W / view[2];
  const cuts = cutBoxes(view, boxes, size, { min: tol.cut / S, snap: tol.snap / S, flush: (tol.flush ?? 0) / S });
  const gaps = win ? windowGaps(view, win) : null;
  const over = win ? windowOverhang(view, win) : null;
  const lines = [...new Map(cuts.filter((c) => c.kind === "line").map((c) => [c.text, c])).values()];
  const out = { S, gaps, over, grey: greyEdges(gaps, over, tol.edge ?? TOL.edge), lines, boxes: cuts.filter((c) => c.kind === "box"), soft: cuts.filter((c) => c.kind === "block"), neighbours: [], neighbourShare: 0, composition: null };
  if (subject) {
    const f = { x: (subject[0] - view[0]) * S, y: (subject[1] - view[1]) * S, w: (subject[2] - subject[0]) * S, h: (subject[3] - subject[1]) * S };
    out.composition = composition([f]);
    if (blocks.length) {
      out.neighbours = neighbourShares(view, blocks, own, size);
      out.neighbourShare = out.neighbours.reduce((n, b) => n + b.share, 0);
    }
  }
  return out;
}

/** Number of errors in a frameCheck: cut text lines, cut drawn boxes, grey edges. */
export const frameErrorCount = (c) => c.lines.length + c.boxes.length + c.grey.length;

const quoteCut = (c) => `"${one(c.text, 32)}" (${c.edges.join("/")})`;
const listCuts = (list) => list.slice(0, 3).map(quoteCut).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
const ROLE_NOUN = { card: "card", image: "image", video: "video", input: "field", button: "button", header: "page header", footer: "page footer" };

/**
 * The messages of a frameCheck, worded the same in validate and QA (they add where and when, and validate a fix).
 * @returns { errors: [], warnings: [] }
 */
export function frameIssues(c, { crop = null } = {}) {
  const errors = [], warnings = [];
  if (c.lines.length) errors.push(`the frame edge cuts text in half: ${listCuts(c.lines)}`);
  if (c.boxes.length) {
    const nouns = [...new Set(c.boxes.map((b) => ROLE_NOUN[b.role] ?? "box"))];
    errors.push(`the frame edge cuts ${nouns.length === 1 ? `a ${nouns[0]}` : "boxes"} in half: ${listCuts(c.boxes)}`);
  }
  if (c.grey.length) {
    const runs = Object.entries(c.over ?? {}).filter(([, v]) => v > 0.5).map(([k]) => k);
    errors.push(`the frame shows background beside the screenshot (${c.grey.map((g) => `${g.side} ${Math.round(g.px)} px`).join(", ")})${runs.length ? ` while the screenshot runs past the frame (${runs.join(", ")})` : ""}: a screenshot fills the frame, or floats whole in it with at least ${SLIVER_PX} px around its window`);
  }
  if (c.neighbourShare >= NEIGHBOUR_MAX) {
    warnings.push(`${Math.round(c.neighbourShare * 100)}% of the frame shows other parts of the page: ${c.neighbours.slice(0, 3).map((n) => `${n.label} (${Math.round(n.share * 100)}%)`).join(", ")} — frame fewer items${crop ? `, or show the section's own crop research:${crop} (it floats on the background)` : ""}`);
  }
  if (c.composition) {
    const k = c.composition;
    if (k.share < SUBJECT_MIN) warnings.push(`the target fills only ${Math.round(k.share * 100)}% of the safe area (< ${SUBJECT_MIN * 100}%): frame a larger group of items, or a closer region`);
    if (k.offX > SUBJECT_OFF.x || k.offY > SUBJECT_OFF.y) warnings.push(`the target sits off-centre (${Math.round(k.offX * 100)}% / ${Math.round(k.offY * 100)}% of the frame from the centre): it is near the screenshot's edge — frame it with its neighbours, or use a screenshot that has it further in`);
  }
  return { errors, warnings };
}

const contains = (v, k, e = 0.5) => k[0] >= v[0] - e && k[1] >= v[1] - e && k[2] <= v[0] + v[2] + e && k[3] <= v[1] + v[3] + e;

/**
 * Place a rect of size w × h centred near (cx, cy): the region its frame shows stays on the screenshot where it fits,
 * a region larger than the window is centred on it, and the rect itself stays inside the screenshot.
 */
function placeRect(cx, cy, w, h, [W, H], win) {
  w = Math.round(Math.min(W, w)); h = Math.round(Math.min(H, h));
  const view0 = visibleRegion([0, 0, w, h]);
  const fitsX = view0[2] <= W + 1e-6, fitsY = view0[3] <= H + 1e-6;
  cx = fitsX ? Math.min(Math.max(cx, view0[2] / 2), W - view0[2] / 2) : (win[0] + win[2]) / 2;
  cy = fitsY ? Math.min(Math.max(cy, view0[3] / 2), H - view0[3] / 2) : (win[1] + win[3]) / 2;
  const r = keepInside([Math.round(cx - w / 2), Math.round(cy - h / 2), w, h], [W, H]);
  // rounding to whole pixels may push a region that fits half a pixel past the screenshot's edge: nudge it back
  const v = visibleRegion(r);
  if (fitsX) { if (v[0] < 0) r[0] += Math.ceil(-v[0]); else if (v[0] + v[2] > W) r[0] -= Math.ceil(v[0] + v[2] - W); }
  if (fitsY) { if (v[1] < 0) r[1] += Math.ceil(-v[1]); else if (v[1] + v[3] > H) r[1] -= Math.ceil(v[1] + v[3] - H); }
  return keepInside(r, [W, H]);
}

const SCALES = [1, 0.99, 0.97, 0.95, 0.9, 0.85, ...Array.from({ length: 12 }, (_, i) => +(1.05 + i * 0.05).toFixed(2)), ...Array.from({ length: 14 }, (_, i) => +(1.7 + i * 0.1).toFixed(2))];
const MOVES = Array.from({ length: 31 }, (_, i) => +((i - 15) * 0.02).toFixed(2));

/**
 * The camera rect nearest to `rect` whose frame has no error (no text line or drawn box cut at an edge, no strip of
 * background beside the window), keeping `keep` ([x0, y0, x1, y1] screenshot px) in view. Tries the rect shrunk a
 * little (a region a little larger than the screenshot then fills the frame), grown up to 3× and moved; the candidate
 * that fills the screenshot exactly, and the one whose window floats with SLIVER_PX around it, are tried too. The
 * rounded rect is judged at TOL — what QA reports on the rendered frame — and, as a strong preference, at TOL_STRICT,
 * so a suggested rect keeps a margin against measurement noise wherever one exists.
 * @param env { size, boxes, win }
 * @returns { rect, check: frameCheck of the result at TOL, pulled: drawn boxes the given rect cut that this one shows whole }
 */
export function fixRect(rect, env, keep = null) {
  const [W, H] = env.size;
  const win = env.win ?? [0, 0, W, H];
  const S0 = fitScale(rect), [cx0, cy0] = rectCentre(rect), view0 = visibleRegion(rect);
  // judged at TOL (what QA reports) and, as a preference, at TOL_STRICT (a margin against measurement noise)
  const check = (v, tol) => frameCheck(v, { size: env.size, boxes: env.boxes, win: env.win, tol });
  const judge = (r) => {
    const v = visibleRegion(r), c = check(v, TOL);
    return { c, strict: frameErrorCount(c) ? Infinity : frameErrorCount(check(v, TOL_STRICT)) };
  };
  // cost: errors first, then the strict margin, cut blocks, and how far the framing moved from the one asked for
  const cost = (r, j) => {
    const f = S0 / fitScale(r), [cx, cy] = rectCentre(r);
    const d = Math.abs(cx - cx0) / view0[2] + Math.abs(cy - cy0) / view0[3];
    return frameErrorCount(j.c) * 100 + (Number.isFinite(j.strict) ? j.strict : 0) + j.c.soft.length * 0.25 + (f >= 1 ? (f - 1) * 0.2 : (1 - f) * 0.4) + d * 0.02;
  };
  const clean = (b) => !frameErrorCount(b.j.c) && !b.j.strict && !b.j.c.soft.length;
  const seen = new Map();
  const evaluate = (r) => {
    const key = r.join(",");
    if (seen.has(key)) return seen.get(key);
    const out = keep && !contains(visibleRegion(r), keep) ? null : (() => { const j = judge(r); return { rect: r, j, cost: cost(r, j) }; })();
    seen.set(key, out);
    return out;
  };
  const base = { rect, j: judge(rect) };
  base.cost = cost(rect, base.j);
  let best = base;
  const take = (b) => { if (b && b.cost < best.cost - 1e-9) best = b; return b; };
  if (!clean(best)) {
    // exact sizes: the region as wide (or as tall) as the screenshot, and the window floating with SLIVER_PX around it
    const exact = [FRAME_W / W, FRAME_H / H, (FRAME_W - 2 * SLIVER_PX - 8) / (win[2] - win[0]), (FRAME_H - 2 * SLIVER_PX - 8) / (win[3] - win[1])].map((S) => S0 / S);
    const scales = [...new Set([...SCALES, ...exact.filter((f) => f > 0.8 && f < 3).map((f) => +f.toFixed(4))])];
    // every candidate with the least it can cost (growth + move), cheapest first: the first clean one ends the search
    const cands = [];
    for (const f of scales) for (const dy of MOVES) for (const dx of MOVES) cands.push({ f, dx, dy, lb: (f >= 1 ? (f - 1) * 0.2 : (1 - f) * 0.4) + (Math.abs(dx) + Math.abs(dy)) * 0.02 });
    cands.sort((a, b) => a.lb - b.lb);
    for (const { f, dx, dy, lb } of cands) {
      if (lb >= best.cost) break;
      const w = Math.min(W, rect[2] * f), h = Math.min(H, rect[3] * f);
      const v0 = visibleRegion([0, 0, w, h]);
      take(evaluate(placeRect(cx0 + dx * v0[2], cy0 + dy * v0[3], w, h, env.size, win)));
    }
  }
  // then, from the best few: move (or resize, anchored on the opposite edge) so a cutting edge falls just outside the
  // box it cuts — past it (the box is in) or before it (the box is out) — while that improves the framing
  const aspect = rect[2] / rect[3];
  const rectFor = (cx, cy, S) => {
    let w = aspect >= FIT_W / FIT_H ? FIT_W / S : (FIT_H / S) * aspect;
    let h = w / aspect;
    w = Math.min(W, w); h = Math.min(H, h);
    return placeRect(cx, cy, w, h, env.size, win);
  };
  const refine = (start) => {
    let cur = start;
    for (let it = 0; it < 12 && !clean(cur); it++) {
      const v = visibleRegion(cur.rect), S = FRAME_W / v[2], m = 3 / S;
      const [cx, cy] = rectCentre(cur.rect);
      const c = frameErrorCount(cur.j.c) ? cur.j.c : check(v, TOL_STRICT);
      const cuts = [...c.lines, ...c.boxes, ...(frameErrorCount(cur.j.c) ? [] : cur.j.c.soft)];
      let next = cur;
      const try1 = (r) => { const b = evaluate(r); if (b && b.cost < next.cost - 1e-9) next = b; };
      for (const b of cuts) {
        const [x0, y0, x1, y1] = [Math.max(0, b.box[0]), Math.max(0, b.box[1]), Math.min(W, b.box[2]), Math.min(H, b.box[3])];
        for (const e of b.edges) {
          const vert = e === "top" || e === "bottom";
          for (const to of vert ? [y0 - m, y1 + m] : [x0 - m, x1 + m]) {
            if (e === "bottom") { try1(rectFor(cx, cy + to - (v[1] + v[3]), S)); if (to - v[1] > 60) try1(rectFor(cx, v[1] + (to - v[1]) / 2, FRAME_H / (to - v[1]))); }
            if (e === "top") { try1(rectFor(cx, cy + to - v[1], S)); if (v[1] + v[3] - to > 60) try1(rectFor(cx, (to + v[1] + v[3]) / 2, FRAME_H / (v[1] + v[3] - to))); }
            if (e === "right") { try1(rectFor(cx + to - (v[0] + v[2]), cy, S)); if (to - v[0] > 60) try1(rectFor(v[0] + (to - v[0]) / 2, cy, FRAME_W / (to - v[0]))); }
            if (e === "left") { try1(rectFor(cx + to - v[0], cy, S)); if (v[0] + v[2] - to > 60) try1(rectFor((to + v[0] + v[2]) / 2, cy, FRAME_W / (v[0] + v[2] - to))); }
          }
        }
      }
      if (next === cur) break;
      cur = next;
    }
    return cur;
  };
  if (!clean(best)) {
    const seeds = [...seen.values()].filter(Boolean).sort((a, b) => a.cost - b.cost).slice(0, 12);
    for (const s of [base, ...seeds]) { take(refine(s)); if (clean(best)) break; }
  }
  const v = visibleRegion(best.rect);
  const pulled = base.j.c.boxes.filter((b) => contains(v, b.box, 0.5));
  return { rect: best.rect, check: best.j.c, pulled };
}

/**
 * The camera rect closest to `rect` whose frame cuts no text (kept for callers that only know boxes and size):
 * fixRect without a window.
 * @returns { rect, cuts } — cuts: text lines the best rect still cuts
 */
export function uncutRect(rect, boxes, size, keep = null) {
  const r = fixRect(rect, { size, boxes, win: null }, keep);
  return { rect: r.rect, cuts: r.check.lines };
}

/**
 * Camera rect for research items on a screenshot.
 * @param ids   one id or a list (their union is framed)
 * @param shot  { size:[w,h], dpr, offset:[x,y], page, frame } of the screenshot (research index entry + the shot's frame)
 * @returns { rect, errors[], cuts[], check, union, items, subject } — rect in screenshot px: union + pad (CSS px × dpr), grown
 *   so the scale stays ≤ 2 (clipped to the screenshot's size), moved so the region the frame shows stays on the
 *   screenshot where it fits, then fitted by fixRect: no line of text or drawn box cut at an edge, no strip of
 *   background beside the screenshot. cuts: what no nearby framing could avoid; check: frameCheck of the rect (TOL);
 *   union: the items' box; items: the part of it the screenshot shows (the page blocks they belong to are the key's own);
 *   subject: that and the boxes the framing took in whole (what the composition judges).
 */
export function targetRect(ix, ids, shot, { pad = 24, maxScale = MAX_TARGET_SCALE, noAdjust = false } = {}) {
  const list = [ids].flat();
  const errors = [];
  let box = null;
  for (const id of list) {
    const why = itemOnShot(ix, id, shot);
    if (why) { errors.push(why); continue; }
    const r = cssToPx(researchItem(ix, id).rect_css, shot);
    // box = [left, top, right, bottom] of the union so far
    box = box ? [Math.min(box[0], r[0]), Math.min(box[1], r[1]), Math.max(box[2], r[0] + r[2]), Math.max(box[3], r[1] + r[3])] : [r[0], r[1], r[0] + r[2], r[1] + r[3]];
  }
  if (!box) return { rect: null, errors };
  const p = pad * (shot.dpr ?? 1);
  const [W, H] = shot.size;
  // the union as the screenshot shows it (a target running past the screenshot's edge is framed by its visible part)
  const vis = [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(W, box[2]), Math.min(H, box[3])];
  const [x0, y0, x1, y1] = [vis[0] - p, vis[1] - p, vis[2] + p, vis[3] + p];
  // never zoom past maxScale: grow around the centre to at least FIT_W/maxScale × FIT_H/maxScale; never larger
  // than the screenshot
  const w = Math.min(W, Math.max(x1 - x0, FIT_W / maxScale)), h = Math.min(H, Math.max(y1 - y0, FIT_H / maxScale));
  const win = windowBox(shot.size, shot.frame, shot.dpr);
  const rect = placeRect((x0 + x1) / 2, (y0 + y1) / 2, w, h, shot.size, win);
  const env = { size: shot.size, boxes: researchBoxes(ix, shot), win };
  if (noAdjust) return { rect, errors, cuts: [], union: box, subject: vis };
  const fixed = fixRect(rect, env, vis);
  const subject = fixed.pulled.reduce((u, b) => [Math.min(u[0], Math.max(0, b.box[0])), Math.min(u[1], Math.max(0, b.box[1])), Math.max(u[2], Math.min(W, b.box[2])), Math.max(u[3], Math.min(H, b.box[3]))], vis);
  return { rect: fixed.rect, errors, cuts: [...fixed.check.lines, ...fixed.check.boxes], check: fixed.check, union: box, items: vis, subject };
}

/** Move a rect inside [0, 0, W, H] without shrinking it (clip only when it is larger than the area). */
export function keepInside([x, y, w, h], [W, H]) {
  if (w >= W) { x = 0; w = W; } else x = Math.min(Math.max(0, x), W - w);
  if (h >= H) { y = 0; h = H; } else y = Math.min(Math.max(0, y), H - h);
  return [x, y, w, h];
}

// ---------------------------------------------------------------- montage
/** Minimum travel (canvas px) of a pan; an image with less room along the pan axis is zoomed a little more. */
export const PAN_MIN = 160, PAN_MAX = 700;
/**
 * Pan speed limit, canvas px per second on average (sine.inOut peaks at ~1.6× that): above it a screenshot's text
 * smears. A pan over a very tall or wide image therefore shows a window of it, never the whole thing in 3 seconds.
 */
export const PAN_SPEED = 150;
/** Without known content edges a pan_right travels at most this far (text near an image's left edge stays in). */
export const PAN_RIGHT_BLIND = 96;
/** A pan that may not travel this far (content edges would leave the frame) becomes a slow push instead. */
export const PAN_RIGHT_MIN = 24;

/**
 * Placement of a montage image so that it covers the 1920×1080 frame for the whole move.
 * @param dim { w, h } image size; camera push_in | pan_down | pan_right | still
 * @param opts.seconds how long the item is on screen (caps the pan at PAN_SPEED)
 * @param opts.body    [x0, y0, x1, y1] image px of the content that must stay in frame during a pan_right (e.g. the
 *                     text of a research screenshot); unknown → the pan travels at most PAN_RIGHT_BLIND
 * @returns { w, h, x0, y0, prop: "x"|"y"|"scale"|null, from, to, camera, want, limitedBy? } — the image box (canvas
 *   px), its move, the camera actually used (a pan_right that cannot move becomes "push_slow"), the travel the speed
 *   limit alone would allow and what limited it further
 */
export function montageFit(dim, camera = "push_in", { seconds = null, body = null } = {}) {
  const cover = Math.max(FRAME_W / dim.w, FRAME_H / dim.h);
  const want = Math.min(PAN_MAX, seconds ? PAN_SPEED * seconds : PAN_MAX);
  const room = Math.min(PAN_MIN, want);
  let s = cover;
  if (camera === "pan_right") s = Math.max(cover, (FRAME_W + room) / dim.w);
  if (camera === "pan_down") s = Math.max(cover, (FRAME_H + room) / dim.h);
  const w = dim.w * s, h = dim.h * s;
  const slowPush = (limitedBy) => ({ w: dim.w * cover, h: dim.h * cover, x0: (FRAME_W - dim.w * cover) / 2, y0: (FRAME_H - dim.h * cover) / 2, prop: "scale", from: 1, to: 1.06, camera: "push_slow", want, limitedBy });
  if (camera === "pan_right") {
    // image left edge x moves from xa to xa − travel; the frame stays covered (xa ≤ 0, end ≥ FRAME_W − w) and, with a
    // known content box, its left and right edges stay in frame (end + left ≥ 0, xa + right ≤ FRAME_W)
    let xaMax = 0, xbMin = FRAME_W - w, limitedBy = null;
    if (body) {
      xaMax = Math.min(xaMax, FRAME_W - body[2] * s);
      xbMin = Math.max(xbMin, -body[0] * s);
    }
    let travel = Math.min(want, Math.max(0, xaMax - xbMin));
    if (body && travel < Math.min(want, w - FRAME_W) - 0.5) limitedBy = "content";
    if (!body && travel > PAN_RIGHT_BLIND) { travel = PAN_RIGHT_BLIND; limitedBy = "unknown content"; }
    if (travel < PAN_RIGHT_MIN) return slowPush(limitedBy ?? "content");
    // known content: centre the move in the room it has; unknown: start flush left (left-aligned layouts are common)
    const xa = body ? Math.min(xaMax, xbMin + travel + (xaMax - xbMin - travel) / 2) : xaMax;
    return { w, h, x0: xa, y0: (FRAME_H - h) / 2, prop: "x", from: 0, to: -travel, camera, want, limitedBy };
  }
  if (camera === "pan_down") {
    const travel = Math.min(h - FRAME_H, want);
    return { w, h, x0: (FRAME_W - w) / 2, y0: 0, prop: "y", from: 0, to: -travel, camera, want, limitedBy: h - FRAME_H > want + 0.5 ? "speed" : null };
  }
  if (camera === "push_in") return { w, h, x0: (FRAME_W - w) / 2, y0: (FRAME_H - h) / 2, prop: "scale", from: 1, to: 1.12, camera, want };
  return { w, h, x0: (FRAME_W - w) / 2, y0: (FRAME_H - h) / 2, prop: null, from: 0, to: 0, camera, want };
}

/** Content box of a research screenshot for montage pans: the union of its text boxes, screenshot px (null: unknown). */
export function screenshotBody(ix, shot) {
  const boxes = shot ? researchBoxes(ix, shot).filter((b) => b.line) : [];
  if (!boxes.length) return null;
  const [W, H] = shot.size;
  return boxes.reduce((a, b) => [Math.min(a[0], Math.max(0, b.box[0])), Math.min(a[1], Math.max(0, b.box[1])), Math.max(a[2], Math.min(W, b.box[2])), Math.max(a[3], Math.min(H, b.box[3]))], [Infinity, Infinity, -Infinity, -Infinity]);
}

/** Uncovered frame px on each side at the start and the end of the move (all zero = the frame is always covered). */
export function montageGaps(fit) {
  const at = (v) => {
    let { x0, y0, w, h } = fit;
    if (fit.prop === "x") x0 += v;
    if (fit.prop === "y") y0 += v;
    if (fit.prop === "scale") { const cx = x0 + w / 2, cy = y0 + h / 2; w *= v; h *= v; x0 = cx - w / 2; y0 = cy - h / 2; }
    return { left: Math.max(0, x0), top: Math.max(0, y0), right: Math.max(0, FRAME_W - (x0 + w)), bottom: Math.max(0, FRAME_H - (y0 + h)) };
  };
  return fit.prop ? [at(fit.from), at(fit.to)] : [at(0)];
}
