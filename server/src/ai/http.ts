import { AIError } from "./types.js";
import { sleep } from "../util.js";

/** fetch with retries on 429/5xx and a hard timeout. Never logs request bodies (they contain user documents). */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  { retries = 4, timeoutMs = 90_000, label = "AI request" } = {}
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    try {
      const res = await fetch(url, { ...init, signal });
      if (res.ok) return res;
      const body = await res.text().catch(() => "");
      const retryable = res.status === 429 || res.status >= 500;
      lastErr = new AIError(`${label} failed (${res.status}): ${extractMessage(body)}`, res.status);
      if (!retryable || attempt === retries) throw lastErr;
    } catch (e) {
      if (init.signal?.aborted) throw e;
      if (e instanceof AIError && !(e.status === 429 || (e.status ?? 0) >= 500)) throw e;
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
