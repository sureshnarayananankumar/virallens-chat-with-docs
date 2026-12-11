import { config } from "../config.js";
import type { AIProvider } from "./types.js";
import { GeminiProvider } from "./gemini.js";
import { OpenAIProvider } from "./openai.js";
import { MockProvider } from "./mock.js";

export function createProvider(): AIProvider {
  switch (config.provider) {
    case "openai":
      return new OpenAIProvider(config.openai.apiKey, config.openai.chatModel, config.openai.embedModel, config.openai.baseUrl);
    case "mock":
      return new MockProvider();
    case "gemini":
    default:
      return new GeminiProvider(config.gemini.apiKey, config.gemini.chatModel, config.gemini.embedModel, config.gemini.thinkingLevel);
  }
}

export type { AIProvider } from "./types.js";
