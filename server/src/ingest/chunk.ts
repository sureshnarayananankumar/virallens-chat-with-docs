import type { Page } from "./extract.js";

export interface Chunk {
  ordinal: number;
  pageStart: number;
  pageEnd: number;
  kind: "text" | "table";
  text: string;
}

const TARGET = 1400; // chars (~350 tokens)
const MAX = 2200;
const OVERLAP = 250;

interface Block {
  page: number;
  kind: "text" | "table";
  text: string;
}

const isRow = (l: string) => (l.match(/ \| /g)?.length ?? 0) >= 1;

/** Split each page into paragraphs and table blocks (runs of " | " rows). */
function toBlocks(pages: Page[]): Block[] {
  const blocks: Block[] = [];
  for (const { page, text } of pages) {
    const lines = text.split("\n");
    let buf: string[] = [];
    let kind: Block["kind"] = "text";
    const flush = () => {
      const t = buf.join("\n").trim();
      if (t) blocks.push({ page, kind, text: t });
      buf = [];
    };
    for (const line of lines) {
      const rowKind: Block["kind"] = isRow(line) ? "table" : "text";
      if (!line.trim()) {
        if (kind === "text") flush();
        continue;
      }
      if (rowKind !== kind && buf.length) flush();
      kind = rowKind;
      buf.push(line);
    }
    flush();
  }
  return blocks;
}

/** Split a big table into pieces that each repeat the header row, so every chunk is self-describing. */
function splitTable(b: Block): Block[] {
  const rows = b.text.split("\n");
  const header = rows[0];
  const out: Block[] = [];
  let cur: string[] = [header];
  for (const r of rows.slice(1)) {
    if (cur.join("\n").length + r.length > TARGET && cur.length > 1) {
      out.push({ ...b, text: cur.join("\n") });
      cur = [header];
    }
    cur.push(r);
  }
  if (cur.length > 1 || !out.length) out.push({ ...b, text: cur.join("\n") });
  return out;
}

function splitLongText(b: Block): Block[] {
  if (b.text.length <= MAX) return [b];
  const sentences = b.text.split(/(?<=[.!?;:])\s+/);
  const out: Block[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + " " + s).length > TARGET && cur) {
      out.push({ ...b, text: cur.trim() });
      cur = "";
    }
    // Pathological single "sentence" (no punctuation): hard wrap.
    if (s.length > MAX) {
      for (let i = 0; i < s.length; i += TARGET) out.push({ ...b, text: s.slice(i, i + TARGET) });
      continue;
    }
    cur += " " + s;
  }
  if (cur.trim()) out.push({ ...b, text: cur.trim() });
  return out;
}

export function chunkPages(pages: Page[]): Chunk[] {
  const blocks = toBlocks(pages).flatMap((b) => (b.kind === "table" ? splitTable(b) : splitLongText(b)));
  const chunks: Chunk[] = [];
  let cur: Block[] = [];
  let len = 0;

  const emit = () => {
    if (!cur.length) return;
    chunks.push({
      ordinal: chunks.length,
      pageStart: cur[0].page,
      pageEnd: cur[cur.length - 1].page,
      kind: cur.some((b) => b.kind === "table") ? "table" : "text",
      text: cur.map((b) => b.text).join("\n\n"),
    });
  };

  for (const b of blocks) {
    // Tables get their own chunk so a row is never cut from its header.
    // New pages start a new chunk (unless the current one is tiny) so citations point at the right page.
    const newPage = cur.length > 0 && b.page !== cur[cur.length - 1].page && len >= 400;
    const startsFresh = (b.kind === "table" && len > 400) || cur.some((c) => c.kind === "table") || newPage;
    if (cur.length && (len + b.text.length > TARGET || startsFresh)) {
      emit();
      // Carry a short text tail forward as overlap so answers spanning a boundary survive.
      // A short preceding paragraph (often a heading or "the table below shows…") also
      // travels with a table, so the table chunk can be found by its topic.
      const tail = cur[cur.length - 1];
      const carry = tail.kind === "text" && tail.page === b.page && tail.text.length <= (b.kind === "table" ? 400 : OVERLAP);
      cur = carry ? [tail] : [];
      len = cur.reduce((n, c) => n + c.text.length, 0);
    }
    cur.push(b);
    len += b.text.length;
  }
  emit();
  return chunks;
}
