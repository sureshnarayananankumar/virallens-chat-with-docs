import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "../src/ai/gemini.js";

afterEach(() => vi.unstubAllGlobals());

describe("Gemini provider", () => {
  it("asks for low thinking, and drops thinkingConfig if the model rejects it", async () => {
    const bodies: any[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ error: { message: "Thinking level is not supported for this model." } }), { status: 400 });
      }
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "thought", thought: true }, { text: "Hello [1]" }] } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const g = new GeminiProvider("k", "gemini-test", "emb", "low");
    const out = await g.chat({ system: "s", messages: [{ role: "user", content: "hi" }] });

    expect(out).toBe("Hello [1]"); // thought parts are never shown
    expect(bodies[0].generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    expect(bodies[1].generationConfig.thinkingConfig).toBeUndefined();
  });
});
