// Beat tracking. Pure JS, no dependencies; unit-tested on synthetic click tracks.
//   onset envelope (log spectral flux, frame time = window centre) → tempo (autocorrelation with a
//   log-Gaussian prior + parabolic interpolation) → Ellis 2007 dynamic-programming beat tracker →
//   sub-frame refinement → linear-regression BPM, phase-ambiguity ratio, bar phase (low-frequency
//   hits + harmonic change, after HyperFrames' audioRhythm barStartEvidence/barPhase idea, Apache-2.0).

export const SR = 22050, NFFT = 2048, HOP = 512;
// Spectral-flux onsets peak before the physical attack (the Hann window's rising edge and the log
// compression both react early). Measured on synthetic clicks; added back to every beat.
export const ONSET_LATENCY_S = 0.027;

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Magnitude spectrogram frames (NFFT/2+1 bins each). */
export function spectrogram(x) {
  const win = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / NFFT));
  const nFrames = Math.max(0, Math.floor((x.length - NFFT) / HOP) + 1);
  const bins = NFFT / 2 + 1;
  const mags = new Array(nFrames);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let f = 0; f < nFrames; f++) {
    const off = f * HOP;
    for (let i = 0; i < NFFT; i++) { re[i] = x[off + i] * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    const m = new Float32Array(bins);
    for (let k = 0; k < bins; k++) m[k] = Math.hypot(re[k], im[k]);
    mags[f] = m;
  }
  return mags;
}

export const frameTime = (i) => (i * HOP + NFFT / 2) / SR;

function normalise(env) {
  const n = env.length, out = new Float64Array(n), W = 16;
  let acc = 0;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + env[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - W / 2), b = Math.min(n, i + W / 2);
    out[i] = Math.max(0, env[i] - (pre[b] - pre[a]) / (b - a));
    acc += out[i] * out[i];
  }
  const sd = Math.sqrt(acc / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i] /= sd;
  return out;
}

/** Onset envelopes: full band plus <150 Hz, 150–2000 Hz, >2000 Hz. */
export function onsetEnvelopes(mags) {
  const bins = NFFT / 2 + 1, hz = SR / NFFT;
  const b150 = Math.round(150 / hz), b2k = Math.round(2000 / hz);
  const n = mags.length;
  const full = new Float64Array(n), low = new Float64Array(n), mid = new Float64Array(n), high = new Float64Array(n);
  let prev = null;
  for (let f = 0; f < n; f++) {
    const cur = new Float64Array(bins);
    for (let k = 0; k < bins; k++) cur[k] = Math.log1p(1000 * mags[f][k]);
    if (prev) {
      for (let k = 0; k < bins; k++) {
        const d = cur[k] - prev[k];
        if (d > 0) { full[f] += d; if (k < b150) low[f] += d; else if (k < b2k) mid[f] += d; else high[f] += d; }
      }
    }
    prev = cur;
  }
  return { full: normalise(full), low: normalise(low), mid: normalise(mid), high: normalise(high) };
}

const FR = SR / HOP; // envelope frames per second

/** Tempo period in frames (fractional), from autocorrelation with a log-Gaussian prior at 120 BPM. */
export function estimatePeriod(envRaw, { bpmHint } = {}) {
  // light Gaussian smoothing (σ = 2 frames ≈ 46 ms) so swung or slightly loose beats still correlate
  const g = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((k) => Math.exp(-(k * k) / 8));
  const gs = g.reduce((a, b) => a + b, 0);
  const env = envRaw.map((_, i) => g.reduce((acc, w, j) => acc + w * (envRaw[i + j - 6] ?? 0), 0) / gs);
  const minLag = Math.floor((60 / 180) * FR), maxLag = Math.ceil((60 / 70) * FR);
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    ac[lag] = s / (env.length - lag);
  }
  let best = minLag, bestV = -Infinity;
  const score = (lag) => ac[lag] * Math.exp(-0.5 * (Math.log2((60 * FR) / lag / 120) / 0.9) ** 2);
  for (let lag = minLag; lag <= maxLag; lag++) { const v = score(lag); if (v > bestV) { bestV = v; best = lag; } }
  const y0 = ac[best - 1], y1 = ac[best], y2 = ac[best + 1];
  const den = y0 - 2 * y1 + y2;
  let period = best + (den !== 0 ? (0.5 * (y0 - y2)) / den : 0);
  if (bpmHint) {
    const bpm = (60 * FR) / period;
    const cands = [bpm / 2, bpm, 2 * bpm, (2 * bpm) / 3, (3 * bpm) / 2];
    const pick = cands.reduce((a, b) => (Math.abs(b - bpmHint) < Math.abs(a - bpmHint) ? b : a));
    period = (60 * FR) / pick;
  }
  return period;
}

/** Ellis (2007) dynamic programming beat tracker. Returns beat frame indices. */
export function dpBeats(env, period, tightness = 100) {
  const n = env.length;
  const score = new Float64Array(n), back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2), hi = Math.round(2 * period);
  for (let i = 0; i < n; i++) {
    let best = 0, arg = -1;
    for (let j = i - hi; j <= i - lo; j++) {
      if (j < 0) continue;
      const v = score[j] - tightness * Math.log((i - j) / period) ** 2;
      if (arg < 0 || v > best) { best = v; arg = j; }
    }
    score[i] = env[i] + (arg >= 0 ? Math.max(0, best) : 0);
    back[i] = arg >= 0 && best > 0 ? arg : -1;
  }
  // end: the best-scoring frame within the last period
  let end = n - 1, ev = -Infinity;
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) if (score[i] > ev) { ev = score[i]; end = i; }
  const beats = [];
  for (let i = end; i >= 0; i = back[i]) beats.push(i);
  return beats.reverse();
}

