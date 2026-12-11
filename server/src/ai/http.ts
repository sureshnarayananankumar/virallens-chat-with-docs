import { AIError } from "./types.js";
import { sleep } from "../util.js";

/** fetch with retries on 429/5xx and a hard timeout. Never logs request bodies (they contain user documents). */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  { retries = 4, timeoutMs = 90_000, label = "AI request" } = {}
): Promise<Response> {
  let lastErr: unknown;
  const started = Date.now();
  for (let attempt = 0; attempt <= retries; attempt++) {
    // The timeout covers waiting for the response to *start* (headers). Once a stream
    // is flowing it isn't cut off just because a long answer takes a while to finish.
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new DOMException(`${label} timed out`, "TimeoutError")), timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal;
    const t0 = Date.now();
    try {
      const res = await fetch(url, { ...init, signal }).finally(() => clearTimeout(timer));
      if (res.ok) {
        // Headers only — for streams this is time-to-first-byte. Never logs content.
        const ms = Date.now() - t0;
        if (ms > 8000 || attempt > 0) console.log(`[ai] ${label}: ${res.status} after ${(ms / 1000).toFixed(1)}s (attempt ${attempt + 1}, total ${((Date.now() - started) / 1000).toFixed(1)}s)`);
        return res;
      }
      const body = await res.text().catch(() => "");
      const retryable = res.status === 429 || res.status >= 500;
      lastErr = new AIError(`${label} failed (${res.status}): ${extractMessage(body)}`, res.status);
      console.warn(`[ai] ${label}: HTTP ${res.status} after ${((Date.now() - t0) / 1000).toFixed(1)}s (attempt ${attempt + 1}/${retries + 1}) — ${extractMessage(body).slice(0, 160)}`);
      if (!retryable || attempt === retries) throw lastErr;
    } catch (e) {
      if (init.signal?.aborted) throw e;
      if (e instanceof AIError && !(e.status === 429 || (e.status ?? 0) >= 500)) throw e;
      if (!(e instanceof AIError)) console.warn(`[ai] ${label}: ${(e as Error)?.name ?? "error"} after ${((Date.now() - t0) / 1000).toFixed(1)}s (attempt ${attempt + 1}/${retries + 1})`);
      lastErr = e;
      if (attempt === retries) break;
    }
    await sleep(Math.min(16_000, 800 * 2 ** attempt) + Math.random() * 300);
  }
  throw lastErr instanceof Error ? lastErr : new AIError(`${label} failed`);
}

function extractMessage(body: string) {
  try {
    const j = JSON.parse(body);
    return j?.error?.message ?? body.slice(0, 300);
  } catch {
    return body.slice(0, 300);
  }
}

/** Parse a text/event-stream body into `data:` payloads. */
export async function* sseData(res: Response): AsyncIterable<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, "");
      buf = buf.slice(idx + 1);
      if (line.startsWith("data:")) {
        const data = line.slice(5).trim();
        if (data && data !== "[DONE]") yield data;
      }
    }
  }
  const tail = buf.trim();
  if (tail.startsWith("data:")) {
    const data = tail.slice(5).trim();
    if (data && data !== "[DONE]") yield data;
  }
}

export function normalize(v: number[] | Float32Array): Float32Array {
  const out = Float32Array.from(v);
  let n = 0;
  for (let i = 0; i < out.length; i++) n += out[i] * out[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}
