// user-files: the user supplies the file (params.file); we only check it meets the spec.
import { copyFileSync } from "node:fs";
import { imageSize, ffprobe } from "../lib/media-info.mjs";

function check(file, kind, p) {
  if (!file) throw new Error("user-files needs params.file");
  if (kind === "plate" || kind === "character") {
    const d = imageSize(file);
    if (kind === "plate" && (d.w < 1920 || d.h < 1080)) throw new Error(`plate ${d.w}×${d.h} is smaller than 1920×1080`);
  } else {
    const m = ffprobe(file);
    if (p.seconds && m.duration + 1e-3 < p.seconds) throw new Error(`${kind} is ${m.duration.toFixed(1)} s, need ${p.seconds} s`);
  }
}
const take = (args) => { check(args.file, args.kind, args); copyFileSync(args.file, args.out); return { path: args.out, meta: { source: "user" }, usd: 0 }; };
export const generateImage = take, generateVideo = take, generateMusic = take;
export const estimate = () => 0;
