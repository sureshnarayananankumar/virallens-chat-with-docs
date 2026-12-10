import { assertConfig, config } from "./config.js";
import { openDb } from "./db.js";
import { createProvider } from "./ai/index.js";
import { createApp } from "./app.js";

const problems = assertConfig();
if (problems.length) {
  console.error("\n✖ Cited API can't start:\n" + problems.map((p) => "  • " + p).join("\n") + "\n");
  process.exit(1);
}

const db = openDb();
const ai = createProvider();
const { app, docs } = createApp(db, ai);

const server = app.listen(config.port, () => {
  console.log(`✔ Cited API on http://localhost:${config.port}  (provider: ${ai.name}, chat: ${ai.chatModel}, embeddings: ${ai.embedModel})`);
  docs.reembedStale().catch((e) => console.warn("[ingest] re-embed failed:", e?.message ?? e));
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
