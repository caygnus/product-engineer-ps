# Demo video checklist (3–5 min)

Record a straightforward screen recording with narration. No editing polish required.

1. `npm install && npm run dev` — show UI at http://127.0.0.1:5173
2. Send a streamed reply (Events ≈ 40) and point out connection badge: connected → completed
3. Start another run, click **Drop connection**, then **Resume from cursor** — no duplicate text
4. Set **Fail after** (e.g. 8) — run ends `failed`, partial history still visible
5. Terminal: `npm run benchmark` — show 40 chunks, 0 missing, 0 duplicates
6. 30–45s on architecture + one trade-off (SSE + SQLite sequence cursor; interrupt-on-restart)

When uploaded, put the link at the top of `SUBMISSION.md` and comment it on the PR.
