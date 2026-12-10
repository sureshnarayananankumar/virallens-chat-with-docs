import mammoth from "mammoth";
import { HttpError } from "../util.js";

export interface Page {
  /** 1-based page number; 0 for formats without pages (docx, txt, md) */
  page: number;
  text: string;
}

export interface Extracted {
  pages: Page[];
  pageCount: number;
  warnings: string[];
}

export type FileKind = "pdf" | "docx" | "text" | "csv";

export function detectKind(filename: string, buf: Buffer): FileKind {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const head = buf.subarray(0, 5).toString("latin1");
  if (head.startsWith("%PDF")) return "pdf";
  if (ext === "pdf") throw new HttpError(400, "This file is named .pdf but isn't a valid PDF.");
  if (ext === "docx") {
    if (buf[0] === 0x50 && buf[1] === 0x4b) return "docx";
    throw new HttpError(400, "This file is named .docx but isn't a valid Word document.");
  }
  if (["txt", "md", "markdown", "csv", "tsv", "json", "html", "htm"].includes(ext)) {
    if (buf.subarray(0, 4096).includes(0)) throw new HttpError(400, "This looks like a binary file, not text.");
    return ext === "csv" || ext === "tsv" ? "csv" : "text";
  }
  if (ext === "doc") throw new HttpError(415, "Old .doc files aren't supported — save as .docx or PDF.");
  throw new HttpError(415, "Unsupported file type. Upload PDF, DOCX, TXT, MD or CSV.");
}

export async function extract(kind: FileKind, buf: Buffer): Promise<Extracted> {
  switch (kind) {
    case "pdf":
      return extractPdf(buf);
    case "docx":
      return extractDocx(buf);
    case "csv":
      return { pages: [{ page: 0, text: csvToRows(buf.toString("utf8")) }], pageCount: 0, warnings: [] };
    default: {
      let text = buf.toString("utf8");
      if (/<\/?(html|body|table|div|p)[\s>]/i.test(text)) text = htmlToText(text);
      return { pages: [{ page: 0, text }], pageCount: 0, warnings: [] };
    }
  }
}

/* ─────────────────────────── PDF ─────────────────────────── */

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
}

async function extractPdf(buf: Buffer): Promise<Extracted> {
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc: any;
  let task: any;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    });
    doc = await task.promise;
  } catch (e: any) {
    if (e?.name === "PasswordException") throw new HttpError(422, "This PDF is password-protected. Remove the password and upload again.");
    throw new HttpError(422, "Couldn't read this PDF — it may be corrupted.");
  }

  const pages: Page[] = [];
  const warnings: string[] = [];
  let emptyPages = 0;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: Item[] = content.items
      // Whitespace-only items are pdfjs filling gaps; real gaps are measured from positions.
      .filter((i: any) => typeof i.str === "string" && i.str.trim().length > 0)
      .map((i: any) => ({
        str: i.str,
        x: i.transform[4],
        y: i.transform[5],
        w: i.width,
        size: Math.max(1, Math.hypot(i.transform[2], i.transform[3]) || i.height || 10),
      }));
    const text = layoutText(items);
    if (text.replace(/\s/g, "").length < 20) emptyPages++;
    pages.push({ page: p, text });
    page.cleanup();
  }
  await task.destroy();

  stripRepeatedHeaders(pages);

  const totalChars = pages.reduce((n, p) => n + p.text.replace(/\s/g, "").length, 0);
  if (totalChars < 40) {
    throw new HttpError(
      422,
      "This PDF has no selectable text (it looks scanned). OCR isn't supported yet — export a text-based PDF and try again."
    );
  }
  if (emptyPages > 0) {
    warnings.push(
      `${emptyPages} of ${doc.numPages} pages had no selectable text (scanned images or blank). Content on those pages can't be searched.`
    );
  }
  return { pages, pageCount: doc.numPages, warnings };
}

/**
 * Rebuild reading order from positioned text items. Items on the same baseline become
 * one line; wide horizontal gaps become " | " so table columns stay aligned in the text
 * the model sees ("Plan | Price | Seats") instead of being glued together.
 */
