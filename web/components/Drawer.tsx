"use client";

import { useEffect, useState } from "react";
import { X, FileText, TriangleAlert, Loader2, MessageSquareText } from "lucide-react";
import { api, type Citation, type Doc, fmtBytes, fmtPages } from "@/lib/api";

export type DrawerState =
  | { kind: "source"; citations: Citation[]; active: number; answer: string }
  | { kind: "document"; doc: Doc }
  | null;

export function Drawer({
  state,
  onClose,
  onPick,
  onAsk,
}: {
  state: DrawerState;
  onClose: () => void;
  onPick: (n: number) => void;
  onAsk: (q: string, doc: Doc) => void;
}) {
  if (!state) return null;
  return (
    <aside
      key={state.kind === "source" ? `s-${state.active}-${state.citations[0]?.chunkId}` : `d-${state.doc.id}`}
      className="drawer-in flex h-full min-h-0 flex-col border-l border-line bg-sheet"
      aria-label={state.kind === "source" ? "Source passage" : "Document details"}
    >
      <div className="flex items-center justify-between px-5 pt-4">
        <h2 className="text-sm font-semibold">{state.kind === "source" ? "Where this comes from" : "Document"}</h2>
        <button onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label="Close panel">
          <X size={18} />
        </button>
      </div>
      {state.kind === "source" ? <SourceView citations={state.citations} active={state.active} answer={state.answer} onPick={onPick} /> : <DocView doc={state.doc} onAsk={onAsk} />}
    </aside>
  );
}

function SourceView({ citations, active, answer, onPick }: { citations: Citation[]; active: number; answer: string; onPick: (n: number) => void }) {
  const c = citations.find((x) => x.n === active) ?? citations[0];
  if (!c) return null;
  const pages = fmtPages(c);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {citations.length > 1 && (
        <div className="flex flex-wrap gap-1.5 px-5 pt-3" role="tablist" aria-label="Sources in this answer">
          {citations.map((x) => (
            <button key={x.n} role="tab" aria-selected={x.n === c.n} aria-pressed={x.n === c.n} onClick={() => onPick(x.n)} className={`cite ${x.stale ? "stale" : ""}`}>
              {x.n}
            </button>
          ))}
        </div>
      )}
      <div className="px-5 pt-4">
        <p className="flex items-center gap-2 font-medium">
          <FileText size={16} className="shrink-0 text-muted" aria-hidden />
          <span className="truncate">{c.title}</span>
          <span className="shrink-0 rounded-md bg-ink/8 px-1.5 text-xs font-semibold">v{c.version}</span>
        </p>
        <p className="mt-1 text-sm text-muted">{pages ?? "Passage from the document"}. Highlighted lines are the ones the answer relied on.</p>
        {c.stale && (
          <p className="mt-3 flex gap-2 rounded-xl bg-caution/10 px-3 py-2 text-sm text-caution">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
            This passage is from a version that has since been replaced or deleted. Ask again to get an answer from the current version.
          </p>
        )}
      </div>
      <div className="mx-5 mb-5 mt-4 min-h-0 flex-1 overflow-y-auto rounded-xl border-l-4 border-marker bg-paper p-4">
        <p className="excerpt text-ink">
          {highlight(c.excerpt, claimsFor(answer, c.n)).map((seg, i) =>
            seg.mark ? (
              <mark key={i} className="marker text-ink">
                {seg.text}
              </mark>
            ) : (
              <span key={i}>{seg.text}</span>
            )
          )}
        </p>
      </div>
    </div>
  );
}

