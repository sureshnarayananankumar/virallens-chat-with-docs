"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Square, Plus, LogOut, Menu, X, Trash2, MessageSquare, Files, Loader2, UserRound } from "lucide-react";
import { api, ApiError, streamChat, timeAgo, type Citation, type Conversation, type Doc, type Message, type User } from "@/lib/api";
import { Logo } from "@/components/Logo";
import { Library, groupFamilies } from "@/components/Library";
import { Drawer, type DrawerState } from "@/components/Drawer";
import { Answer } from "@/components/Answer";
import { GroundingBadge } from "@/components/Grounding";
import { Modal } from "@/components/Modal";

type Toast = { id: number; text: string; tone: "info" | "error" };
type VersionPrompt = { file: File; candidate: Doc; resolve: (choice: "replace" | "separate" | "skip") => void };
type DeletePrompt = { doc: Doc; scope: "all" | "version"; versions: number };

export default function AppPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [convId, setConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [tab, setTab] = useState<"docs" | "chats">("docs");
  const [navOpen, setNavOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [versionPrompt, setVersionPrompt] = useState<VersionPrompt | null>(null);
  const [deletePrompt, setDeletePrompt] = useState<DeletePrompt | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 8000 : 5000);
  }, []);

  const handleAuthError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) {
        router.replace("/login");
        return true;
      }
      return false;
    },
    [router]
  );

  const loadDocs = useCallback(async () => {
    try {
      setDocs((await api.documents()).documents);
    } catch (e) {
      handleAuthError(e);
    }
  }, [handleAuthError]);

  const loadConvs = useCallback(async () => {
    try {
      setConvs((await api.conversations()).conversations);
    } catch (e) {
      handleAuthError(e);
    }
  }, [handleAuthError]);

  useEffect(() => {
    api
      .me()
      .then(({ user }) => {
        setUser(user);
        loadDocs();
        loadConvs();
      })
      .catch(() => router.replace("/login"));
  }, [router, loadDocs, loadConvs]);

  // Poll while anything is processing or a fresh document is still getting its summary.
  const needsPoll = docs.some((d) => d.status === "processing" || (d.status === "ready" && !d.summary && Date.now() - d.createdAt < 120_000));
  useEffect(() => {
    if (!needsPoll) return;
    const t = setInterval(loadDocs, 2000);
    return () => clearInterval(t);
  }, [needsPoll, loadDocs]);

  // Announce state changes from polling (ready / failed).
  const prevDocs = useRef<Map<string, Doc["status"]>>(new Map());
  useEffect(() => {
    for (const d of docs) {
      const before = prevDocs.current.get(d.id);
      if (before === "processing" && d.status === "ready" && d.version > 1) refreshConv.current?.();
      if (before === "processing" && d.status === "ready")
        toast(d.version > 1 ? `"${d.title}" v${d.version} is ready. Answers now use this version only.` : `"${d.title}" is ready to ask about.`);
      if (before === "processing" && d.status === "failed") toast(`"${d.title}" couldn't be processed: ${d.error}`, "error");
    }
    prevDocs.current = new Map(docs.map((d) => [d.id, d.status]));
    // keep drawer doc fresh
    setDrawer((s) => (s?.kind === "document" ? { kind: "document", doc: docs.find((d) => d.id === s.doc.id) ?? s.doc } : s));
    // drop selections for docs that are no longer current
    setSelected((sel) => {
      const ok = new Set(docs.filter((d) => d.isCurrent).map((d) => d.id));
      const next = new Set([...sel].filter((id) => ok.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [docs, toast]);

  const families = useMemo(() => groupFamilies(docs), [docs]);

  // When a new version lands, reload the open conversation so older citations show as outdated.
  const refreshConv = useRef<(() => void) | null>(null);
  refreshConv.current = () => {
    if (convId && !streaming) openConversation(convId, false);
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  /* ───────────── uploads ───────────── */

  async function onFiles(files: File[]) {
    for (const file of files) {
      let replaces: string | undefined;
      try {
        const { candidate } = await api.versionCandidate(file.name);
        if (candidate) {
          const choice = await new Promise<"replace" | "separate" | "skip">((resolve) => setVersionPrompt({ file, candidate, resolve }));
          setVersionPrompt(null);
          if (choice === "skip") continue;
          if (choice === "replace") replaces = candidate.familyId;
        }
        await api.upload(file, replaces);
        await loadDocs();
      } catch (e) {
        if (handleAuthError(e)) return;
        toast(`${file.name}: ${e instanceof Error ? e.message : "upload failed"}`, "error");
      }
    }
  }

  async function confirmDelete() {
    if (!deletePrompt) return;
    const { doc, scope } = deletePrompt;
    setDeletePrompt(null);
    try {
      const r = await api.deleteDocument(doc.id, scope);
      toast(
        `Deleted "${doc.title}"${scope === "version" ? ` v${doc.version}` : ""}.` +
          (r.redactedAnswers ? ` ${r.redactedAnswers} answer${r.redactedAnswers > 1 ? "s" : ""} that relied on it ${r.redactedAnswers > 1 ? "were" : "was"} removed too.` : "")
      );
      if (drawer?.kind === "document" && drawer.doc.familyId === doc.familyId) setDrawer(null);
      await loadDocs();
      if (convId) openConversation(convId, false);
    } catch (e) {
      if (!handleAuthError(e)) toast(e instanceof Error ? e.message : "Delete failed", "error");
    }
  }

  /* ───────────── chat ───────────── */

  async function openConversation(id: string, closeNav = true) {
    abortRef.current?.abort();
    try {
      const { messages } = await api.conversation(id);
      setConvId(id);
      setMessages(messages);
      setDrawer(null);
      if (closeNav) setNavOpen(false);
    } catch (e) {
      if (!handleAuthError(e)) toast("Couldn't open that conversation.", "error");
    }
  }

  function newChat() {
    abortRef.current?.abort();
    setConvId(null);
    setMessages([]);
    setDrawer(null);
    setNavOpen(false);
    inputRef.current?.focus();
  }

  async function ask(question: string, onlyDocs?: string[]) {
    const q = question.trim();
    if (!q || streaming) return;
    setInput("");
    const tmpUser: Message = { id: `u-${Date.now()}`, role: "user", content: q, citations: [], grounding: null, createdAt: Date.now() };
    const tmpId = `a-${Date.now()}`;
    const tmpAsst: Message = { id: tmpId, role: "assistant", content: "", citations: [], grounding: null, createdAt: Date.now(), pending: true };
    setMessages((m) => [...m, tmpUser, tmpAsst]);
    setStreaming(true);
    const ac = new AbortController();
    abortRef.current = ac;
    let sources: Citation[] = [];
    const patch = (p: Partial<Message>) => setMessages((m) => m.map((x) => (x.id === tmpId ? { ...x, ...p } : x)));
    const scope = onlyDocs ?? (selected.size ? [...selected] : undefined);

    try {
      await streamChat(
        { message: q, conversationId: convId ?? undefined, documentIds: scope },
        {
          onMeta: (m) => {
            if (!convId) setConvId(m.conversationId);
          },
          onSources: (s) => {
            sources = s;
            patch({ citations: s });
          },
          onToken: (t) => setMessages((m) => m.map((x) => (x.id === tmpId ? { ...x, content: x.content + t } : x))),
          onDone: (d) => {
            patch({ id: d.messageId, content: d.content, citations: d.citations, grounding: d.grounding, pending: false });
            loadConvs();
          },
          onError: (err) => patch({ pending: false, error: err }),
        },
        ac.signal
      );
    } catch (e) {
      if (ac.signal.aborted) {
        patch({ pending: false, error: "Stopped." });
      } else if (!handleAuthError(e)) {
        patch({ pending: false, error: e instanceof Error ? e.message : "Something went wrong." });
      }
    } finally {
      setStreaming(false);
      void sources;
    }
  }

  const readyDocs = docs.filter((d) => d.isCurrent && d.status === "ready");
  const starter = readyDocs.flatMap((d) => d.suggestedQuestions.slice(0, 2).map((q) => ({ q, d }))).slice(0, 4);
  const scopeLabel = selected.size
    ? `Searching ${selected.size} selected document${selected.size > 1 ? "s" : ""}`
    : readyDocs.length
      ? `Searching all ${readyDocs.length} document${readyDocs.length > 1 ? "s" : ""}`
      : "No documents yet";

  if (!user) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted">
        <Loader2 className="animate-spin" aria-label="Loading" />
      </div>
    );
  }

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col bg-paper">
      <div className="flex items-center justify-between px-4 py-4">
        <Logo href="/app" />
        <button className="rounded-lg p-1.5 text-muted hover:text-ink lg:hidden" onClick={() => setNavOpen(false)} aria-label="Close menu">
          <X size={18} />
        </button>
      </div>
      <div className="mx-3 mb-3 grid grid-cols-2 rounded-xl bg-ink/6 p-1 text-sm" role="tablist">
        {(["docs", "chats"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium ${tab === t ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}
          >
            {t === "docs" ? <Files size={15} aria-hidden /> : <MessageSquare size={15} aria-hidden />}
            {t === "docs" ? "Library" : "Chats"}
          </button>
        ))}
      </div>

      {tab === "docs" ? (
        <Library
          families={families}
          selected={selected}
          openId={drawer?.kind === "document" ? drawer.doc.id : null}
          onToggleSelect={(id) =>
            setSelected((s) => {
              const n = new Set(s);
              if (n.has(id)) n.delete(id);
              else n.add(id);
              return n;
            })
          }
          onFiles={onFiles}
          onOpen={(d) => {
            setDrawer({ kind: "document", doc: d });
            setNavOpen(false);
          }}
          onDelete={(d, scope) =>
            setDeletePrompt({ doc: d, scope, versions: scope === "all" ? docs.filter((x) => x.familyId === d.familyId).length : 1 })
          }
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <button onClick={newChat} className="mx-3 flex items-center justify-center gap-2 rounded-xl border border-line bg-white py-2 text-sm font-medium hover:border-ink">
            <Plus size={15} aria-hidden /> New chat
          </button>
          <ul className="mt-3 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
            {convs.length === 0 && <li className="px-2 py-4 text-sm text-muted">Your conversations will appear here.</li>}
            {convs.map((c) => (
              <li key={c.id} className={`group flex items-center rounded-xl ${c.id === convId ? "bg-white ring-1 ring-line" : "hover:bg-white/70"}`}>
                <button onClick={() => openConversation(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                  <span className="block truncate text-sm">{c.title}</span>
                  <span className="text-xs text-muted">{timeAgo(c.updatedAt)}</span>
                </button>
                <button
                  aria-label={`Delete conversation ${c.title}`}
                  onClick={async () => {
                    await api.deleteConversation(c.id);
                    if (c.id === convId) newChat();
                    loadConvs();
                  }}
                  className="mr-1 rounded-lg p-1.5 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border-t border-line px-3 py-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <button onClick={() => setAccountOpen(true)} className="rounded-lg p-1.5 text-muted hover:text-ink" aria-label="Account settings">
            <UserRound size={16} />
          </button>
          <button
            onClick={async () => {
              await api.logout();
              router.replace("/login");
            }}
            className="rounded-lg p-1.5 text-muted hover:text-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* sidebar */}
      <div className="hidden w-[19rem] shrink-0 border-r border-line lg:block">{sidebar}</div>
      {navOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setNavOpen(false)} />
          <div className="drawer-in absolute inset-y-0 left-0 w-[85vw] max-w-[20rem] shadow-xl">{sidebar}</div>
        </div>
      )}

      {/* chat */}
      <main className="flex min-w-0 flex-1 flex-col bg-sheet">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3 lg:hidden">
          <button onClick={() => setNavOpen(true)} className="rounded-lg p-1.5" aria-label="Open menu">
            <Menu size={20} />
          </button>
          <span className="truncate text-sm font-medium">{convs.find((c) => c.id === convId)?.title ?? "New chat"}</span>
          <button onClick={newChat} className="ml-auto rounded-lg p-1.5" aria-label="New chat">
            <Plus size={20} />
          </button>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[46rem] px-5 py-8">
            {messages.length === 0 ? (
              <div className="pt-[8vh]">
                <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                  {readyDocs.length ? "What do you need to know?" : "Start by uploading a document."}
                </h1>
                <p className="mt-3 max-w-xl leading-relaxed text-ink-soft">
                  {readyDocs.length
                    ? "Answers come only from your documents. Click a yellow number to read the exact passage behind it."
                    : "Add a PDF, Word file or text file from the Library. Cited reads it, indexes it, and suggests questions to start with."}
                </p>
                {!readyDocs.length && (
                  <button onClick={() => { setTab("docs"); setNavOpen(true); }} className="mt-6 rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-white lg:hidden">
                    Open the Library
                  </button>
                )}
                {starter.length > 0 && (
                  <ul className="mt-8 grid gap-2 sm:grid-cols-2">
                    {starter.map(({ q, d }) => (
                      <li key={q}>
                        <button onClick={() => ask(q)} className="h-full w-full rounded-2xl border border-line p-4 text-left hover:border-ink">
                          <span className="block text-[0.95rem] leading-snug">{q}</span>
                          <span className="mt-2 block truncate text-xs text-muted">From {d.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <ol className="space-y-8">
                {messages.map((m) =>
                  m.role === "user" ? (
                    <li key={m.id} className="flex justify-end">
                      <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-white">{m.content}</p>
                    </li>
                  ) : (
                    <li key={m.id}>
                      {m.pending && !m.content ? (
                        <p className="flex items-center gap-2 text-sm text-muted">
                          <Loader2 size={15} className="animate-spin" aria-hidden />
                          {m.citations.length ? `Reading ${m.citations.length} passages…` : "Searching your documents…"}
                        </p>
                      ) : (
                        <Answer
                          content={m.content}
                          citations={m.citations}
                          streaming={m.pending}
                          activeN={drawer?.kind === "source" && drawer.citations === m.citations ? drawer.active : null}
                          onCite={(n) => setDrawer({ kind: "source", citations: m.citations, active: n, answer: m.content })}
                        />
                      )}
                      {m.error && <p className="mt-2 text-sm text-danger">{m.error}</p>}
                      {!m.pending && <GroundingBadge grounding={m.grounding} />}
                      {!m.pending && m.citations.some((c) => c.stale) && m.grounding !== "redacted" && (
                        <p className="mt-1 text-xs text-caution">Some sources here have since been replaced by a newer version.</p>
                      )}
                    </li>
                  )
                )}
              </ol>
            )}
          </div>
        </div>

        <div className="px-4 pb-4 sm:px-5">
          <form
            className="mx-auto max-w-[46rem]"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <div className="flex items-end gap-2 rounded-2xl border border-line bg-white p-2 focus-within:border-ink focus-within:ring-2 focus-within:ring-marker">
              <label htmlFor="q" className="sr-only">
                Ask a question
              </label>
              <textarea
                id="q"
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = Math.min(e.target.scrollHeight, 200) + "px";
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    ask(input);
                  }
                }}
                placeholder={readyDocs.length ? "Ask about your documents" : "Upload a document first"}
                className="max-h-[200px] min-h-[2.5rem] flex-1 resize-none bg-transparent px-2 py-2 outline-none placeholder:text-muted/70 focus-visible:outline-none"
              />
              {streaming ? (
                <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-xl bg-ink p-2.5 text-white" aria-label="Stop answering">
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button disabled={!input.trim()} className="rounded-xl bg-ink p-2.5 text-white disabled:opacity-30" aria-label="Send question">
                  <ArrowUp size={16} />
                </button>
              )}
            </div>
            <p className="mt-2 px-1 text-xs text-muted">
              {scopeLabel}
              {selected.size > 0 && (
                <>
                  {" "}
                  <button type="button" className="underline" onClick={() => setSelected(new Set())}>
                    Search all instead
                  </button>
                </>
              )}
            </p>
          </form>
        </div>
      </main>

      {/* evidence / document drawer */}
      {drawer && (
        <>
          <div className="fixed inset-0 z-30 bg-ink/30 xl:hidden" onClick={() => setDrawer(null)} />
          <div className="fixed inset-y-0 right-0 z-40 w-[min(92vw,26rem)] shadow-xl xl:static xl:z-auto xl:w-[26rem] xl:shrink-0 xl:shadow-none">
            <Drawer
              state={drawer}
              onClose={() => setDrawer(null)}
              onPick={(n) => setDrawer((s) => (s?.kind === "source" ? { ...s, active: n } : s))}
              onAsk={(q, d) => {
                setDrawer(null);
                newChat();
                setTimeout(() => ask(q, [d.id]), 0);
              }}
            />
          </div>
        </>
      )}

      {/* version prompt */}
      <Modal open={!!versionPrompt} onClose={() => versionPrompt?.resolve("skip")} title="Is this a newer version?">
        {versionPrompt && (
          <>
            <p className="leading-relaxed text-ink-soft">
              <strong className="font-medium text-ink">{versionPrompt.file.name}</strong> looks like a new version of{" "}
              <strong className="font-medium text-ink">
                {versionPrompt.candidate.title} (v{versionPrompt.candidate.version})
              </strong>
              .
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              If you replace it, answers keep using v{versionPrompt.candidate.version} until the new file is ready, then use only the new one. The old version&apos;s text is
              deleted.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <button onClick={() => versionPrompt.resolve("replace")} className="rounded-xl bg-ink py-2.5 font-medium text-white hover:bg-ink-soft">
                Replace with v{versionPrompt.candidate.version + 1}
              </button>
              <button onClick={() => versionPrompt.resolve("separate")} className="rounded-xl border border-line py-2.5 font-medium hover:border-ink">
                Keep both as separate documents
              </button>
              <button onClick={() => versionPrompt.resolve("skip")} className="py-2 text-sm text-muted hover:text-ink">
                Don&apos;t upload
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* delete prompt */}
      <Modal open={!!deletePrompt} onClose={() => setDeletePrompt(null)} title={deletePrompt?.scope === "version" ? "Remove this version?" : "Delete this document?"}>
        {deletePrompt && (
          <>
            <p className="leading-relaxed text-ink-soft">
              {deletePrompt.scope === "version" ? (
                <>
                  Removes v{deletePrompt.doc.version} of <strong className="font-medium text-ink">{deletePrompt.doc.title}</strong> from your history, along with any answers that cited it.
                </>
              ) : (
                <>
                  Permanently deletes <strong className="font-medium text-ink">{deletePrompt.doc.title}</strong>
                  {deletePrompt.versions > 1 ? ` and all ${deletePrompt.versions} versions` : ""}: its text, search index, and every past answer that relied on it.
                </>
              )}
            </p>
            <p className="mt-2 text-sm text-muted">This can&apos;t be undone.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setDeletePrompt(null)} className="rounded-xl px-4 py-2.5 font-medium text-ink-soft hover:text-ink">
                Keep it
              </button>
              <button onClick={confirmDelete} className="rounded-xl bg-danger px-4 py-2.5 font-medium text-white hover:opacity-90">
                Delete
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* account */}
      <Modal open={accountOpen} onClose={() => setAccountOpen(false)} title="Delete your account">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const pw = String(new FormData(e.currentTarget).get("password"));
            try {
              await api.deleteAccount(pw);
              router.replace("/");
            } catch (err) {
              toast(err instanceof Error ? err.message : "Couldn't delete account", "error");
            }
          }}
        >
          <p className="leading-relaxed text-ink-soft">
            Deletes your account, every document, and every conversation. Nothing is kept. Enter your password to confirm.
          </p>
          <label className="mt-4 block text-sm font-medium">
            Password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className="mt-1.5 block w-full rounded-xl border border-line px-3.5 py-2.5 focus:border-ink focus:outline-none focus:ring-2 focus:ring-marker"
            />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setAccountOpen(false)} className="rounded-xl px-4 py-2.5 font-medium text-ink-soft hover:text-ink">
              Cancel
            </button>
            <button className="rounded-xl bg-danger px-4 py-2.5 font-medium text-white hover:opacity-90">Delete everything</button>
          </div>
        </form>
      </Modal>

      {/* toasts */}
      <div className="pointer-events-none fixed right-4 top-4 z-50 flex w-[min(92vw,24rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <p
            key={t.id}
            className={`drawer-in pointer-events-auto rounded-xl px-4 py-3 text-sm shadow-lg ${t.tone === "error" ? "bg-danger text-white" : "bg-ink text-white"}`}
          >
            {t.text}
          </p>
        ))}
      </div>
    </div>
  );
}
