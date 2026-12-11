import { AIError, type AIProvider, type ChatOptions } from "./types.js";
import { fetchWithRetry, normalize, sseData } from "./http.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const DIMS = 768;

export class GeminiProvider implements AIProvider {
  readonly name = "gemini";
  /** Models that rejected thinkingConfig (older 2.x models); we stop sending it to them. */
  private noThinking = new Set<string>();
  /** Chat models in order of preference ("a,b" in GEMINI_CHAT_MODEL); later ones are fallbacks. */
  private models: string[];
  /** Index of the model that last answered; we start there next time. */
  private preferred = 0;

  constructor(
    private apiKey: string,
    readonly chatModel: string,
    private embedModelId: string,
    private thinkingLevel = "low"
  ) {
    this.models = chatModel.split(",").map((m) => m.trim()).filter(Boolean);
    if (!thinkingLevel || thinkingLevel === "off") this.models.forEach((m) => this.noThinking.add(m));
  }

  get embedModel() {
    return `gemini:${this.embedModelId}:${DIMS}`;
  }

  private headers() {
    return { "content-type": "application/json", "x-goog-api-key": this.apiKey };
  }

  async embed(texts: string[], kind: "document" | "query") {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 100) {
      const batch = texts.slice(i, i + 100);
      const res = await fetchWithRetry(
        `${BASE}/models/${this.embedModelId}:batchEmbedContents`,
        {
          method: "POST",
          headers: this.headers(),
          body: JSON.stringify({
            requests: batch.map((text) => ({
              model: `models/${this.embedModelId}`,
              content: { parts: [{ text }] },
              taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
              outputDimensionality: DIMS,
            })),
          }),
        },
        { label: "Gemini embedding" }
      );
      const json = (await res.json()) as { embeddings?: { values: number[] }[] };
      if (!json.embeddings || json.embeddings.length !== batch.length) throw new AIError("Gemini returned an unexpected embedding response");
      // Truncated (Matryoshka) gemini-embedding vectors must be re-normalised.
      for (const e of json.embeddings) out.push(normalize(e.values));
    }
    return out;
  }

  private body(opts: ChatOptions, model: string) {
    return JSON.stringify({
      systemInstruction: { parts: [{ text: opts.system }] },
      contents: opts.messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        // Thinking tokens count against maxOutputTokens, so leave headroom.
        maxOutputTokens: (opts.maxTokens ?? 2048) + 2048,
        ...(opts.json ? { responseMimeType: "application/json" } : {}),
        // Current Flash models "think" at medium/high by default, which can take 30–90 s.
        // Answering from supplied sources needs little reasoning, so keep it low.
        ...(!this.noThinking.has(model) ? { thinkingConfig: { thinkingLevel: this.thinkingLevel } } : {}),
      },
    });
  }

  /**
   * POST to the preferred chat model. If it rejects thinkingConfig (400), retry it without.
   * If it's missing (404) or doesn't start responding in time, fall back to the next model.
   */
  private async post(path: string, opts: ChatOptions, timeoutMs: number) {
    const label = opts.json ? "Gemini summary" : path.startsWith("stream") ? "Gemini answer" : "Gemini chat";
    const order = [...this.models.slice(this.preferred), ...this.models.slice(0, this.preferred)];
    let lastErr: unknown;
    for (const model of order) {
      const isLast = model === order[order.length - 1];
      const go = () =>
        fetchWithRetry(
          `${BASE}/models/${model}:${path}`,
          { method: "POST", headers: this.headers(), body: this.body(opts, model), signal: opts.signal },
          // Don't burn time retrying a slow model when there's another to try.
          { label: `${label} (${model})`, retries: isLast ? 1 : 0, timeoutMs }
        );
      try {
        try {
          const res = await go();
          this.preferred = this.models.indexOf(model);
          return res;
        } catch (e) {
          if (!this.noThinking.has(model) && e instanceof AIError && e.status === 400 && /thinking/i.test(e.message)) {
            console.warn(`[ai] ${model} rejected thinkingConfig; continuing without it`);
            this.noThinking.add(model);
            const res = await go();
            this.preferred = this.models.indexOf(model);
            return res;
          }
          throw e;
        }
      } catch (e: any) {
        if (opts.signal?.aborted) throw e;
        lastErr = e;
        const fallbackable = e?.name === "TimeoutError" || (e instanceof AIError && (e.status === 404 || e.status === 429 || (e.status ?? 0) >= 500));
        if (!fallbackable || isLast) throw e;
        console.warn(`[ai] ${label}: ${model} failed (${e?.status ?? e?.name}); falling back to ${order[order.indexOf(model) + 1]}`);
      }
    }
    throw lastErr;
  }

  async *chatStream(opts: ChatOptions) {
    const res = await this.post("streamGenerateContent?alt=sse", opts, 45_000);
    for await (const data of sseData(res)) {
      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new AIError(json.error.message ?? "Gemini stream error");
      const parts: any[] = json.candidates?.[0]?.content?.parts ?? [];
      for (const p of parts) if (typeof p.text === "string" && !p.thought) yield p.text;
      const block = json.promptFeedback?.blockReason;
      if (block) throw new AIError(`Gemini blocked the request (${block})`);
    }
  }

  async chat(opts: ChatOptions) {
    const res = await this.post("generateContent", opts, opts.json ? 90_000 : 60_000);
    const json: any = await res.json();
    const parts: any[] = json.candidates?.[0]?.content?.parts ?? [];
    return parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  }
}