export function layoutText(items: Item[]): string {
  if (!items.length) return "";
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: { y: number; size: number; items: Item[] }[] = [];
  for (const it of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - it.y) <= Math.max(2, Math.min(line.size, it.size) * 0.45)) {
      line.items.push(it);
      line.size = Math.max(line.size, it.size);
    } else {
      lines.push({ y: it.y, size: it.size, items: [it] });
    }
  }

  const out: string[] = [];
  let prevY: number | null = null;
  let prevSize = 10;
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let s = "";
    let end: number | null = null;
    for (const it of line.items) {
      if (end !== null) {
        const gap = it.x - end;
        if (gap > Math.max(it.size * 0.9, 7)) s += " | ";
        else if (gap > it.size * 0.12 && !s.endsWith(" ") && !it.str.startsWith(" ")) s += " ";
      }
      s += it.str;
      end = it.x + it.w;
    }
    s = s.replace(/[ \t]+/g, " ").trim();
    if (!s) continue;
    if (prevY !== null && prevY - line.y > Math.max(prevSize, line.size) * 1.9) out.push("");
    out.push(s);
    prevY = line.y;
    prevSize = line.size;
  }
  return out.join("\n");
}

/** Drop running headers/footers ("Acme Corp — Confidential — Page 3 of 40") that repeat on most pages. */
function stripRepeatedHeaders(pages: Page[]) {
  if (pages.length < 3) return;
  const norm = (l: string) => l.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const counts = new Map<string, number>();
  const edgeLines = (t: string) => {
    const ls = t.split("\n").filter((l) => l.trim());
    return [...new Set([...ls.slice(0, 2), ...ls.slice(-2)].map(norm))];
  };
  for (const p of pages) for (const l of edgeLines(p.text)) counts.set(l, (counts.get(l) ?? 0) + 1);
  const repeated = new Set([...counts].filter(([l, c]) => c >= Math.max(3, pages.length * 0.6) && l.length < 120).map(([l]) => l));
  if (!repeated.size) return;
  for (const p of pages) {
    const ls = p.text.split("\n");
    const keep = ls.filter((l, i) => {
      const edge = i < 3 || i >= ls.length - 3;
      return !(edge && repeated.has(norm(l)));
    });
    p.text = keep.join("\n").trim();
  }
}

/* ─────────────────────────── DOCX / HTML ─────────────────────────── */

async function extractDocx(buf: Buffer): Promise<Extracted> {
  try {
    const { value } = await mammoth.convertToHtml({ buffer: buf });
    const text = htmlToText(value);
    if (text.replace(/\s/g, "").length < 20) throw new HttpError(422, "This Word document appears to be empty.");
    return { pages: [{ page: 0, text }], pageCount: 0, warnings: [] };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, "Couldn't read this Word document — it may be corrupted.");
  }
}

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

/** Minimal HTML → text that keeps tables as "a | b | c" rows and headings as markdown. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<table[\s\S]*?<\/table>/gi, (t) => {
      const rows = [...t.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((r) =>
        [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)]
          .map((c) => decodeEntities(c[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim())
          .join(" | ")
      );
      return "\n\n" + rows.filter((r) => r.replace(/[|\s]/g, "")).join("\n") + "\n\n";
    })
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, l, t) => `\n\n${"#".repeat(Number(l))} ${t.replace(/<[^>]+>/g, "")}\n\n`)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|section|article)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function csvToRows(csv: string): string {
  const delim = csv.split("\n")[0]?.includes("\t") ? "\t" : ",";
  return csv
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line) => {
      const cells: string[] = [];
      let cur = "";
      let q = false;
      for (const ch of line) {
        if (ch === '"') q = !q;
        else if (ch === delim && !q) {
          cells.push(cur.trim());
          cur = "";
        } else cur += ch;
      }
      cells.push(cur.trim());
      return cells.join(" | ");
    })
    .join("\n");
}
