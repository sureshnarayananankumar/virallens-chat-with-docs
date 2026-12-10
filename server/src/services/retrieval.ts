import type { DB } from "../db.js";
import type { AIProvider } from "../ai/types.js";
import { config } from "../config.js";

export interface Hit {
  chunkId: string;
  documentId: string;
  familyId: string;
  title: string;
  version: number;
  pageStart: number;
  pageEnd: number;
  kind: string;
  text: string;
  similarity: number;
  score: number;
}

const STOP = new Set(
  "a an and are as at be but by can could did do does for from had has have how i if in into is it its me my of on or our should so than that the their them then there these they this to was we were what when where which who whom why will with would you your about tell please give show list find any all".split(" ")
);

/** Turn a question into a safe FTS5 query: quoted terms OR'ed together. */
export function ftsQuery(q: string) {
  const terms = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.\-/%$]*/gu) ?? [])]
    .map((t) => t.replace(/[.\-/%$]+$/, ""))
    .filter((t) => t.length > 1 && !STOP.has(t))
    .slice(0, 20);
  return terms.length ? terms.map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ") : null;
}

function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

/**
 * Hybrid retrieval: dense vectors (meaning) + BM25 keywords (exact figures, codes, names),
 * fused with Reciprocal Rank Fusion. Every query is hard-scoped to the caller's user_id
 * and to the *current* version of each document.
 */
export async function retrieve(
  db: DB,
  ai: AIProvider,
  userId: string,
  query: string,
  documentIds?: string[]
): Promise<Hit[]> {
  const docFilter = documentIds?.length ? `AND d.id IN (${documentIds.map(() => "?").join(",")})` : "";
  const docArgs = documentIds?.length ? documentIds : [];

  // ── dense ──
  const [qv] = await ai.embed([query], "query");
  const rows = db
    .prepare(
      `SELECT c.id, c.embedding FROM chunks c
       JOIN documents d ON d.id = c.document_id
       WHERE c.user_id = ? AND d.user_id = ? AND d.is_current = 1 AND d.status = 'ready' AND c.embed_model = ? ${docFilter}`
    )
    .all(userId, userId, ai.embedModel, ...docArgs) as { id: string; embedding: Buffer }[];

  const sims = new Map<string, number>();
  const dense = rows
    .map((r) => {
      const v = new Float32Array(r.embedding.buffer, r.embedding.byteOffset, r.embedding.byteLength / 4);
      const s = dot(qv, v);
      sims.set(r.id, s);
      return { id: r.id, s };
    })
    .filter((r) => r.s >= config.rag.minSimilarity)
    .sort((a, b) => b.s - a.s)
    .slice(0, config.rag.candidates);

  // ── keyword ──
  let sparse: { id: string }[] = [];
  const fq = ftsQuery(query);
  if (fq) {
    try {
      sparse = db
        .prepare(
          `SELECT f.chunk_id AS id FROM chunks_fts f
           JOIN chunks c ON c.id = f.chunk_id
           JOIN documents d ON d.id = c.document_id
           WHERE chunks_fts MATCH ? AND f.user_id = ? AND d.user_id = ? AND d.is_current = 1 AND d.status = 'ready' ${docFilter}
           ORDER BY bm25(chunks_fts) LIMIT ?`
        )
        .all(fq, userId, userId, ...docArgs, config.rag.candidates) as { id: string }[];
    } catch {
      sparse = [];
    }
  }

  // ── fuse (RRF, k=60) ──
  const fused = new Map<string, number>();
  dense.forEach((r, i) => fused.set(r.id, (fused.get(r.id) ?? 0) + 1 / (60 + i)));
  sparse.forEach((r, i) => fused.set(r.id, (fused.get(r.id) ?? 0) + 1 / (60 + i)));
  const top = [...fused].sort((a, b) => b[1] - a[1]).slice(0, config.rag.topK);
  if (!top.length) return [];

  const ids = top.map(([cid]) => cid);
  const details = db
    .prepare(
      `SELECT c.id AS chunkId, c.document_id AS documentId, d.family_id AS familyId, d.title, d.version,
              c.page_start AS pageStart, c.page_end AS pageEnd, c.kind, c.text
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.user_id = ? AND c.id IN (${ids.map(() => "?").join(",")})`
    )
    .all(userId, ...ids) as Omit<Hit, "similarity" | "score">[];
  const byId = new Map(details.map((d) => [d.chunkId, d]));
  return top
    .filter(([cid]) => byId.has(cid))
    .map(([cid, score]) => ({ ...byId.get(cid)!, similarity: sims.get(cid) ?? 0, score }));
}
