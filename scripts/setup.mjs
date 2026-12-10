// First-run helper: creates .env from .env.example with a random JWT secret,
// so `npm run dev` is the only command a reviewer needs.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env");
const examplePath = resolve(root, ".env.example");

if (!existsSync(envPath)) {
  const template = readFileSync(examplePath, "utf8");
  const filled = template.replace(
    /^JWT_SECRET=.*$/m,
    `JWT_SECRET=${randomBytes(32).toString("hex")}`
  );
  writeFileSync(envPath, filled);
  console.log("\n✔ Created .env with a random JWT_SECRET.");
  console.log("  → Add GEMINI_API_KEY or OPENAI_API_KEY to .env, then restart.\n");
}

const env = readFileSync(envPath, "utf8");
const has = (k) => new RegExp(`^${k}=\\S+`, "m").test(env);
const provider = (env.match(/^AI_PROVIDER=(\S+)/m) || [])[1] || "gemini";
if (provider === "gemini" && !has("GEMINI_API_KEY")) {
  console.warn("⚠ AI_PROVIDER=gemini but GEMINI_API_KEY is empty in .env — uploads and chat will fail until it is set.\n");
}
if (provider === "openai" && !has("OPENAI_API_KEY")) {
  console.warn("⚠ AI_PROVIDER=openai but OPENAI_API_KEY is empty in .env — uploads and chat will fail until it is set.\n");
}
