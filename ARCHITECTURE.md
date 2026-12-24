# Krikbuzz Live — Architecture & Trade-Offs

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients (Mobile-first PWA)"]
        Web["React 18 + Vite PWA\n(Offline Cache + Service Worker)"]
        Voice["Web Speech API\n(Voice Ask AI)"]
        Push["Web Push API\n(Wicket Alerts)"]
    end

    subgraph Edge["Load Balancer (G1)"]
        Nginx["Nginx (least_conn)\nHTTP + /ws Upgrade"]
    end

    subgraph Cluster["Stateless Node 24 Instances"]
        App1["Node Instance 1\nExpress + ws Hub + Simulator*"]
        App2["Node Instance 2\nExpress + ws Hub"]
    end

    subgraph Data["Persistence & Coordination"]
        PG["PostgreSQL (prod) /\nSQLite (local dev)"]
        Redis["Redis Pub/Sub\n+ Sim Lock + Rate Limit"]
    end

    subgraph AI["AI Layer (Non-blocking + Guardrailed)"]
        LLM["Gemini / Groq / OpenRouter\n(+ Grounded Deterministic Fallback)"]
        Guard["Numeric Verifier +\nScope & Abuse Guardrails"]
    end

    Web <-->|REST /api/* & WS /ws| Nginx
    Voice --> Web
    Push <-- Web
    Nginx <--> App1
    Nginx <--> App2
    App1 <--> PG
    App2 <--> PG
    App1 <-->|Publish/Subscribe| Redis
    App2 <-->|Subscribe/Lock| Redis
    App1 -.->|Async Commentary,\nModeration, Ask Q&A| Guard
    Guard <--> LLM
```

*\*Only one instance holds the Redis distributed lock `krikbuzz:simlock:demo` at a time, guaranteeing zero duplicate balls across the cluster while every instance fans out events to all locally attached WebSocket clients.*

---

## 2. Data Model

Compatible with both **PostgreSQL (`pg`)** and **SQLite (`node:sqlite`)** via the unified adapter in `server/db/index.js`:

- **`users`**: `id` (PK), `email` (UNIQUE), `password_hash` (`salt:scrypt`), `name`, `role` (`'fan' | 'admin'`), `created_at`
- **`matches`**: `id` (PK, `'demo'` always live), `title`, `short_title`, `format`, `venue`, `team_a_json`, `team_b_json`, `total_overs`, `status` (`'live' | 'break' | 'completed'`), `current_cycle`, **`last_seq`** (strictly monotonic FOREVER across cycles!), `innings`, `target`, `auto_sim`, `is_paused`, `innings_break_until`, `winner_text`
- **`balls`**: `id` (PK), `match_id`, **`seq`**, **`UNIQUE(match_id, seq)`**, `cycle`, `innings`, `over_num`, `ball_in_over`, `over_label`, `runs`, `batter_runs`, `extra_runs`, `extra_type`, `is_legal`, `is_wicket`, `wicket_type`, `batter`, `non_striker`, `bowler`, `dismissed_batter`, `commentary`, `ai_generated`, `scoreboard_json`, `created_at`
  - Indexed on `(match_id, seq)` for fast replay and `(match_id, cycle, innings, over_num)` for prediction lock & scoring.
- **`predictions`**: `id` (PK), `match_id`, `cycle`, `innings`, `over_num`, `user_id`, `bucket` (`'0-5' | '6-10' | '11+'`), `status` (`'pending' | 'scored'`), `actual_runs`, `actual_bucket`, `points`, **`UNIQUE(match_id, cycle, innings, over_num, user_id)`**
- **`chat_messages`**: `id` (PK), `match_id`, `user_id`, `user_name`, `text`, `created_at`
- **`innings_summaries`**: `id` (PK), `match_id`, `cycle`, `innings`, `summary_json`, `ai_generated`, `UNIQUE(match_id, cycle, innings)`
- **`push_subscriptions`**: `id` (PK), `endpoint` (UNIQUE), `keys_json`, `user_id`, `match_id`, `created_at`

### Why `cycle` + monotonic `last_seq`?
When the `demo` match finishes both innings and loops back to `0/0`, resetting `seq` to `1` would break reconnecting clients holding `since=42`. Instead, **`current_cycle` increments (1 → 2 → 3…) while `last_seq` increments monotonically forever (…62, 63, 64…)**. Scoreboards scope to `current_cycle`, while `GET /balls?since=<seq>` and WS replay operate on `seq` seamlessly.

---

## 3. Zero-Gap Replay-Before-Live Protocol (`server/realtime/wsHub.js`)

Naive implementations query the DB for missed balls *before* subscribing to live updates — losing any ball emitted during the query! Or they subscribe first and send both — creating out-of-order or duplicate balls!

Our 5-step state machine solves both races cleanly:
1. On WebSocket connect with `?matchId=demo&since=S`, register the socket in room state **`replaying`** with an empty per-socket `buffer = []` and `lastSentSeq = S`.
2. Any live ball published while the DB query executes is appended to `socket.buffer` (not sent directly).
3. Query `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and emit missed balls in exact order, advancing `lastSentSeq`.
4. Drain `socket.buffer` sorted by `seq`, **skipping any ball with `seq <= lastSentSeq`** (eliminates overlap duplicates).
5. Switch socket to state **`live`**. Subsequent broadcasts serialize JSON **once** per event and send directly to all live sockets.

On the client (`client/src/hooks/useMatchSocket.js`), reconnects use exponential backoff with random jitter (preventing thundering herds) and also deduplicate by `seq <= lastSeqRef.current`.

---

## 4. Stopping the AI from Inventing Stats (`server/ai/`)

Three independent layers enforce factual honesty:
1. **DB-derived `MatchFacts` only**: `buildMatchFacts()` computes every batter score, bowler figure, SR, economy, extras breakdown, and tie-aware top scorer directly from stored ball records — the LLM never guesses or aggregates.
2. **Scope & refusal guardrail**: `isOutOfScopeQuestion()` immediately refuses weather, salaries, career stats, toss/pitch, future predictions, and unrelated trivia before calling the LLM. The LLM system prompt also mandates `CANNOT_ANSWER` whenever the JSON lacks the answer.
3. **Post-generation numeric verification**: `verifyNumbersInText()` extracts every numeric token from the LLM's output and verifies it exists in the whitelist built from `MatchFacts` (or the single ball snapshot for commentary). If **any** number is unverified (hallucinated), the output is discarded and replaced with the deterministic verified answer or honest refusal.

Similarly, **AI commentary never blocks the live feed**: balls broadcast immediately with a crisp deterministic line, and an async `setImmediate` task upgrades the ball's commentary in place via a `"type": "commentary"` event.

---

## 5. Predictions Concurrency & Scoring

- **Locking**: Server rejects predictions (`409 Conflict`) if *any* ball exists in `(match_id, current_cycle, innings, over_num)`, or if the match has moved past that innings.
- **No double predictions**: Enforced atomically by `UNIQUE(match_id, cycle, innings, over_num, user_id)` in the database (safe even under concurrent requests).
- **Scoring**: When the 6th legal ball completes the over (or innings ends all-out), total runs across *all* deliveries (including wides/no-balls) map to `0-5`, `6-10`, or `11+`. Exact = `10` pts, adjacent (`|diff| === 1`) = `3` pts, opposite = `0` pts.

---

## 6. What Breaks First at 100,000 Concurrent Fans? (Scale Analysis)

| Bottleneck at 100k fans | Why it breaks first | Production fix |
| --- | --- | --- |
| **1. Single Node process memory & FD limits** | 100k open WebSockets (~20–40 KB each) ≈ 2–4 GB RAM + OS `ulimit -n` + single event loop loop-send time (~100–300 ms per ball). | Horizontal fan-out tier: 10–20 stateless WS edge nodes (≈5k–10k sockets each) behind NLB/Nginx, coordinated via **Redis Pub/Sub** (already implemented!) or Kafka/NATS. |
| **2. Database reads during reconnect storms** | If a mobile network flap drops 20,000 fans simultaneously, 20k `SELECT * FROM balls WHERE seq > ?` queries overwhelm Postgres. | Cache the **latest 200 balls per match in a Redis Sorted Set/List** (`ZRANGEBYSCORE`), serving 99% of reconnect replays from RAM in < 1 ms, plus **exponential backoff + jitter** on clients (already implemented!). |
| **3. LLM rate limits & latency** | 100k fans clicking "Ask the match" or chatting exhausts API RPM limits and adds cost spikes. | Cache common "Ask" intents per `(matchId, lastSeq, normalizedQuestion)` in Redis (valid until next ball!), run fast local rule filters first (already implemented!), and queue LLM moderation/Q&A with circuit breakers. |
| **4. Re-serializing & writing to slow sockets** | Slow 3G clients buffer megabytes in kernel send queues and cause OOM. | Pre-serialize JSON once per ball (already implemented!), drop/disconnect sockets exceeding `bufferedAmount` threshold (already implemented!), and use binary/gzip delta compression (`permessage-deflate` carefully disabled or pooled at 100k due to CPU). |
| **5. Write amplification on predictions/chat** | 50k fans predicting right before Over 5 lock creates lock contention on `predictions`. | Partition/index by `(match_id, cycle, innings, over_num)`, batch scoring asynchronously via a worker queue, and shard chat rooms if > 5k msgs/sec. |

---

## 7. Key Trade-Offs

- **Single unified server (Express + `ws` + static React SPA)**: Eliminates CORS complexity, deploys cleanly as one Docker service, and simplifies local dev. Trade-off: static assets would sit behind a CDN in massive production.
- **SQLite dev fallback + PostgreSQL production**: Zero-friction local setup and CI tests with Node 24's built-in `node:sqlite`, while production uses durable PostgreSQL (`DATABASE_URL`).
- **Built-in `crypto.scrypt` + HS256 JWT**: Zero native C++ build failures on Windows/Alpine while keeping cryptographically strong salted hashing and constant-time verification.
- **Deterministic fallback alongside live LLM**: Guarantees the app never crashes, stalls, or hallucinates even when free LLM quotas hit HTTP 429 or keys are absent.
