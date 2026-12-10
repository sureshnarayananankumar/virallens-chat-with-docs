"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation } from "@/lib/api";

/** Markdown answer where every [n] becomes a clickable highlighter chip that opens the source. */
export function Answer({
  content,
  citations,
  activeN,
  onCite,
  streaming,
}: {
  content: string;
  citations: Citation[];
  activeN?: number | null;
  onCite: (n: number) => void;
  streaming?: boolean;
}) {
  const byN = new Map(citations.map((c) => [c.n, c]));
  const md = content.replace(/\[(\d{1,2})\]/g, (_, n) => `[${n}](#cite-${n})`);
  return (
    <div className={`prose-answer ${streaming ? "caret" : ""}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            const m = href?.match(/^#cite-(\d+)$/);
            if (m) {
              const n = Number(m[1]);
              const c = byN.get(n);
              return (
                <button
                  type="button"
                  className={`cite ${c?.stale ? "stale" : ""}`}
                  aria-pressed={activeN === n}
                  aria-label={c ? `Source ${n}: ${c.title}${c.stale ? " (outdated version)" : ""}` : `Source ${n}`}
                  title={c ? `${c.title} v${c.version}${c.stale ? " — outdated" : ""}` : undefined}
                  onClick={() => onCite(n)}
                >
                  {n}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                {children}
              </a>
            );
          },
          // Never render images from model output (could be used to exfiltrate data via URLs).
          img: () => null,
        }}
      >
        {md}
      </ReactMarkdown>
    </div>
  );
}
