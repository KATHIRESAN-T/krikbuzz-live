# Krikbuzz Live · Real-Time Cricket & AI Match Centre

> **India AI Open · Round 2 (Full Stack Developer · Build)**  
> Mobile-first live cricket match centre with **sub-second WebSocket fan-out**, **zero-gap `seq` replay on reconnect**, **over predictions & live leaderboard**, **rate-limited AI-moderated fan chat**, **non-blocking AI commentary**, **hallucination-guarded "Ask the Match" Q&A (with Voice!)**, **Redis Pub/Sub multi-instance scaling**, **AI innings summaries**, **wicket Web Push alerts**, and an **offline-capable PWA scorecard**.

---

## Live Feature Status

| Requirement | Status | Details |
| --- | --- | --- |
| **M1** Auth & roles | ✅ Done | `scrypt` salted password hashing, HS256 JWT Bearer auth, signup forces `role: "fan"`, server-enforced `requireAdmin` on `POST /api/matches/:id/simulate` |
| **M2** Live feed & scorecard | ✅ Done | Strictly increasing `seq` persisted per ball, accurate legal-ball overs (`0.1`..`0.6`→`1.0`, wides/no-balls excluded), CRR, target, RRR, striker rotation, bowling rotation, extras, FoW |
| **M3** Realtime & replay | ✅ Done | Native `ws` hub at `/ws?matchId=<id>&since=<seq>`, single-pass JSON serialization for 50+ concurrent clients (< 10 ms), **zero-gap replay-before-live buffer** preventing drops & duplicates |
| **M4** Predictions & leaderboard | ✅ Done | `0-5`, `6-10`, `11+` buckets, locked (`409`) as soon as over begins, DB `UNIQUE` constraint blocks double predictions (`409`), scored `10` exact / `3` adjacent / `0` otherwise, live WS leaderboard |
| **M5** Fan chat | ✅ Done | Realtime chat per match, **5 messages / 10 seconds** sliding-window limiter (`429`), hybrid rule + LLM moderation returning **HTTP 422** on abusive text (English + Hindi/Tamil transliterations) |
| **M6a** AI ball commentary | ✅ Done | Ball broadcasts **immediately**; async `setImmediate` LLM commentary updates in place with ball-data-only numeric guardrail (never blocks live feed!) |
| **M6b** Grounded "Ask the match" | ✅ Done | Answers strictly from computed `MatchFacts` JSON, post-generation **numeric verification guardrail** blocks invented numbers, refuses out-of-scope questions honestly |
| **M7** Product quality | ✅ Done | Responsive mobile-first dark broadcast UI, loading skeletons, empty states, retryable error states, keyboard Arrow-key tab nav, skip link, `aria-live`, Escape-closable modals |
| **G1** Redis pub/sub scaling | ✅ Done | `ioredis` pub/sub fan-out + distributed simulator lock (`SET NX PX`) + shared Redis `ZSET` rate limiter + `docker-compose.yml` running 2 Node instances behind Nginx |
| **G2** AI innings summary | ✅ Done | Automatically saves & broadcasts 3 grounded highlights when innings 1 or innings 2 completes |
| **Bonus 1** Wicket push notifications | ✅ Done | VAPID Web Push (`/api/push/*`) + Service Worker `push` handler + browser toast fallback |
| **Bonus 2** Offline PWA scorecard | ✅ Done | `manifest.webmanifest`, `sw.js` shell/API caching, `localStorage` latest snapshot fallback with offline banner |
| **Bonus 3** Voice "Ask the match" | ✅ Done | Web Speech API (`en-IN`) mic input + optional spoken TTS readout (`speechSynthesis`) |

---

## Test Logins (Seeded Automatically)

| Role | Email | Password | Capabilities |
| --- | --- | --- | --- |
| **Admin** | `admin@krikbuzz.live` | `Admin@12345` | Full fan features + Admin Console (`POST /api/matches/:id/simulate`, pause/resume, force 4/6/W/wide/noball, cycle reset) |
| **Fan** | `fan@krikbuzz.live` | `Fan@12345` | Predictions, fan chat, Ask AI (blocked with `403` on `/simulate`) |

> Note: Demo credentials are configurable via `DEMO_ADMIN_*` / `DEMO_FAN_*` env vars. Public `POST /api/auth/signup` **always** creates role `"fan"`.

---

