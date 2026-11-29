// Image dimensions (PNG / JPEG / WebP / SVG / GIF) without dependencies, and ffprobe helpers.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

export function imageSize(path) {
  const b = readFileSync(path);
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: "png" };
  if (b.toString("ascii", 0, 3) === "GIF") return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), type: "gif" };
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const chunk = b.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3), type: "webp" };
    if (chunk === "VP8L") { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1, type: "webp" }; }
    return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, type: "webp" };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), type: "jpg" };
      }
      i += 2 + len;
    }
  }
  const head = b.toString("utf8", 0, Math.min(b.length, 4096));
  if (/<svg/i.test(head)) {
    const tag = head.slice(head.search(/<svg/i));
    const num = (k) => { const m = new RegExp(`\\b${k}\\s*=\\s*["']([\\d.]+)(px)?["']`).exec(tag); return m ? parseFloat(m[1]) : null; };
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
    const w = num("width") ?? (vb ? parseFloat(vb[1]) : 100);
    const h = num("height") ?? (vb ? parseFloat(vb[2]) : 100);
    return { w, h, type: "svg" };
  }
  throw new Error(`unknown image format: ${path}`);
}

export function ffprobe(path) {
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries",
    "format=duration:stream=codec_type,width,height,r_frame_rate,nb_frames,pix_fmt,sample_rate", "-of", "json", path]).toString();
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.find((s) => s.codec_type === "audio");
  return {
    duration: parseFloat(j.format.duration),
    video: v ? { width: v.width, height: v.height, fps: v.r_frame_rate, frames: v.nb_frames ? +v.nb_frames : null, pix_fmt: v.pix_fmt } : null,
    audio: a ? { sample_rate: +a.sample_rate } : null,
  };
}
