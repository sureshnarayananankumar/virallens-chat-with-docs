import { AIError, type AIProvider, type ChatOptions } from "./types.js";
import { fetchWithRetry, normalize, sseData } from "./http.js";

export class OpenAIProvider implements AIProvider {
  readonly name = "openai";
  constructor(
    private apiKey: string,
    readonly chatModel: string,
    private embedModelId: string,
    private baseUrl: string
  ) {}

  get embedModel() {
    return `openai:${this.embedModelId}`;
  }

  private headers() {
    return { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` };
  }

  async embed(texts: string[]) {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 256) {
      const batch = texts.slice(i, i + 256);
      const res = await fetchWithRetry(
        `${this.baseUrl}/embeddings`,
        { method: "POST", headers: this.headers(), body: JSON.stringify({ model: this.embedModelId, input: batch }) },
        { label: "OpenAI embedding" }
      );
      const json = (await res.json()) as { data?: { index: number; embedding: number[] }[] };
      if (!json.data || json.data.length !== batch.length) throw new AIError("OpenAI returned an unexpected embedding response");
      for (const d of json.data.sort((a, b) => a.index - b.index)) out.push(normalize(d.embedding));
    }
    return out;
  }

  private body(opts: ChatOptions, stream: boolean) {
    // No temperature: current OpenAI reasoning models reject non-default sampling params.
    return JSON.stringify({
      model: this.chatModel,
      stream,
      max_completion_tokens: opts.maxTokens ? Math.max(opts.maxTokens, 4096) : 4096,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      messages: [{ role: "system", content: opts.system }, ...opts.messages],
    });
  }

  async *chatStream(opts: ChatOptions) {
    const res = await fetchWithRetry(
      `${this.baseUrl}/chat/completions`,
      { method: "POST", headers: this.headers(), body: this.body(opts, true), signal: opts.signal },
      { label: "OpenAI chat", retries: 2 }
    );
    for await (const data of sseData(res)) {
      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new AIError(json.error.message ?? "OpenAI stream error");
      const delta = json.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) yield delta;
    }
  }

  async chat(opts: ChatOptions) {
    const res = await fetchWithRetry(
      `${this.baseUrl}/chat/completions`,
      { method: "POST", headers: this.headers(), body: this.body(opts, false), signal: opts.signal },
      { label: "OpenAI chat" }
    );
    const json: any = await res.json();
    return json.choices?.[0]?.message?.content ?? "";
  }
}
