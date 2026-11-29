// Contact sheets: one thumbnail per frame with its label on a strip under it (the whole frame stays visible), tiled
// with ffmpeg.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ENGINE } from "./util.mjs";

const FONT = join(ENGINE, "fonts/Inter-Latin.woff2");
/** Height of the label strip under each frame of a contact sheet. */
export const LABEL_H = 30;
const escDT = (s) => String(s).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019").replace(/%/g, "\\%");

/**
 * @param frames [{ src: image path | { video, t }, label }]
 * @param out    output png
 */
export function contactSheet(frames, out, { cols = 5, w = 480 } = {}) {
  const h = Math.round((w * 9) / 16);
  const tmp = `${out}.parts`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  frames.forEach((f, i) => {
    const input = typeof f.src === "string" ? ["-i", f.src] : ["-ss", f.src.t.toFixed(3), "-i", f.src.video];
    // the label goes on a strip under the frame, never over it: the frame's top edge must stay visible (cut text there)
    const vf = `scale=${w}:${h},pad=${w}:${h + LABEL_H}:0:0:color=0x202020,drawtext=fontfile=${FONT}:text='${escDT(f.label)}':x=8:y=${h + 7}:fontsize=17:fontcolor=white`;
    execFileSync("ffmpeg", ["-y", "-v", "error", ...input, "-frames:v", "1", "-vf", vf, join(tmp, `${String(i).padStart(3, "0")}.png`)]);
  });
  const rows = Math.ceil(frames.length / cols);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-framerate", "1", "-i", join(tmp, "%03d.png"), "-vf", `tile=${cols}x${rows}:padding=4:color=0x202020`, "-frames:v", "1", out]);
  rmSync(tmp, { recursive: true, force: true });
  return out;
}
