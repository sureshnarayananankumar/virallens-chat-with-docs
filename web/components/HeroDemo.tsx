"use client";

import { useState } from "react";
import { FileText, SearchX, CircleCheck } from "lucide-react";

type Src = { n: number; doc: string; where: string; before: string; mark: string; after: string };

const SOURCES: Src[] = [
  {
    n: 1,
    doc: "Northwind MSA (v2)",
    where: "page 4",
    before: "The Vendor's total liability in any 12-month period is ",
    mark: "capped at the fees paid in that period",
    after: ". Neither party is liable for indirect or consequential losses.",
  },
  {
    n: 2,
    doc: "Northwind MSA (v2)",
    where: "page 2",
    before: "Service | Fee | Billing\nWarehousing | ",
    mark: "INR 4,50,000 | Monthly",
    after: "\nLast-mile delivery | INR 85 per parcel | Monthly in arrears",
  },
];

const QUESTIONS = [
  { q: "Is the vendor's liability capped?", found: true },
  { q: "What's the penalty for late delivery?", found: false },
];

export function HeroDemo() {
  const [qi, setQi] = useState(0);
  const [active, setActive] = useState(1);
  const src = SOURCES.find((s) => s.n === active)!;
  const found = QUESTIONS[qi].found;

  const chip = (n: number) => (
    <button type="button" className="cite" aria-pressed={active === n} onClick={() => setActive(n)} aria-label={`Show source ${n}`}>
      {n}
    </button>
  );

  return (
    <div className="relative">
      <div className="rounded-2xl border border-line bg-sheet p-5 shadow-[0_1px_0_#dce1e8,0_24px_48px_-28px_rgba(27,35,51,0.35)] sm:p-6">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Example questions">
          {QUESTIONS.map((x, i) => (
            <button
              key={x.q}
              role="tab"
              aria-selected={qi === i}
              onClick={() => setQi(i)}
              className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${qi === i ? "border-ink bg-ink text-white" : "border-line text-ink-soft hover:border-ink/40"}`}
            >
              {x.q}
            </button>
          ))}
        </div>

        <div className="mt-5 min-h-[9.5rem]" aria-live="polite">
          {found ? (
            <>
              <p className="prose-answer">
                Yes. Northwind&apos;s total liability in any 12-month period is capped at the fees paid in that period {chip(1)}. For warehousing alone that is
                INR 4,50,000 a month {chip(2)}, so the cap grows with how much you use them.
              </p>
              <p className="mt-3 flex items-center gap-1.5 text-[0.8rem] font-medium text-verified">
                <CircleCheck size={15} aria-hidden /> Backed by your documents
              </p>
            </>
          ) : (
            <>
              <p className="prose-answer">
                Your documents don&apos;t mention a penalty for late delivery. The contract covers termination for material breach after 30 days&apos; notice, which may be
                the closest relevant clause.
              </p>
              <p className="mt-3 flex items-center gap-1.5 text-[0.8rem] font-medium text-muted">
                <SearchX size={15} aria-hidden /> Not in your documents. Cited didn&apos;t guess.
              </p>
            </>
          )}
        </div>
      </div>

      {found && (
        <figure key={active} className="drawer-in relative -mt-3 ml-6 rounded-2xl border border-ink bg-ink p-5 text-white sm:ml-12">
          <figcaption className="flex items-center gap-2 text-sm text-white/70">
            <FileText size={15} aria-hidden />
            <span className="font-medium text-white">{src.doc}</span>
            <span>{src.where}</span>
          </figcaption>
          <blockquote className="excerpt mt-3 text-white/85">
            {src.before}
            <mark className="marker text-ink">{src.mark}</mark>
            {src.after}
          </blockquote>
        </figure>
      )}
    </div>
  );
}
