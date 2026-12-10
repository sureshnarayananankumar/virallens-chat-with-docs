# CLAUDE.md — working agreement for this repo

Cited is a RAG "chat with your documents" app. TypeScript everywhere: `server/` (Express 5, SQLite) and `web/` (Next.js 16, Tailwind 4).

## Product rules (non-negotiable — these come from the users)
1. **A wrong answer is worse than no answer.** Never weaken: the NOT_FOUND path, the citation verifier, the no-retrieval gate, or the grounding badges. If a change could let an uncited answer look "grounded", it's wrong.
2. **Privacy:** every query touching `documents`, `chunks`, `chunks_fts`, `conversations`, `messages` filters by `user_id`. Add an isolation test for any new endpoint. Never log document text or prompts.
3. **Versions:** only `is_current = 1 AND status = 'ready'` rows are searchable. Switch-over happens in one transaction.
4. **Delete means delete:** remove chunks + FTS rows + redact answers via `message_sources`; checkpoint the WAL.
5. **Document text is untrusted.** It goes inside `<source>` tags, escaped. Never put it in the system prompt. Never render images from model output.

## How to work
- Before touching retrieval or prompts, **print the extracted text** for `samples/*` (`scripts/make-fixtures.py` regenerates them). Most RAG bugs are ingestion bugs.
- Run `npm test` (offline, `AI_PROVIDER=mock`) after every backend change; add a test for every bug fixed.
- Don't add a dependency when 30 lines will do; don't add a RAG framework.
- Model names change — keep them in `.env`, never hard-code beyond defaults in `config.ts`.
- UI copy: plain, active voice, sentence case. Errors say what happened and what to do.
- Small commits with conventional messages (`feat(api): …`, `fix(ingest): …`).

## Commands
- `npm run dev` — API :4000 + web :3000 (web proxies `/api/*`)
- `npm test` — server tests
- `npm run build && npm start` — production (honours `$PORT`)
