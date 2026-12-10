import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDb, type DB } from "../src/db.js";
import { MockProvider } from "../src/ai/mock.js";
import { createApp } from "../src/app.js";
import type { DocumentService } from "../src/services/documents.js";

const sample = (f: string) => readFileSync(resolve(__dirname, "../../samples", f));

let db: DB;
let app: ReturnType<typeof createApp>["app"];
let docs: DocumentService;

async function user(name: string) {
  const agent = request.agent(app);
  await agent.post("/api/auth/signup").send({ name, email: `${name}@example.com`, password: "correct-horse-1" }).expect(201);
  return agent;
}

function parseSse(text: string) {
  const events: Record<string, any[]> = {};
  for (const block of text.split("\n\n")) {
    const ev = block.match(/^event: (.+)$/m)?.[1];
    const data = block.match(/^data: (.+)$/m)?.[1];
    if (ev && data) (events[ev] ??= []).push(JSON.parse(data));
  }
  return events;
}

async function ask(agent: ReturnType<typeof request.agent>, message: string, conversationId?: string) {
  const res = await agent.post("/api/chat").send({ message, conversationId }).buffer(true).parse((r, cb) => {
    let d = "";
    r.on("data", (c: Buffer) => (d += c.toString()));
    r.on("end", () => cb(null, d));
  });
  const ev = parseSse(res.body as string);
  return { ...ev.done?.[0], conversationId: ev.meta?.[0]?.conversationId, error: ev.error?.[0] };
}

beforeAll(() => {
  db = openDb(":memory:");
  ({ app, docs } = createApp(db, new MockProvider()));
});

describe("auth", () => {
  it("rejects unauthenticated access", async () => {
    await request(app).get("/api/documents").expect(401);
    await request(app).post("/api/chat").send({ message: "hi" }).expect(401);
  });
  it("validates signup and blocks duplicate emails", async () => {
    await request(app).post("/api/auth/signup").send({ name: "x", email: "bad", password: "short" }).expect(400);
    await user("dup");
    await request(app).post("/api/auth/signup").send({ name: "x", email: "DUP@example.com", password: "correct-horse-1" }).expect(409);
  });
  it("logs in with the right password only", async () => {
    await request(app).post("/api/auth/login").send({ email: "dup@example.com", password: "nope-nope-nope" }).expect(401);
    await request(app).post("/api/auth/login").send({ email: "dup@example.com", password: "correct-horse-1" }).expect(200);
  });
});

