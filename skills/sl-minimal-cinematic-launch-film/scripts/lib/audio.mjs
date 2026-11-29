// Audio helpers: decode to Float32 for analysis, and the build-time music preprocessing
// trim to the film length, 2 s fade-out, two-pass loudnorm to −16 LUFS /
// −1.5 dBTP, 48 kHz FLAC with a −54 dBFS 20 Hz floor (ffmpeg 9.0.2 misprobes near-silent WAV as
// mpegts, which breaks HyperFrames' audio mix).
import { execFileSync, spawnSync } from "node:child_process";

export function decodeMono(path, sr = 22050) {
  const buf = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ac", "1", "-ar", String(sr), "-f", "f32le", "-"], { maxBuffer: 1 << 30 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
}

function loudnormMeasure(input, filterPrefix) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", input, "-af", `${filterPrefix}loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 });
  const m = /\{[\s\S]*?"input_i"[\s\S]*?\}/.exec(r.stderr);
  if (!m) throw new Error(`loudnorm measure failed: ${r.stderr.slice(-400)}`);
  return JSON.parse(m[0]);
}

/**
 * @param input music file
 * @param out output .flac
 * @param seconds film length (exact: totalFrames / fps)
 */
export function preprocessMusic(input, out, seconds, { fade = 2 } = {}) {
  const t = seconds.toFixed(6);
  const pre = `atrim=0:${t},asetpts=N/SR/TB,afade=t=out:st=${Math.max(0, seconds - fade).toFixed(6)}:d=${fade},`;
  // a gentle look-ahead limiter first, so peaky material (clicks, transients) can reach −16 LUFS
  // under the −1.5 dBTP ceiling in loudnorm's linear mode instead of falling short
  const limit = "alimiter=limit=0.35:attack=2:release=60:level=disabled,";
  const m0 = loudnormMeasure(input, pre);
  const needsLimit = +m0.input_tp - +m0.input_i > 14.5;
  const pre2 = needsLimit ? pre + limit : pre;
  const m = needsLimit ? loudnormMeasure(input, pre2) : m0;
  const ln = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const graph = `[0:a]${pre2}${ln},aresample=48000,aformat=channel_layouts=stereo[m];` +
    `aevalsrc='0.002*sin(2*PI*20*t)':s=48000:d=${t},aformat=channel_layouts=stereo[f];` +
    `[m][f]amix=inputs=2:normalize=0:duration=first,atrim=0:${t}[o]`;
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", input, "-filter_complex", graph, "-map", "[o]", "-c:a", "flac", "-ar", "48000", out]);
  return { input_i: +m.input_i, input_tp: +m.input_tp };
}

/** Integrated loudness / true peak of a file (ebur128). */
export function loudness(path) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 });
  const I = /I:\s+(-?[\d.]+) LUFS/.exec(r.stderr.split("Summary:").pop() ?? "");
  const P = /Peak:\s+(-?[\d.]+) dBFS/.exec(r.stderr.split("Summary:").pop() ?? "");
  return { lufs: I ? +I[1] : null, true_peak: P ? +P[1] : null };
}
