import type { AIProvider, ChatOptions } from "./types.js";
import { normalize } from "./http.js";

/**
 * Offline, deterministic provider used by the test-suite (AI_PROVIDER=mock).
 * Embeddings: hashed bag-of-words. Chat: extractive — returns the best-matching
 * sentence from the provided sources with a citation, or NOT_FOUND.
 */
const DIMS = 512;
const STOP = new Set("the a an of to in and or is are was were be for on at by with what which who how does do did it this that as from".split(" "));

export const tokens = (s: string) =>
  s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1 && !STOP.has(t));

function hash(t: string) {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export class MockProvider implements AIProvider {
  readonly name = "mock";
  readonly chatModel = "mock-extractive";
  readonly embedModel = "mock:bow:512";

  async embed(texts: string[]) {
    return texts.map((t) => {
      const v = new Float32Array(DIMS);
      for (const tok of tokens(t)) v[hash(tok) % DIMS] += 1;
      return normalize(v);
    });
  }

  async chat(opts: ChatOptions) {
    let out = "";
    for await (const t of this.chatStream(opts)) out += t;
    return out;
  }

  async *chatStream(opts: ChatOptions) {
    const last = opts.messages[opts.messages.length - 1]?.content ?? "";
    if (opts.json) {
      yield JSON.stringify({ summary: "Mock summary of the document.", questions: ["What is this document about?"] });
      return;
    }
    const question = (last.match(/<question>([\s\S]*?)<\/question>/)?.[1] ?? last).trim();
    const qTokens = new Set(tokens(question));
    const sources = [...last.matchAll(/<source id="(\d+)"[^>]*>([\s\S]*?)<\/source>/g)];
    let best = { score: 0, id: "", sentence: "" };
    for (const [, sid, body] of sources) {
      for (const sentence of body.split(/(?<=[.!?])\s+|\n+/)) {
        const score = tokens(sentence).filter((t) => qTokens.has(t)).length;
        if (score > best.score) best = { score, id: sid, sentence: sentence.trim() };
      }
    }
    const answer =
      best.score >= Math.min(2, qTokens.size)
        ? `${best.sentence} [${best.id}]`
        : "[[NOT_FOUND]] I couldn't find this in your documents.";
    const delay = Number(process.env.MOCK_STREAM_DELAY_MS ?? 0);
    for (const piece of answer.match(/.{1,12}/gs) ?? []) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      yield piece;
    }
  }
}
