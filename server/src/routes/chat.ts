import { Router, type Response } from "express";
import { z } from "zod";
import type { DB } from "../db.js";
import type { AIProvider } from "../ai/types.js";
import { retrieve, type Hit } from "../services/retrieval.js";
import { NOT_FOUND, SYSTEM_PROMPT, buildUserMessage, historyTurns, verifyAnswer, type Grounding } from "../services/answer.js";
import { HttpError, id, now } from "../util.js";

const askSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Ask a question").max(4000),
  documentIds: z.array(z.string().uuid()).max(100).optional(),
});

export interface Citation {
  n: number;
  chunkId: string;
  documentId: string;
  familyId: string;
  title: string;
  version: number;
  pageStart: number;
  pageEnd: number;
  excerpt: string;
}

function toCitation(h: Hit, i: number): Citation {
  return {
    n: i + 1,
    chunkId: h.chunkId,
    documentId: h.documentId,
    familyId: h.familyId,
    title: h.title,
    version: h.version,
    pageStart: h.pageStart,
    pageEnd: h.pageEnd,
    excerpt: h.text,
  };
}

function sse(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function chatRouter(db: DB, ai: AIProvider) {
  const r = Router();

  r.get("/conversations", (req, res) => {
    const rows = db
      .prepare("SELECT id, title, created_at AS createdAt, updated_at AS updatedAt FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200")
      .all(req.userId);
    res.json({ conversations: rows });
  });

  r.get("/conversations/:id", (req, res) => {
    const conv = db.prepare("SELECT id, title FROM conversations WHERE id = ? AND user_id = ?").get(req.params.id, req.userId);
    if (!conv) throw new HttpError(404, "Conversation not found");
    const rows = db
      .prepare("SELECT id, role, content, citations, grounding, created_at AS createdAt FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at, rowid")
      .all(req.params.id, req.userId) as any[];
    // Flag citations that point at a version which is no longer current (or gone).
    const current = db.prepare("SELECT is_current FROM documents WHERE id = ? AND user_id = ?");
    const messages = rows.map((m) => ({
      ...m,
      citations: (JSON.parse(m.citations) as Citation[]).map((c) => {
        const d = current.get(c.documentId, req.userId) as { is_current: number } | undefined;
        return { ...c, stale: !d || !d.is_current };
      }),
    }));
    res.json({ conversation: conv, messages });
  });

  r.delete("/conversations/:id", (req, res) => {
    const info = db.prepare("DELETE FROM conversations WHERE id = ? AND user_id = ?").run(req.params.id, req.userId);
    if (!info.changes) throw new HttpError(404, "Conversation not found");
    db.pragma("wal_checkpoint(TRUNCATE)");
    res.json({ ok: true });
  });

  /** Ask a question. Streams Server-Sent Events: meta → sources → token* → done | error. */
  r.post("/chat", async (req, res) => {
    const userId = req.userId!;
    const body = askSchema.parse(req.body);

    let conversationId = body.conversationId;
    if (conversationId) {
      if (!db.prepare("SELECT 1 FROM conversations WHERE id = ? AND user_id = ?").get(conversationId, userId)) {
        throw new HttpError(404, "Conversation not found");
      }
    } else {
      conversationId = id();
      const title = body.message.length > 60 ? body.message.slice(0, 57) + "…" : body.message;
      db.prepare("INSERT INTO conversations (id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)").run(conversationId, userId, title, now(), now());
    }

    const history = db
      .prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 6")
      .all(conversationId)
      .reverse() as { role: "user" | "assistant"; content: string }[];

    const userMsgId = id();
    db.prepare("INSERT INTO messages (id,conversation_id,user_id,role,content,created_at) VALUES (?,?,?,?,?,?)").run(userMsgId, conversationId, userId, "user", body.message, now());

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const abort = new AbortController();
    // Comment-line heartbeat keeps proxies (Next, Render's edge) from idling the stream out
    // while the model is still thinking.
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(": ping\n\n");
    }, 15_000);
    res.on("close", () => {
      clearInterval(heartbeat);
      if (!res.writableEnded) abort.abort();
    });

    sse(res, "meta", { conversationId, userMessageId: userMsgId });

    const finish = (content: string, grounding: Grounding, citations: Citation[], docIds: string[]) => {
      const msgId = id();
      db.transaction(() => {
        db.prepare("INSERT INTO messages (id,conversation_id,user_id,role,content,citations,grounding,created_at) VALUES (?,?,?,?,?,?,?,?)").run(
          msgId, conversationId, userId, "assistant", content, JSON.stringify(citations), grounding, now()
        );
        const link = db.prepare("INSERT OR IGNORE INTO message_sources (message_id, document_id) VALUES (?,?)");
        for (const d of new Set(docIds)) link.run(msgId, d);
        db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(now(), conversationId);
      })();
      sse(res, "done", { messageId: msgId, content, grounding, citations });
      res.end();
    };

    try {
      const readyCount = (db.prepare("SELECT COUNT(*) AS n FROM documents WHERE user_id = ? AND is_current = 1 AND status = 'ready'").get(userId) as { n: number }).n;
      if (!readyCount) {
        return finish("You don't have any processed documents yet. Upload a PDF, Word file or text file and I'll answer from it.", "no_documents", [], []);
      }

      // Follow-ups like "and for the premium plan?" need the previous question for retrieval.
      const lastUserQ = [...history].reverse().find((m) => m.role === "user")?.content;
      const retrievalQuery = lastUserQ && body.message.length < 120 ? `${body.message}\n(${lastUserQ})` : body.message;
      const hits = await retrieve(db, ai, userId, retrievalQuery, body.documentIds);
      const all = hits.map(toCitation);
      sse(res, "sources", { sources: all });

      if (!hits.length) {
        // Nothing even loosely related — don't ask the model to improvise.
        return finish("I couldn't find anything about this in your documents.", "not_found", [], []);
      }

      let raw = "";
      let started = false;
      let pending = "";
      for await (const delta of ai.chatStream({
        system: SYSTEM_PROMPT,
        messages: [...historyTurns(history), { role: "user", content: buildUserMessage(body.message, hits) }],
        maxTokens: 2048,
        signal: abort.signal,
      })) {
        raw += delta;
        if (!started) {
          // Hold back the first few characters so the NOT_FOUND marker is never shown.
          pending += delta;
          const trimmed = pending.trimStart();
          if (trimmed.length < NOT_FOUND.length && NOT_FOUND.startsWith(trimmed)) continue;
          started = true;
          if (trimmed.startsWith(NOT_FOUND)) sse(res, "status", { notFound: true });
          const visible = trimmed.replace(NOT_FOUND, "").trimStart();
          if (visible) sse(res, "token", { t: visible });
          continue;
        }
        sse(res, "token", { t: delta });
      }

      const { text, grounding, cited } = verifyAnswer(raw, hits.length);
      const citations = cited.map((n) => all[n - 1]);
      const finalText = text || "I couldn't find this in your documents.";
      finish(finalText, grounding, citations, hits.map((h) => h.documentId));
    } catch (e: any) {
      if (abort.signal.aborted) return;
      console.error("[chat] error:", e?.message ?? e);
      const timedOut = e?.name === "TimeoutError" || /timeout|aborted/i.test(String(e?.message));
      sse(res, "error", {
        error:
          e?.status === 429
            ? "The AI provider is rate-limiting requests. Wait a moment and try again."
            : timedOut
              ? "The AI model took too long to answer. Try again, or ask a narrower question."
              : e?.status === 400 || e?.status === 403
                ? "The AI provider rejected the request. Check the API key and model name in the server settings."
                : "Something went wrong generating the answer. Please try again.",
      });
      res.end();
    }
  });

  return r;
}
