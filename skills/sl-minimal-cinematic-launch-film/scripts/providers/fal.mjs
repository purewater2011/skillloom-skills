// FAL queue API: submit → poll status → fetch result → download. Model ids come from
// config (never hard-coded). Images, video (Seedance) and music (ElevenLabs Music) share the flow.
import { apiKey, download, fetchJSON, sleep } from "./_http.mjs";
import { estimateUSD } from "../lib/media-plan.mjs";

async function run(model, input, config) {
  const key = apiKey(config);
  const headers = { authorization: `Key ${key}`, "content-type": "application/json" };
  const sub = await fetchJSON(`https://queue.fal.run/${model}`, { method: "POST", headers, body: JSON.stringify(input) });
  const statusUrl = sub.status_url ?? `https://queue.fal.run/${model}/requests/${sub.request_id}/status`;
  const responseUrl = sub.response_url ?? `https://queue.fal.run/${model}/requests/${sub.request_id}`;
  for (let i = 0; i < 360; i++) {
    const st = await fetchJSON(statusUrl, { headers });
    if (st.status === "COMPLETED") return fetchJSON(responseUrl, { headers });
    if (st.status === "FAILED" || st.status === "ERROR") throw new Error(`fal job failed: ${JSON.stringify(st).slice(0, 200)}`);
    await sleep(5000);
  }
  throw new Error("fal job timed out after 30 min");
}

export async function generateImage({ prompt, model, width, height, transparent, out, config }) {
  const r = await run(model, { prompt, image_size: { width, height }, num_images: 1, ...(transparent ? { background: "transparent" } : {}) }, config);
  await download(r.images?.[0]?.url ?? r.image?.url, out);
  return { path: out, meta: { model }, usd: estimateUSD(config, model, {}, { n: 1 }) };
}

export async function generateVideo({ prompt, model, seconds = 5, resolution = "1080p", image, out, config }) {
  const r = await run(model, { prompt, duration: seconds, resolution, aspect_ratio: "16:9", ...(image ? { image_url: image } : {}) }, config);
  await download(r.video?.url, out);
  return { path: out, meta: { model, seconds }, usd: estimateUSD(config, model, {}, { seconds }) };
}

export async function generateMusic({ prompt, model, seconds, bpm, out, config }) {
  const r = await run(model, { prompt: `${prompt} ${bpm ? `${bpm} BPM.` : ""}`.trim(), music_length_ms: Math.round(seconds * 1000) }, config);
  await download(r.audio?.url ?? r.audio_file?.url, out);
  return { path: out, meta: { model, seconds }, usd: estimateUSD(config, model, {}, { seconds }) };
}

export const estimate = (job, config) => estimateUSD(config, job.model, job, job.params ?? {});