/** Refine a beat frame to sub-frame precision (parabola through the local envelope peak). */
function refine(env, i) {
  let k = i;
  if (env[k + 1] > env[k] && k + 1 < env.length) k++;
  else if (k > 0 && env[k - 1] > env[k]) k--;
  if (k <= 0 || k >= env.length - 1) return k;
  const y0 = env[k - 1], y1 = env[k], y2 = env[k + 1], den = y0 - 2 * y1 + y2;
  return k + (den < 0 ? (0.5 * (y0 - y2)) / den : 0);
}

function linreg(ys) {
  const n = ys.length, mx = (n - 1) / 2;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  ys.forEach((y, i) => { sxy += (i - mx) * (y - my); sxx += (i - mx) ** 2; });
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

/** Pitch-class (chroma) vector per beat interval from the magnitude spectrogram. */
function beatChroma(mags, beatFrames) {
  const hz = SR / NFFT, bins = NFFT / 2 + 1;
  const pc = new Int8Array(bins).fill(-1);
  for (let k = 1; k < bins; k++) { const f = k * hz; if (f >= 60 && f <= 5000) pc[k] = ((Math.round(12 * Math.log2(f / 440)) % 12) + 12) % 12; }
  return beatFrames.map((b, i) => {
    const e = i + 1 < beatFrames.length ? beatFrames[i + 1] : Math.min(mags.length, b + 20);
    const v = new Float64Array(12);
    for (let f = Math.floor(b); f < Math.floor(e) && f < mags.length; f++) for (let k = 1; k < bins; k++) if (pc[k] >= 0) v[pc[k]] += mags[f][k];
    return v;
  });
}
const cosDist = (a, b) => {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < 12; i++) { d += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? 1 - d / Math.sqrt(na * nb) : 0;
};
const zs = (v) => { const m = v.reduce((a, b) => a + b, 0) / v.length; const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; return v.map((x) => (x - m) / s); };
const sumVec = (vs) => vs.reduce((acc, v) => acc.map((x, i) => x + v[i]), new Float64Array(12));

/** Bar phase: which beat index (mod meter) starts the bar. */
export function barPhase(env, mags, beatFrames) {
  const low = beatFrames.map((f) => env.low[Math.round(f)] ?? 0);
  const chroma = beatChroma(mags, beatFrames);
  const ch1 = chroma.map((c, i) => (i > 0 ? cosDist(chroma[i - 1], c) : 0));
  const ch2 = chroma.map((c, i) => (i > 1 && i + 1 < chroma.length ? cosDist(sumVec([chroma[i - 2], chroma[i - 1]]), sumVec([c, chroma[i + 1]])) : 0));
  const ev = zs(low).map((v, i) => v + zs(ch1)[i] + zs(ch2)[i]);
  let best = { meter: 4, phase: 0, score: -Infinity };
  for (const [meter, penalty] of [[4, 1], [3, 0.7]]) {
    for (let ph = 0; ph < meter; ph++) {
      let on = 0, no = 0, off = 0, nf = 0;
      ev.forEach((v, i) => { if (i % meter === ph) { on += v; no++; } else { off += v; nf++; } });
      const s = (on / Math.max(1, no) - off / Math.max(1, nf)) * penalty;
      if (s > best.score) best = { meter, phase: ph, score: s };
    }
  }
  return best;
}

/**
 * Full analysis of a mono 22.05 kHz signal.
 * @returns { bpm, beats[], downbeat_phase, meter, phase_ratio, ibi_std_ms, duration, warnings[] }
 */
export function analyse(x, { bpmHint } = {}) {
  const mags = spectrogram(x);
  const env = onsetEnvelopes(mags);
  const period = estimatePeriod(env.full, { bpmHint });
  const frames = dpBeats(env.full, period);
  const refined = frames.map((f) => refine(env.full, f));
  const beats = refined.map((f) => frameTime(f) + ONSET_LATENCY_S);
  const { slope } = linreg(beats);
  const ibis = beats.slice(1).map((t, i) => t - beats[i]);
  const mIbi = ibis.reduce((a, b) => a + b, 0) / ibis.length;
  const ibiStd = Math.sqrt(ibis.reduce((a, b) => a + (b - mIbi) ** 2, 0) / ibis.length) * 1000;
  // phase ambiguity: mean of the envelope maximum within ±35 ms of each beat, divided by
  // the same at each half-beat. Low values mean the off-beat is as strong as the beat.
  const win = Math.max(1, Math.round(0.035 * FR));
  const peak = (c) => { let m = 0; for (let k = Math.round(c) - win; k <= Math.round(c) + win; k++) m = Math.max(m, env.full[k] ?? 0); return m; };
  let on = 0, half = 0;
  for (let i = 0; i + 1 < refined.length; i++) { on += peak(refined[i]); half += peak((refined[i] + refined[i + 1]) / 2); }
  const phaseRatio = half > 0 ? on / half : 99;
  const bar = barPhase(env, mags, refined);
  const warnings = [];
  if (ibiStd > 25) warnings.push(`unsteady tempo: ibi_std ${ibiStd.toFixed(1)} ms > 25 ms — not ideal for cutting on the beat`);
  if (phaseRatio < 1.3) warnings.push(`phase may be ambiguous (ratio ${phaseRatio.toFixed(2)} < 1.3): listen to the first 10 s of cuts; set music.beat_offset 0.5 if they land off-beat`);
  return {
    bpm: 60 / slope, beats, downbeat_phase: bar.phase, meter: bar.meter,
    phase_ratio: phaseRatio, ibi_std_ms: ibiStd, duration: x.length / SR, warnings,
  };
}
