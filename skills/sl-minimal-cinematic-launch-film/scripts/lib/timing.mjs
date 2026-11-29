// Beat → second → frame timing. Pure functions, unit-tested.

export const FPS = 30;
export const COLD_OPEN_MIN_S = 1.6;
export const CROSSFADE_FRAMES = 6;
export const PHRASE_BEATS = 8;
export const MAX_END_CARD_EXTEND = 7;

/** Cut rule: a cut lands on the first frame at or after the beat (0–1 frame late). */
export const frameAtOrAfter = (t, fps = FPS) => Math.ceil(t * fps - 1e-6);

/** Frame index → seconds at full precision (never rounded to 3 decimals). */
export const frameToSeconds = (frame, fps = FPS) => frame / fps;

/** Virtual grid for films without music: beats[i] = i·60/bpm. */
export function virtualGrid(bpm, count) {
  const period = 60 / bpm;
  return Array.from({ length: count }, (_, i) => i * period);
}

/** music.beat_offset = 0.5 shifts every beat by half a beat (manual phase fix). */
export function applyBeatOffset(beats, offset = 0) {
  if (!offset) return beats.slice();
  const out = [];
  for (let i = 0; i < beats.length; i++) {
    const next = i + 1 < beats.length ? beats[i + 1] : beats[i] + (beats[i] - beats[i - 1]);
    out.push(beats[i] + offset * (next - beats[i]));
  }
  return out;
}

/**
 * Time of fractional beat index x, interpolated between the actual neighbouring beats
 * (at_beat follows the real beat positions). Extrapolates past either end with the
 * edge interval.
 */
export function beatTime(beats, x) {
  const n = beats.length;
  if (n < 2) throw new Error("need at least 2 beats");
  if (x <= 0) return beats[0] + x * (beats[1] - beats[0]);
  if (x >= n - 1) return beats[n - 1] + (x - (n - 1)) * (beats[n - 1] - beats[n - 2]);
  const i = Math.floor(x);
  return beats[i] + (x - i) * (beats[i + 1] - beats[i]);
}

/** Index of the first beat at or after `minS` seconds (the cold open ends there). */
export function coldOpenEndIndex(beats, minS = COLD_OPEN_MIN_S) {
  const i = beats.findIndex((t) => t >= minS - 1e-9);
  if (i < 0) throw new Error(`no beat at or after ${minS}s`);
  return i;
}

/**
 * music.phrase_align default: on when the film has music (user / generated), off without music. A silent film has no
 * phrase to land on, so lengthening its end card would only add a frozen frame.
 */
export const phraseAlignOn = (music) => music?.phrase_align ?? (music?.source != null && music.source !== "none");

/** Number of extra end-card beats (0..7) that put the film end on an 8-beat phrase boundary. */
export function phraseExtension(endBeatIndex, downbeatPhase = 0) {
  const r = (((endBeatIndex - downbeatPhase) % PHRASE_BEATS) + PHRASE_BEATS) % PHRASE_BEATS;
  return r === 0 ? 0 : PHRASE_BEATS - r;
}

/**
 * Plan every shot's frames.
 * @param shots storyboard.shots (cold_open first, beats omitted for it)
 * @param grid { beats:number[], downbeat_phase?:number, music_duration?:number }
 * @returns { a, endBeat, totalFrames, endCardExtension, shots:[{id,type,beatStart,beats,startFrame,endFrame,visibleStartFrame}] }
 */
export function planTimeline(shots, grid, { fps = FPS, alignPhrase = true } = {}) {
  const { beats } = grid;
  const a = coldOpenEndIndex(beats);
  const counted = shots.map((s) => (s.type === "cold_open" ? 0 : s.beats));
  let total = counted.reduce((x, y) => x + y, 0);
  // phrase alignment: nudge the end card by −3…+7 beats (never below 12) so the
  // film ends on an 8-beat phrase; skipped with a warning when the music cannot hold the result.
  let ext = 0;
  const warnings = [];
  const last = shots.length - 1;
  if (alignPhrase && shots[last]?.type === "end_card") {
    const fits = (d) => counted[last] + d >= 12 && a + total + d <= beats.length - 1
      && (grid.music_duration == null || Math.ceil(beats[a + total + d] * fps - 1e-6) / fps <= grid.music_duration + 1e-6);
    const cands = [];
    for (let d = -3; d <= MAX_END_CARD_EXTEND; d++) if (phraseExtension(a + total + d, grid.downbeat_phase ?? 0) === 0 && fits(d)) cands.push(d);
    if (cands.length) {
      ext = cands.sort((x, y) => Math.abs(x) - Math.abs(y) || y - x)[0];
      counted[last] += ext;
      total += ext;
    } else warnings.push("phrase alignment skipped: no −3…+7 end-card change fits the music");
  }
  const endBeat = a + total;
  if (endBeat > beats.length - 1) {
    throw new Error(`beat grid too short: film needs beat #${endBeat}, grid has ${beats.length} beats`);
  }
  const out = [];
  let b = a;
  for (let k = 0; k < shots.length; k++) {
    const s = shots[k];
    const isCold = s.type === "cold_open";
    const beatStart = isCold ? 0 : b;
    const beatEnd = isCold ? a : b + counted[k];
    const startFrame = isCold ? 0 : frameAtOrAfter(beats[beatStart], fps);
    const endFrame = frameAtOrAfter(beats[beatEnd], fps);
    const xfade = !isCold && k > 0 && s.transition_in === "crossfade";
    out.push({
      id: s.id, type: s.type, index: k, beatStart, beats: beatEnd - beatStart,
      startFrame, endFrame, visibleStartFrame: xfade ? Math.max(0, startFrame - CROSSFADE_FRAMES) : startFrame,
      transition_in: isCold ? "cut" : s.transition_in ?? "cut",
    });
    if (!isCold) b = beatEnd;
  }
  const totalFrames = out[out.length - 1].endFrame;
  if (grid.music_duration != null && totalFrames / fps > grid.music_duration + 1e-6) {
    throw new Error(`music too short: film is ${(totalFrames / fps).toFixed(2)}s, music is ${grid.music_duration.toFixed(2)}s`);
  }
  return { a, endBeat, totalFrames, endCardExtension: ext, shots: out, warnings };
}

/** Seconds for a shot-relative fractional beat (`at_beat`), not rounded to frames. */
export const shotBeatTime = (beats, shot, atBeat) => beatTime(beats, shot.beatStart + atBeat);

/** Rough duration estimate for validate --stage plan. */
export function estimateSeconds(shots, bpm) {
  const total = shots.reduce((x, s) => x + (s.type === "cold_open" ? 0 : s.beats ?? 0), 0);
  const period = 60 / bpm;
  const a = Math.ceil(COLD_OPEN_MIN_S / period - 1e-9);
  return (a + total) * period;
}
