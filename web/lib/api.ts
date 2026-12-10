export type User = { id: string; email: string; name: string };

export type Doc = {
  id: string;
  familyId: string;
  version: number;
  title: string;
  filename: string;
  sizeBytes: number;
  status: "processing" | "ready" | "failed";
  error: string | null;
  pageCount: number;
  chunkCount: number;
  isCurrent: boolean;
  warnings: string[];
  summary: string | null;
  suggestedQuestions: string[];
  createdAt: number;
  supersededAt: number | null;
};

export type Citation = {
  n: number;
  chunkId: string;
  documentId: string;
  familyId: string;
  title: string;
  version: number;
  pageStart: number;
  pageEnd: number;
  excerpt: string;
  stale?: boolean;
};

export type Grounding = "grounded" | "partial" | "not_found" | "unverified" | "no_documents" | "redacted";

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  grounding: Grounding | null;
  createdAt: number;
  pending?: boolean;
  error?: string;
};

export type Conversation = { id: string; title: string; createdAt: number; updatedAt: number };

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    headers: init.body instanceof FormData ? init.headers : { "content-type": "application/json", ...init.headers },
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) throw new ApiError(res.status >= 500 ? "The server isn't reachable right now. Try again in a moment." : "Unexpected response", res.status);
  }
  if (!res.ok) throw new ApiError(json.error ?? `Request failed (${res.status})`, res.status, json.code);
  return json as T;
}

export const api = {
  me: () => call<{ user: User }>("/auth/me"),
  signup: (b: { name: string; email: string; password: string }) => call<{ user: User }>("/auth/signup", { method: "POST", body: JSON.stringify(b) }),
  login: (b: { email: string; password: string }) => call<{ user: User }>("/auth/login", { method: "POST", body: JSON.stringify(b) }),
  logout: () => call("/auth/logout", { method: "POST" }),
  deleteAccount: (password: string) => call("/auth/me", { method: "DELETE", body: JSON.stringify({ password }) }),

  documents: () => call<{ documents: Doc[] }>("/documents"),
  versionCandidate: (filename: string) => call<{ candidate: Doc | null }>(`/documents/version-candidate?filename=${encodeURIComponent(filename)}`),
  upload: (file: File, replacesFamilyId?: string) => {
    const fd = new FormData();
    if (replacesFamilyId) fd.append("replacesFamilyId", replacesFamilyId);
    fd.append("file", file);
    return call<{ document: Doc }>("/documents", { method: "POST", body: fd });
  },
  deleteDocument: (id: string, scope: "all" | "version" = "all") =>
    call<{ deleted: number; redactedAnswers: number }>(`/documents/${id}?scope=${scope}`, { method: "DELETE" }),
  chunks: (id: string) => call<{ chunks: { id: string; ordinal: number; pageStart: number; pageEnd: number; kind: string; text: string }[] }>(`/documents/${id}/chunks`),

  conversations: () => call<{ conversations: Conversation[] }>("/conversations"),
  conversation: (id: string) => call<{ conversation: Conversation; messages: Message[] }>(`/conversations/${id}`),
  deleteConversation: (id: string) => call(`/conversations/${id}`, { method: "DELETE" }),
};

export type StreamHandlers = {
  onMeta?: (m: { conversationId: string; userMessageId: string }) => void;
  onSources?: (s: Citation[]) => void;
  onToken?: (t: string) => void;
  onNotFound?: () => void;
  onDone?: (d: { messageId: string; content: string; grounding: Grounding; citations: Citation[] }) => void;
  onError?: (e: string) => void;
};

/** POST /api/chat and read its Server-Sent Events stream. */
export async function streamChat(body: { message: string; conversationId?: string; documentIds?: string[] }, h: StreamHandlers, signal?: AbortSignal) {
  const res = await fetch("/api/chat", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {}
    throw new ApiError(msg, res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = block.match(/^event: (.+)$/m)?.[1];
      const raw = block.match(/^data: (.+)$/m)?.[1];
      if (!ev || !raw) continue;
      const data = JSON.parse(raw);
      if (ev === "meta") h.onMeta?.(data);
      else if (ev === "sources") h.onSources?.(data.sources);
      else if (ev === "token") h.onToken?.(data.t);
      else if (ev === "status" && data.notFound) h.onNotFound?.();
      else if (ev === "done") {
        finished = true;
        h.onDone?.(data);
      } else if (ev === "error") {
        finished = true;
        h.onError?.(data.error);
      }
    }
  }
  if (!finished) h.onError?.("The connection dropped before the answer finished. Try asking again.");
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);
export const fmtPages = (c: Pick<Citation, "pageStart" | "pageEnd">) =>
  !c.pageStart ? null : c.pageEnd && c.pageEnd !== c.pageStart ? `Pages ${c.pageStart}–${c.pageEnd}` : `Page ${c.pageStart}`;
export const timeAgo = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
