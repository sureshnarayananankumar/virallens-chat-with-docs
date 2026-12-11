import { config as loadEnv } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// The .env lives at the repo root so web and server share one file.
loadEnv({ path: resolve(here, "../../.env"), quiet: true });
loadEnv({ quiet: true });

export type ProviderName = "gemini" | "openai" | "mock";

function num(v: string | undefined, d: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

const isTest = process.env.NODE_ENV === "test" || !!process.env.VITEST;

export const config = {
  port: num(process.env.API_PORT, 4000),
  isProd: process.env.NODE_ENV === "production",
  jwtSecret:
    process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16
      ? process.env.JWT_SECRET
      : isTest
        ? "test-secret-test-secret"
        : "",
  dataDir: resolve(here, "..", "..", process.env.DATA_DIR ?? "./data"),
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 25) * 1024 * 1024,
  provider: ((process.env.AI_PROVIDER ?? "gemini").toLowerCase() as ProviderName),
  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? "",
    // Comma-separated: first is preferred, the rest are fallbacks (on 404 / timeout / 5xx).
    // Flash-Lite answers in seconds; full Flash was taking 30–90 s on free keys.
    chatModel: process.env.GEMINI_CHAT_MODEL || "gemini-flash-lite-latest,gemini-flash-latest",
    embedModel: process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001",
    /** minimal | low | medium | high | off (off = don't send thinkingConfig) */
    thinkingLevel: (process.env.GEMINI_THINKING_LEVEL || "low").toLowerCase(),
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? "",
    chatModel: process.env.OPENAI_CHAT_MODEL || "gpt-5.4-mini",
    embedModel: process.env.OPENAI_EMBED_MODEL || "text-embedding-3-small",
    baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  },
  rag: {
    /** chunks handed to the model per question */
    topK: 8,
    /** candidates pulled from each retriever before fusion */
    candidates: 24,
    /** minimum cosine similarity for a chunk to count as a vector hit */
    minSimilarity: 0.2,
  },
};

export function assertConfig() {
  const problems: string[] = [];
  if (!config.jwtSecret) problems.push("JWT_SECRET is missing or shorter than 16 chars (run `npm run dev` from the repo root to generate one).");
  if (!["gemini", "openai", "mock"].includes(config.provider)) problems.push(`AI_PROVIDER must be gemini or openai, got "${config.provider}".`);
  if (config.provider === "gemini" && !config.gemini.apiKey) problems.push("GEMINI_API_KEY is empty — set it in .env.");
  if (config.provider === "openai" && !config.openai.apiKey) problems.push("OPENAI_API_KEY is empty — set it in .env.");
  return problems;
}
