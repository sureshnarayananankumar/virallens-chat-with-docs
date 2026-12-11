# AI notes: prompts and mistakes

## Tooling
- **Claude** as an agentic pair programmer (Claude Code-style: reads the repo, runs commands and tests, takes browser screenshots of the UI).
- [`CLAUDE.md`](../CLAUDE.md) holds the standing rules. They're derived directly from the brief's user quotes, so the AI optimises for the users' constraints and not generic "chat with PDF" behaviour.

## Main prompts I used

**1. Kick-off / architecture**
> Here is the ViralLens brief (attached). Build the first version I'd actually ship. TypeScript, Next.js + Tailwind frontend, Express backend, OpenAI or Gemini as the model. No RAG frameworks or templates. Before writing code, map each user quote to a concrete mechanism, and tell me where the trade-offs are. One command to run, and a live URL on Render.

**2. Ingestion first**
> Write the PDF/DOCX extraction and chunking before anything else, then print the exact text the model will see for the sample PDF with tables. Tables must stay row-aligned, and a table chunk must always include its header row.

**3. Grounding contract**
> Design the answer path so that a wrong answer is less likely than "not found": a retrieval gate, a NOT_FOUND sentinel that the user never sees, server-side citation validation, and a visible grade on every answer. Write the tests first: a fabricated citation, an uncited answer, an off-topic question.

**4. Versioning and deletion**
> A new version must not become searchable until it's fully processed, and the old one must stop being searchable in the same transaction. Deleting a document must also remove answers derived from it. Prove both with API tests.

**5. Design**
> The UI should feel like evidence, not like a chatbot. One loud element (a highlighter yellow), used only for citations and quoted evidence. Screenshot every screen and critique it before moving on.

The runtime prompts are in code: `SYSTEM_PROMPT` in `server/src/services/answer.ts` and the summary prompt in `server/src/services/documents.ts`.

## Where the AI was wrong (and how it was caught)

| # | What the AI did | How it was caught | Fix |
|---|---|---|---|
| 1 | **PDF tables came out with columns glued together** (`Team $12 100 GB Email…`). It kept pdf.js's whitespace items and used a 1.8em column threshold, but the real cell gaps were about 1.2em, and pdf.js fills them with invisible space items. | The "print the extracted text before writing retrieval" rule. The output was visibly wrong on the sample pricing table. | Drop whitespace-only items, measure gaps from glyph positions, use a 0.9em threshold. Unit test added. |
| 2 | Called `pdfDocument.destroy()`, an API that doesn't exist on the pdf.js 6 document proxy (its training knowledge was from older versions). | It crashed on the first extraction run. | Keep the loading task and call `task.destroy()`. |
| 3 | Chunks spanned page boundaries, so a citation said "pages 1–3" for a sentence on page 2. | Reading the chunk dump: one 1,268-char chunk covered the whole sample PDF. | Start a new chunk at each page boundary (unless the current chunk is tiny). Test: "keeps page numbers accurate across pages". |
| 4 | The evidence highlighter split sentences with `\s+`, which also swallowed paragraph breaks, and it missed citations placed after the period (`… purchase. [1]`). | A screenshot review showed no highlight and "owner. 4. Data retention" run together. | Split on newlines first, then on spaces after punctuation. Attach citation-only fragments to the previous sentence. |
| 5 | Wrote an API test whose question the offline mock model couldn't disambiguate (it tied on word overlap with an unrelated sentence), then read the failure as an app bug. | The failing assertion showed the "Education customers…" sentence. Retrieval was right and the mock's sentence picker wasn't. | Reworded the test question. The mock is deliberately simple, and real-model behaviour is covered by the prompt and verifier. |
| 6 | **Live answers were cut off after exactly 30 s** ("The connection dropped…"). The AI set the default chat model to `gemini-flash-latest` without accounting for current Flash models thinking at medium/high by default, and it didn't know the Next.js rewrite proxy has a 30-second `proxyTimeout`. Neither shows up with the offline mock. | First real use on Render. Timing the request in the browser showed the stream ending at 30.4 s, and the Render log showed the summary call timing out at 90 s. | Send `thinkingLevel: low` (falling back automatically if a model rejects it), raise `proxyTimeout` to 180 s, add a 15 s SSE heartbeat, and show a clear "took too long" error. Retry/latency logging then showed full Flash taking 74 s even at low thinking, so the default became Flash-Lite with automatic fallback to full Flash. Tests: `gemini.test.ts`. |
