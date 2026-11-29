// OpenAI-compatible image generation: POST {base_url}/v1/images/generations. Point base_url at your
// own gateway; the model name selects the size tier (e.g. gpt-image-2.5-2k / -4k), size passes the
// aspect only. Never called without an approved plan.
import { writeFileSync } from "node:fs";
import { apiKey, download, fetchJSON } from "./_http.mjs";
import { estimateUSD } from "../lib/media-plan.mjs";

export async function generateImage({ prompt, model, width, height, transparent, out, config }) {
  const body = { model, prompt, n: 1, size: width && height ? `${width}x${height}` : "auto" };
  if (transparent) body.background = "transparent";
  const j = await fetchJSON(`${config.base_url.replace(/\/$/, "")}/v1/images/generations`, {
    method: "POST", headers: { authorization: `Bearer ${apiKey(config)}`, "content-type": "application/json" }, body: JSON.stringify(body),
  }, { timeoutMs: 300000 });
  const d = j.data?.[0];
  if (d?.b64_json) writeFileSync(out, Buffer.from(d.b64_json, "base64"));
  else if (d?.url) await download(d.url, out);
  else throw new Error("image response had no data");
  return { path: out, meta: { model, revised_prompt: d.revised_prompt ?? null }, usd: estimateUSD(config, model, { kind: "plate" }, { n: 1 }) };
}

export const estimate = (job, config) => estimateUSD(config, job.model, job, job.params ?? {});
