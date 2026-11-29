// Media facts for the buyer renderer (ships with every skill). Needs only ffprobe on PATH.
import { execFileSync } from "node:child_process";

/** Codecs whose stream may carry alpha in a side channel that ffprobe's default decoder does not report. */
const SIDE_ALPHA = new Set(["vp8", "vp9"]);
const ALPHA_PIX = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16|pal8)/;

const rate = (r) => {
  const [n, d] = String(r ?? "0/1").split("/").map(Number);
  return d ? n / d : n || 0;
};

/**
 * Size, frame rate, duration and transparency of a video (or image) file.
 * VP8/VP9 in WebM keep alpha in a side channel tagged alpha_mode=1 (`hyperframes remove-background` writes it that way);
 * ProRes 4444, PNG and similar report an alpha pixel format.
 */
export function probeVideo(file) {
  let info;
  try {
    info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  } catch (err) {
    throw new Error(`ffprobe could not read ${file}: ${String(err.stderr ?? err.message).trim().split("\n")[0]}`);
  }
  const v = info.streams?.find((s) => s.codec_type === "video");
  if (!v) throw new Error(`${file} has no video stream`);
  const tags = Object.fromEntries(Object.entries(v.tags ?? {}).map(([k, val]) => [k.toLowerCase(), String(val)]));
  const sideAlpha = SIDE_ALPHA.has(v.codec_name) && tags.alpha_mode === "1";
  const duration = Number(v.duration ?? info.format?.duration ?? 0);
  return {
    file,
    codec: v.codec_name,
    width: v.width,
    height: v.height,
    fps: rate(v.avg_frame_rate) || rate(v.r_frame_rate),
    duration: Number.isFinite(duration) ? duration : 0,
    frames: Number(v.nb_frames ?? 0) || null,
    pixFmt: v.pix_fmt,
    colorSpace: v.color_space ?? null,
    colorRange: v.color_range ?? null,
    hasAlpha: sideAlpha || ALPHA_PIX.test(String(v.pix_fmt ?? "")),
    sideAlpha,
    audio: !!info.streams?.some((s) => s.codec_type === "audio"),
  };
}

/** Decoder arguments that keep the alpha channel (ffmpeg's native VP8/VP9 decoders drop it). */
export function alphaDecoderArgs(meta) {
  if (meta.codec === "vp9") return ["-c:v", "libvpx-vp9"];
  if (meta.codec === "vp8") return ["-c:v", "libvpx"];
  return [];
}