function DocView({ doc, onAsk }: { doc: Doc; onAsk: (q: string, doc: Doc) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => setText(null), [doc.id]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-3">
      <p className="font-display text-xl font-semibold leading-tight tracking-tight">{doc.title}</p>
      <p className="mt-1 text-sm text-muted">
        Version {doc.version}. {doc.filename}, {fmtBytes(doc.sizeBytes)}
        {doc.pageCount ? `, ${doc.pageCount} pages` : ""}.
      </p>

      {doc.warnings.map((w) => (
        <p key={w} className="mt-4 flex gap-2 rounded-xl bg-caution/10 px-3 py-2.5 text-sm leading-snug text-caution">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          {w}
        </p>
      ))}

      {doc.status === "processing" && (
        <p className="mt-5 flex items-center gap-2 text-sm text-ink-soft">
          <Loader2 size={15} className="animate-spin" aria-hidden /> Reading and indexing this file. Long PDFs take a minute.
        </p>
      )}
      {doc.status === "failed" && <p className="mt-5 rounded-xl bg-danger/8 px-3 py-2.5 text-sm text-danger">{doc.error}</p>}

      {doc.status === "ready" && (
        <>
          <h3 className="mt-6 text-sm font-semibold">What&apos;s in it</h3>
          <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink-soft">{doc.summary ?? "The summary is still being written. Refresh in a moment."}</p>

          {doc.suggestedQuestions.length > 0 && (
            <>
              <h3 className="mt-6 text-sm font-semibold">Questions it can answer</h3>
              <ul className="mt-2 space-y-1.5">
                {doc.suggestedQuestions.map((q) => (
                  <li key={q}>
                    <button
                      onClick={() => onAsk(q, doc)}
                      className="flex w-full items-start gap-2 rounded-xl border border-line px-3 py-2 text-left text-sm hover:border-ink"
                    >
                      <MessageSquareText size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className="mt-6 text-sm font-semibold">Extracted text</h3>
          <p className="mt-1 text-sm text-muted">This is exactly what Cited searches. Check that tables came through.</p>
          {text === null ? (
            <button
              className="mt-2 inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm hover:border-ink"
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                try {
                  const { chunks } = await api.chunks(doc.id);
                  setText(chunks.map((c) => (c.pageStart ? `— page ${c.pageStart} —\n` : "") + c.text).join("\n\n"));
                } finally {
                  setLoading(false);
                }
              }}
            >
              {loading && <Loader2 size={14} className="animate-spin" aria-hidden />} Show extracted text
            </button>
          ) : (
            <pre className="excerpt mt-2 max-h-[28rem] overflow-y-auto rounded-xl bg-paper p-3 font-sans">{text}</pre>
          )}
        </>
      )}
    </div>
  );
}

/* ───────── evidence highlighting ───────── */

const STOP = new Set("the a an of to in and or is are was were be for on at by with as from that this it its their your our not no".split(" "));
const toks = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}$%.,]+/gu)?.map((t) => t.replace(/[.,]+$/, "")).filter((t) => t && !STOP.has(t)) ?? [];

/** The sentences of the answer that cite source n (a trailing "[1]" after the period belongs to the sentence before it). */
function claimsFor(answer: string, n: number) {
  const pieces = answer.split(/(?<=[.!?])[ \t]+|\n+/);
  const sentences: string[] = [];
  for (const p of pieces) {
    if (/^(\[\d+\])+[.,;]?$/.test(p.trim()) && sentences.length) sentences[sentences.length - 1] += " " + p;
    else sentences.push(p);
  }
  return sentences.filter((s) => s.includes(`[${n}]`)).map((s) => s.replace(/\[\d+\]/g, ""));
}

/** Re-flow PDF line wraps (keep table rows, headings and paragraph breaks) for readability. */
function reflow(text: string) {
  const lines = text.split("\n");
  const out: string[] = [];
  const isRow = (l: string) => / \| /.test(l);
  const isBlockStart = (l: string) => /^(#|-\s|\*\s|\d+(\.\d+)*\.?\s)/.test(l);
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && l.trim() && prev.trim() && !isRow(prev) && !isRow(l) && !isBlockStart(l) && !/[:]$/.test(prev) && prev.length > 40) {
      out[out.length - 1] = `${prev} ${l}`;
    } else out.push(l);
  }
  return out.join("\n");
}

/** Split an excerpt into segments, marking sentences/rows that share most of their content words with a claim. */
function highlight(excerpt: string, claims: string[]) {
  const text = reflow(excerpt);
  if (!claims.length) return [{ text, mark: false }];
  const claimToks = claims.map((c) => new Set(toks(c)));
  const parts = text.split(/(\n)/).flatMap((line) => (line === "\n" ? [line] : line.split(/(?<=[.!?;])[ \t]+/)));
  // Specific values ($12, 14, 25%, INR 4,50,000) are the strongest evidence that a line was used —
  // a table header shares words with the question but never the answer's figures.
  const isValue = (x: string) => /\d/.test(x);
  return parts.map((p, i) => {
    if (p === "\n" || !p.trim()) return { text: p, mark: false };
    const t = toks(p);
    const sep = parts[i + 1] === "\n" || i === parts.length - 1 ? "" : " ";
    let mark = false;
    for (const ct of claimToks) {
      if (!t.length) break;
      const shared = t.filter((x) => ct.has(x));
      const values = shared.filter(isValue).length;
      const lineValues = t.filter(isValue).length;
      const ratio = shared.length / Math.min(t.length, ct.size || 1);
      if ((values > 0 && shared.length >= 2) || (ratio >= 0.5 && (lineValues === 0 || values > 0) && t.length >= 2)) mark = true;
    }
    return { text: p + sep, mark };
  });
}
