import { Router, type Request, type Response, type NextFunction } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { DB } from "./db.js";
import { config } from "./config.js";
import { HttpError, id, now } from "./util.js";

export const COOKIE = "cited_session";
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 12);

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

function setSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: "7d", algorithm: "HS256" });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProd,
    maxAge: MAX_AGE_MS,
    path: "/",
  });
}

export function requireAuth(db: DB) {
  const exists = db.prepare("SELECT 1 FROM users WHERE id = ?");
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIE];
    if (!token) return next(new HttpError(401, "Please sign in"));
    try {
      const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as { sub: string };
      if (!exists.get(payload.sub)) return next(new HttpError(401, "Account no longer exists"));
      req.userId = payload.sub;
      next();
    } catch {
      next(new HttpError(401, "Session expired — please sign in again"));
    }
  };
}

export function authRouter(db: DB) {
  const r = Router();
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts — try again in a few minutes." } });

  r.post("/signup", limiter, async (req, res) => {
    const body = signupSchema.parse(req.body);
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(body.email)) {
      throw new HttpError(409, "An account with this email already exists");
    }
    const user = { id: id(), email: body.email, name: body.name, password_hash: await bcrypt.hash(body.password, 12), created_at: now() };
    db.prepare("INSERT INTO users (id,email,name,password_hash,created_at) VALUES (@id,@email,@name,@password_hash,@created_at)").run(user);
    setSession(res, user.id);
    res.status(201).json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  r.post("/login", limiter, async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(body.email) as
      | { id: string; email: string; name: string; password_hash: string }
      | undefined;
    // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
    const ok = await bcrypt.compare(body.password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, "Incorrect email or password");
    setSession(res, user.id);
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  r.post("/logout", (_req, res) => {
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  r.get("/me", requireAuth(db), (req, res) => {
    const user = db.prepare("SELECT id, email, name, created_at AS createdAt FROM users WHERE id = ?").get(req.userId);
    res.json({ user });
  });

  /** Delete account: cascades to documents, chunks, conversations, messages. */
  r.delete("/me", requireAuth(db), async (req, res) => {
    const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
    const user = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.userId) as { password_hash: string };
    if (!(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, "Incorrect password");
    db.transaction(() => {
      db.prepare("DELETE FROM chunks_fts WHERE user_id = ?").run(req.userId);
      db.prepare("DELETE FROM message_sources WHERE message_id IN (SELECT id FROM messages WHERE user_id = ?)").run(req.userId);
      db.prepare("DELETE FROM users WHERE id = ?").run(req.userId);
    })();
    db.pragma("wal_checkpoint(TRUNCATE)");
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  return r;
}