describe("upload → ask → version → delete", () => {
  let alice: ReturnType<typeof request.agent>;
  let bob: ReturnType<typeof request.agent>;
  let v1: any;

  beforeAll(async () => {
    alice = await user("alice");
    bob = await user("bob");
  });

  it("processes a PDF with tables and answers from it with a citation", async () => {
    const up = await alice.post("/api/documents").attach("file", sample("acme-pricing-policy-v1.pdf"), "acme-pricing-policy-v1.pdf").expect(202);
    v1 = up.body.document;
    expect(v1.status).toBe("processing");
    await docs.queue.idle();

    const { body } = await alice.get(`/api/documents/${v1.id}`).expect(200);
    expect(body.document.status).toBe("ready");
    expect(body.document.pageCount).toBe(3);
    expect(body.document.chunkCount).toBeGreaterThan(1);

    const a = await ask(alice, "How long is the refund window for a full refund?");
    expect(a.grounding).toBe("grounded");
    expect(a.content).toMatch(/14 days/);
    expect(a.citations[0]).toMatchObject({ title: "acme-pricing-policy-v1", version: 1, pageStart: 2 });
  });

  it("says so instead of guessing when the answer isn't in the documents", async () => {
    const a = await ask(alice, "Who won the football world cup?");
    expect(a.grounding).toBe("not_found");
    expect(a.citations).toEqual([]);
  });

  it("rejects duplicates and unsupported files", async () => {
    await alice.post("/api/documents").attach("file", sample("acme-pricing-policy-v1.pdf"), "copy.pdf").expect(409);
    await alice.post("/api/documents").attach("file", Buffer.from("MZ\x00\x00binary"), "evil.exe").expect(415);
    await alice.post("/api/documents").attach("file", Buffer.from("not a pdf"), "fake.pdf").expect(400);
  });

  it("never shows one user's documents or answers to another", async () => {
    expect((await bob.get("/api/documents").expect(200)).body.documents).toEqual([]);
    await bob.get(`/api/documents/${v1.id}`).expect(404);
    await bob.get(`/api/documents/${v1.id}/chunks`).expect(404);
    await bob.delete(`/api/documents/${v1.id}`).expect(404);
    const a = await ask(bob, "How long is the refund window?");
    expect(a.grounding).toBe("no_documents");

    // Even with documents of his own, Bob's retrieval can't reach Alice's chunks.
    await bob.post("/api/documents").attach("file", sample("vendor-contract.docx"), "vendor-contract.docx").expect(202);
    await docs.queue.idle();
    const b = await ask(bob, "How long is the refund window for a full refund?");
    expect(b.citations.every((c: any) => c.title === "vendor-contract")).toBe(true);
    expect(b.content).not.toMatch(/14 days/);

    const convs = (await alice.get("/api/conversations").expect(200)).body.conversations;
    await bob.get(`/api/conversations/${convs[0].id}`).expect(404);
  });

  it("flags documents that contain prompt-injection text", async () => {
    const list = (await bob.get("/api/documents")).body.documents;
    expect(list[0].warnings.join(" ")).toMatch(/instructions to an AI/);
  });

  it("detects a likely new version and answers only from it once processed", async () => {
    const before = await ask(alice, "How much does the Team tier with 100 GB storage cost?");
    expect(before.content).toMatch(/\$12/);

    const cand = await alice.get("/api/documents/version-candidate").query({ filename: "acme-pricing-policy-v2.pdf" }).expect(200);
    expect(cand.body.candidate.familyId).toBe(v1.familyId);

    await alice
      .post("/api/documents")
      .field("replacesFamilyId", v1.familyId)
      .attach("file", sample("acme-pricing-policy-v2.pdf"), "acme-pricing-policy-v2.pdf")
      .expect(202);
    await docs.queue.idle();

    const list = (await alice.get("/api/documents")).body.documents;
    const fam = list.filter((d: any) => d.familyId === v1.familyId);
    expect(fam.map((d: any) => [d.version, d.isCurrent])).toEqual([[2, true], [1, false]]);
    // Old version's content is purged, not just hidden.
    expect(db.prepare("SELECT COUNT(*) n FROM chunks WHERE document_id = ?").get(v1.id)).toEqual({ n: 0 });

    const after = await ask(alice, "How much does the Team tier with 100 GB storage cost?");
    expect(after.content).toMatch(/\$15/);
    expect(after.content).not.toMatch(/\$12/);
    expect(after.citations.every((c: any) => c.version === 2)).toBe(true);

    // The earlier answer still exists but its citation is marked as coming from an outdated version.
    const conv = (await alice.get(`/api/conversations/${before.conversationId}`)).body;
    const oldAnswer = conv.messages.find((m: any) => m.role === "assistant" && /\$12/.test(m.content));
    expect(oldAnswer.citations[0].stale).toBe(true);
  });

  it("hard-deletes a document, its index, and answers derived from it", async () => {
    const current = (await alice.get("/api/documents")).body.documents.find((d: any) => d.isCurrent);
    const a = await ask(alice, "What is the non-profit discount?");
    expect(a.content).toMatch(/40%/);

    const del = await alice.delete(`/api/documents/${current.id}`).expect(200);
    expect(del.body.deleted).toBe(2); // both versions
    expect(del.body.redactedAnswers).toBeGreaterThan(0);

    expect((await alice.get("/api/documents")).body.documents).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) n FROM chunks WHERE user_id = (SELECT id FROM users WHERE email='alice@example.com')").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) n FROM chunks_fts WHERE text LIKE '%non-profit%'").get()).toEqual({ n: 0 });

    const conv = (await alice.get(`/api/conversations/${a.conversationId}`)).body;
    for (const m of conv.messages.filter((m: any) => m.role === "assistant")) {
      expect(m.content).not.toMatch(/40%/);
      expect(m.grounding).toBe("redacted");
    }
    const after = await ask(alice, "What is the non-profit discount?");
    expect(after.grounding).toBe("no_documents");
  });

  it("deletes the whole account and everything in it", async () => {
    await bob.delete("/api/auth/me").send({ password: "correct-horse-1" }).expect(200);
    expect(db.prepare("SELECT COUNT(*) n FROM documents").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) n FROM chunks_fts").get()).toEqual({ n: 0 });
    await bob.get("/api/documents").expect(401);
  });
});
