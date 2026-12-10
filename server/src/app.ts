import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { ZodError } from "zod";
import type { DB } from "./db.js";
import type { AIProvider } from "./ai/types.js";
import { authRouter, requireAuth } from "./auth.js";
import { documentsRouter } from "./routes/documents.js";
import { chatRouter } from "./routes/chat.js";
import { DocumentService } from "./services/documents.js";
import { HttpError } from "./util.js";

export function createApp(db: DB, ai: AIProvider) {
  const app = express();
  const docs = new DocumentService(db, ai);

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, provider: ai.name, chatModel: ai.chatModel, embedModel: ai.embedModel });
  });

  app.use("/api/auth", authRouter(db));

  const auth = requireAuth(db);
  const chatLimiter = rateLimit({ windowMs: 60_000, limit: 30, keyGenerator: (req) => req.userId ?? "anon", message: { error: "You're asking questions very quickly — wait a minute." } });
  const uploadLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 60, keyGenerator: (req) => req.userId ?? "anon", message: { error: "Upload limit reached — try again later." } });

  app.use("/api/documents", auth, (req, res, next) => (req.method === "POST" ? uploadLimiter(req, res, next) : next()), documentsRouter(docs));
  app.use("/api", auth, (req, res, next) => (req.path === "/chat" ? chatLimiter(req, res, next) : next()), chatRouter(db, ai));

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found")));

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid request" });
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    const status = (err as any)?.status ?? (err as any)?.statusCode;
    if (status && status < 500) return res.status(status).json({ error: (err as any).message ?? "Bad request" });
    console.error("[api] unhandled:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  return { app, docs };
}