## Required API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok", ... }`
- `POST /api/auth/signup` `{ email, password, name }` → `201` `{ "token": "...", "user": { ... } }`
- `POST /api/auth/login` `{ email, password }` → `200` `{ "token": "...", "user": { ... } }`
- `GET /api/matches` → `{ "matches": [ ... ] }` (includes always-live looping match `id: "demo"`)
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [ ... ] }` (all balls with `seq > since`, ascending)
- `WS /ws?matchId=<id>&since=<seq>` → missed `"type": "ball"` messages in order, then live `"type": "ball"` events with strictly increasing integer `"seq"`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`)
- `GET /api/matches/:id/leaderboard` → `{ "leaderboard": [ ... ] }`
- `POST /api/matches/:id/chat` `{ text }` (Bearer auth, 5/10s limiter → `429`, abuse moderation → `422`)
- `POST /api/matches/:id/ask` `{ question }` → `{ "answer": "...", "grounded": true, "refused": false, "source": "..." }`
- `POST /api/matches/:id/simulate` (Admin only — `401` unauthenticated, `403` for fan)

Additional endpoints: `GET /api/auth/me`, `GET /api/matches/:id`, `GET /api/matches/:id/summaries`, `GET /api/matches/:id/chat`, `GET /api/matches/:id/predictions/me`, `GET /api/push/public-key`, `POST /api/push/subscribe`.

---

## Local Setup

Prerequisites: **Node.js >= 22.5** (uses built-in `node:sqlite` for zero-config local dev; supports PostgreSQL when `DATABASE_URL` is set).

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (optional — works out of the box with SQLite & grounded deterministic AI!)
cp .env.example .env

# 3. Build the React PWA frontend
npm run build

# 4. Start the unified HTTP + WebSocket server (http://localhost:4000)
npm start
```

For development with hot reload:
```bash
# Terminal 1: API + WS server on :4000
npm run dev

# Terminal 2: Vite client on :5173 (proxies /api & /ws to :4000)
npm run dev:client
```

### Multi-Instance Scaling with Redis Pub/Sub (G1)

```bash
docker compose up --build
# Nginx load-balances http://localhost:8080 across app-1 and app-2
# sharing PostgreSQL + Redis Pub/Sub + distributed simulator lock!
```

### Running Tests & 50-Client Load Benchmark

```bash
# Unit tests (cricket scoring, legal balls, buckets, anti-hallucination guardrails, moderation)
npm run test:unit

# Full end-to-end contract tests (auth, RBAC, monotonic seq, WS replay, locking, 422, 429, ask refusal)
npm run test:contract

# Run everything
npm test

# 50 concurrent WebSocket clients fan-out latency & reconnect replay benchmark
npm run loadtest
# Or test against your live URL:
node tests/loadtest-50.js https://your-live-url.onrender.com
```

---

## Environment Variables

See [`.env.example`](.env.example). No real secrets are committed anywhere in this repository.

- `DATABASE_URL` — PostgreSQL URL (Neon / Supabase / Render Postgres). Leave empty locally to use SQLite.
- `REDIS_URL` — Redis URL (Upstash / local Redis) for multi-instance Pub/Sub (G1), distributed simulator lock, and shared rate limiter.
- `JWT_SECRET` — Long random string for HS256 JWT signing.
- `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` — Configure any one for live LLM commentary, Q&A, moderation & innings summaries. Falls back safely to the strictly-grounded deterministic engine if unset or rate-limited.
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — Optional persistent Web Push keys (`npx web-push generate-vapid-keys`).

---

## Deployment (Free & Persistent WebSockets)

1. Push this repo to a **public GitHub repository**.
2. Create a free PostgreSQL database on **Neon** or **Supabase** (copy `DATABASE_URL`).
3. Create a free **Redis** instance on **Upstash** (optional, enables G1 `REDIS_URL`).
4. Deploy to **Render** using the included [`render.yaml`](render.yaml) (Docker runtime, supports persistent `/ws` WebSockets + `/api` + static PWA on a single URL!).
5. Add `DATABASE_URL`, optional `REDIS_URL`, and `GEMINI_API_KEY` (from Google AI Studio) in Render's Environment settings.
6. Verify `https://<your-app>.onrender.com/api/health` returns `{ "status": "ok" }` and run `node tests/loadtest-50.js https://<your-app>.onrender.com`.

---

## AI Usage Log

Built by Kathiresan for India AI Open Round 2 with AI coding assistance (architecture design, boilerplate scaffolding, UI styling, and test generation). Every module — especially the **zero-gap replay-before-live WebSocket buffer**, **numeric grounding verifier**, **cricket legal-ball scoring engine**, **SQL/Redis scaling layers**, and **React offline PWA** — was reviewed, tested end-to-end, and is explained in detail in [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`INTERVIEW_GUIDE.md`](INTERVIEW_GUIDE.md).
