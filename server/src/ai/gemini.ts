import { AIError, type AIProvider, type ChatOptions } from "./types.js";
import { fetchWithRetry, normalize, sseData } from "./http.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const DIMS = 768;

export class GeminiProvider implements AIProvider {
  readonly name = "gemini";
  /** Set to false the first time the model rejects thinkingConfig (older 2.x models). */
  private sendThinking: boolean;

  constructor(
    private apiKey: string,
    readonly chatModel: string,
    private embedModelId: string,
    private thinkingLevel = "low"
  ) {
    this.sendThinking = !!thinkingLevel && thinkingLevel !== "off";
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

  private body(opts: ChatOptions) {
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
        ...(this.sendThinking ? { thinkingConfig: { thinkingLevel: this.thinkingLevel } } : {}),
      },
    });
  }

  /** POST to the model; if it rejects thinkingConfig (400), drop it and retry once. */
  private async post(path: string, opts: ChatOptions, retries: number, timeoutMs: number) {
    const label = opts.json ? "Gemini summary" : path.startsWith("stream") ? "Gemini answer" : "Gemini chat";
    const go = () =>
      fetchWithRetry(
        `${BASE}/models/${this.chatModel}:${path}`,
        { method: "POST", headers: this.headers(), body: this.body(opts), signal: opts.signal },
        { label, retries, timeoutMs }
      );
    try {
      return await go();
    } catch (e) {
      if (this.sendThinking && e instanceof AIError && e.status === 400 && /thinking/i.test(e.message)) {
        console.warn(`[ai] ${this.chatModel} rejected thinkingConfig; continuing without it`);
        this.sendThinking = false;
        return go();
      }
      throw e;
    }
  }

  async *chatStream(opts: ChatOptions) {
    const res = await this.post("streamGenerateContent?alt=sse", opts, 1, 75_000);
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
    const res = await this.post("generateContent", opts, opts.json ? 1 : 2, 75_000);
    const json: any = await res.json();
    const parts: any[] = json.candidates?.[0]?.content?.parts ?? [];
    return parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  }
}
