// Shared HTTP helpers for providers. Keys come only from environment variables and are never logged.
import { writeFileSync } from "node:fs";

export function apiKey(config) {
  const name = config.api_key_env;
  const v = name ? process.env[name] : null;
  if (!v) throw new Error(`missing API key: set the ${name} environment variable`);
  return v;
}

export async function fetchJSON(url, init = {}, { timeoutMs = 120000 } = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${new URL(url).host}${new URL(url).pathname} → ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

export async function download(url, out, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(300000) });
  if (!res.ok) throw new Error(`download ${new URL(url).host} → ${res.status}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  return out;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
