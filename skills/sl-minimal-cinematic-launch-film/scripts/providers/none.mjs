// none: the zero-cost offline fallback. Plates become the same brand radial gradient the build uses for a
// missing plate (light at the centre, deep at the edges); b-roll and music cannot be faked — the storyboard must
// use montage / ui_shot, or no music.
import { execFileSync } from "node:child_process";
import { plateColors } from "../lib/tokens.mjs";

export async function generateImage({ out, width = 2560, height = 1440, kind, accent = "#4484F4" }) {
  if (kind === "character") throw new Error("no offline character: build uses icon tiles when the file is missing");
  const { centre, edge } = plateColors(`#${String(accent).replace(/^0x|^#/i, "")}`);
  const hex = (c) => `0x${c.slice(1)}`;
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `gradients=s=${width}x${height}:c0=${hex(centre)}:c1=${hex(edge)}:x0=${width / 2}:y0=${Math.round(height * 0.38)}:x1=${width}:y1=${height}:type=radial:d=1`, "-frames:v", "1", out]);
  return { path: out, meta: { fallback: "gradient" }, usd: 0 };
}
export async function generateVideo() { throw new Error("offline mode has no b-roll: replace broll_caption with montage or ui_shot"); }
export async function generateMusic() { throw new Error("offline mode has no music: use music.source=none (virtual 120 BPM grid) or a user track"); }
export const estimate = () => 0;
