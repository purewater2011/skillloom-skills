// ElevenLabs Music, direct: POST {base_url}/v1/music with music_length_ms for an exact duration.
import { writeFileSync } from "node:fs";
import { apiKey } from "./_http.mjs";
import { estimateUSD } from "../lib/media-plan.mjs";

export async function generateMusic({ prompt, model, seconds, bpm, out, config }) {
  const res = await fetch(`${config.base_url.replace(/\/$/, "")}/v1/music`, {
    method: "POST",
    headers: { "xi-api-key": apiKey(config), "content-type": "application/json" },
    body: JSON.stringify({ prompt: bpm ? `${prompt} Tempo ${bpm} BPM.` : prompt, music_length_ms: Math.round(seconds * 1000), model_id: model }),
    signal: AbortSignal.timeout(600000),
  });
  if (!res.ok) throw new Error(`elevenlabs music → ${res.status}: ${(await res.text()).slice(0, 200)}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  return { path: out, meta: { model, seconds }, usd: estimateUSD(config, model, {}, { seconds }) };
}

export const estimate = (job, config) => estimateUSD(config, job.model, job, job.params ?? {});
