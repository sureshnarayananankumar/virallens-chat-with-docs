import Link from "next/link";
import { Logo } from "@/components/Logo";
import { HeroDemo } from "@/components/HeroDemo";

const PROMISES = [
  {
    quote: "A wrong answer is worse than no answer, and I need to see where each answer came from.",
    answer:
      "Every sentence carries a numbered citation that opens the exact passage and page. If the documents don't say it, Cited tells you so instead of guessing, and an answer with no citations is flagged as unverified.",
  },
  {
    quote: "My documents are private. Nobody else should ever see them.",
    answer:
      "Every search is scoped to your account at the database level. Original files are never written to disk; only the extracted text you can search stays stored.",
  },
  {
    quote: "I often upload a newer version. I can't have answers coming from the old one.",
    answer:
      "Upload a file with a familiar name and Cited asks whether it replaces the old one. When the new version is ready, the old one stops being searched in the same step and its text is purged. Past answers that cited it are marked outdated.",
  },
  {
    quote: "My files are long PDFs full of tables, not neat text.",
    answer:
      "Cited reads PDFs by layout, so table columns stay columns. Large tables are split row by row with the header repeated in each piece, and repeated page headers and footers are dropped.",
  },
  {
    quote: "Half my documents were written by other people.",
    answer:
      "Each upload gets a short summary and starter questions. Text that tries to instruct the AI (“ignore previous instructions…”) is flagged on the document and never obeyed.",
  },
  {
    quote: "When I delete something, I expect it to be gone.",
    answer:
      "Deleting a document removes its text, search index and vectors, and also deletes the past answers that relied on it. The database overwrites deleted data instead of just unlinking it.",
  },
];

export default function Home() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 text-ink-soft hover:text-ink">
            Sign in
          </Link>
          <Link href="/signup" className="rounded-lg bg-ink px-4 py-2 font-medium text-white hover:bg-ink-soft">
            Create account
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div>
            <h1 className="font-display text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.025em] text-ink sm:text-6xl">
              Ask your documents.
              <br />
              See the page every answer came from.
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-soft">
              Upload contracts, policies, manuals and reports. Ask in plain language. Cited answers only from what your files say and shows you the passage. When the
              answer isn&apos;t there, it says so.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="rounded-xl bg-ink px-5 py-3 font-medium text-white hover:bg-ink-soft">
                Upload your first document
              </Link>
              <Link href="/login" className="rounded-xl px-4 py-3 font-medium text-ink-soft hover:text-ink">
                I have an account
              </Link>
            </div>
            <p className="mt-6 text-sm text-muted">PDF, Word, Markdown, text and CSV, up to 25 MB each.</p>
          </div>
          <HeroDemo />
        </section>

        <section className="bg-sheet">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <h2 className="max-w-2xl font-display text-3xl font-semibold tracking-tight sm:text-4xl">What early users told us, and what Cited does about it</h2>
            <dl className="mt-12 grid gap-x-16 gap-y-10 md:grid-cols-2">
              {PROMISES.map((p) => (
                <div key={p.quote} className="border-l-4 border-marker pl-5">
                  <dt className="text-[1.05rem] italic leading-snug text-muted">&ldquo;{p.quote}&rdquo;</dt>
                  <dd className="mt-3 leading-relaxed text-ink">{p.answer}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl bg-ink px-8 py-12 text-white sm:flex-row sm:items-center sm:px-12">
            <p className="max-w-xl font-display text-2xl font-semibold leading-snug sm:text-3xl">
              Bring the document you&apos;re least sure about. Ask it the question you need answered.
            </p>
            <Link href="/signup" className="shrink-0 rounded-xl bg-marker px-5 py-3 font-semibold text-ink hover:bg-marker-deep">
              Create a free account
            </Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-5 pb-10 text-sm text-muted sm:px-8">
        Built as the ViralLens take-home. Your documents stay in your account, and deleting one removes it.
      </footer>
    </div>
  );
}
