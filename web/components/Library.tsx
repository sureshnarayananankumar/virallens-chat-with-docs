"use client";

import { useRef, useState } from "react";
import { FileText, Loader2, Upload, TriangleAlert, CircleX, History, ChevronDown, Trash2 } from "lucide-react";
import { type Doc, fmtBytes, timeAgo } from "@/lib/api";

export type Family = { current: Doc; history: Doc[]; processing: Doc | null };

export function groupFamilies(docs: Doc[]): Family[] {
  const by = new Map<string, Doc[]>();
  for (const d of docs) by.set(d.familyId, [...(by.get(d.familyId) ?? []), d]);
  const fams: Family[] = [];
  for (const list of by.values()) {
    list.sort((a, b) => b.version - a.version);
    const current = list.find((d) => d.isCurrent) ?? list[0];
    const processing = list.find((d) => d.status === "processing" && d.id !== current.id) ?? null;
    const history = list.filter((d) => d.id !== current.id && d.id !== processing?.id);
    fams.push({ current, history, processing });
  }
  return fams.sort((a, b) => Math.max(b.current.createdAt, b.processing?.createdAt ?? 0) - Math.max(a.current.createdAt, a.processing?.createdAt ?? 0));
}

export function Library({
  families,
  selected,
  onToggleSelect,
  onFiles,
  onOpen,
  onDelete,
  openId,
}: {
  families: Family[];
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onFiles: (files: File[]) => void;
  onOpen: (d: Doc) => void;
  onDelete: (d: Doc, scope: "all" | "version") => void;
  openId: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          onFiles([...e.dataTransfer.files]);
        }}
        className={`mx-3 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${drag ? "border-ink bg-marker/40" : "border-line"}`}
      >
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="inline-flex items-center gap-2 rounded-xl bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-ink-soft"
        >
          <Upload size={15} aria-hidden /> Upload documents
        </button>
        <p className="mt-2 text-xs text-muted">or drop files here. PDF, DOCX, TXT, MD, CSV. Max 25 MB.</p>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm"
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="mt-4 flex items-baseline justify-between px-4">
        <h2 className="text-sm font-semibold">Documents</h2>
        {families.length > 0 && (
          <span className="text-xs text-muted">{selected.size ? `Searching ${selected.size} of ${families.length}` : `Searching all ${families.length}`}</span>
        )}
      </div>

      <ul className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-4">
        {families.length === 0 && (
          <li className="px-2 py-6 text-sm leading-relaxed text-muted">
            Nothing here yet. Upload a contract, a policy or a report, then ask it a question.
          </li>
        )}
        {families.map(({ current: d, history, processing }) => {
          const ready = d.status === "ready";
          const isOpen = openId === d.id;
          return (
            <li key={d.familyId} className={`group rounded-xl ${isOpen ? "bg-white ring-1 ring-line" : "hover:bg-white/70"}`}>
              <div className="flex items-start gap-2 px-2 py-2">
                <input
                  type="checkbox"
                  aria-label={`Only search ${d.title}`}
                  title="Only search selected documents"
                  className="mt-1 size-4 shrink-0 accent-ink"
                  checked={selected.has(d.id)}
                  disabled={!ready}
                  onChange={() => onToggleSelect(d.id)}
                />
                <button type="button" onClick={() => onOpen(d)} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <FileText size={14} className="shrink-0 text-muted" aria-hidden />
                    <span className="truncate text-sm font-medium">{d.title}</span>
                    {d.version > 1 && <span className="shrink-0 rounded-md bg-ink/8 px-1.5 text-[0.7rem] font-semibold">v{d.version}</span>}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                    {d.status === "processing" && (
                      <>
                        <Loader2 size={12} className="animate-spin" aria-hidden /> Reading and indexing
                      </>
                    )}
                    {d.status === "failed" && (
                      <span className="flex items-center gap-1 text-danger">
                        <CircleX size={12} aria-hidden /> Couldn&apos;t process
                      </span>
                    )}
                    {ready && (
                      <>
                        {d.pageCount ? `${d.pageCount} pages, ` : ""}
                        {fmtBytes(d.sizeBytes)}
                        {d.warnings.length > 0 && <TriangleAlert size={12} className="text-caution" aria-label="Has warnings" />}
                      </>
                    )}
                  </span>
                  {processing && (
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-ink-soft">
                      <Loader2 size={12} className="animate-spin" aria-hidden /> v{processing.version} processing. Answers use v{d.version} until it&apos;s ready.
                    </span>
                  )}
                  {d.status === "failed" && d.error && <span className="mt-1 block text-xs leading-snug text-danger">{d.error}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(d, "all")}
                  aria-label={`Delete ${d.title}`}
                  className="rounded-lg p-1 text-muted opacity-0 hover:bg-danger/10 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {history.length > 0 && (
                <div className="px-2 pb-2 pl-8">
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === d.familyId ? null : d.familyId)}
                    className="flex items-center gap-1 text-xs text-muted hover:text-ink"
                    aria-expanded={expanded === d.familyId}
                  >
                    <History size={12} aria-hidden /> {history.length} earlier version{history.length > 1 ? "s" : ""}
                    <ChevronDown size={12} className={expanded === d.familyId ? "rotate-180" : ""} aria-hidden />
                  </button>
                  {expanded === d.familyId && (
                    <ul className="mt-1.5 space-y-1">
                      {history.map((h) => (
                        <li key={h.id} className="flex items-center justify-between gap-2 text-xs text-muted">
                          <span className="truncate">
                            v{h.version}, {h.filename}. {h.status === "failed" ? "Failed." : h.supersededAt ? `Replaced ${timeAgo(h.supersededAt)}, not searched.` : ""}
                          </span>
                          <button type="button" onClick={() => onDelete(h, "version")} className="shrink-0 underline hover:text-danger">
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
