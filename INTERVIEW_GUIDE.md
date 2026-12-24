# 20-Minute AI Walkthrough Cheat-Sheet (Tanglish + English)

> **50% of Round 2 score = AI Walkthrough!**  
> Evaluators check if you actually understand what you shipped. Below are exact answers to the 3 guaranteed topics + likely follow-ups, with exact file names.

---

## 1. "How does a reconnecting fan get every missed ball without gaps or duplicates?"
**File:** `server/realtime/wsHub.js` + `client/src/hooks/useMatchSocket.js`

- **Short English answer (for interview):**  
  *"Every ball gets a strictly monotonically increasing integer `seq` stored in the DB (even when the demo match loops to a new cycle, `seq` keeps growing — only `cycle` increments). When a client reconnects to `/ws?matchId=demo&since=S`, our hub puts that socket into a `replaying` state with a temporary in-memory `buffer`. While querying the DB for `seq > S ORDER BY seq ASC`, any live ball arriving is buffered instead of sent immediately. Then we send the DB replay balls first, drain the buffer sorted by `seq` skipping anything with `seq <= lastSentSeq`, and finally flip the socket to `live`. On the client side we also reconnect with exponential backoff + jitter and deduplicate by `seq <= lastSeqRef.current`."*

- **Tanglish memory hook:**  
  `replaying` mode -> DB la irundhu missed balls fetch pannும்போது, pudhusa varra live balls ah `buffer` la vechippom -> First DB missed balls send -> apram buffer drain (dedup using `seq <= lastSentSeq`) -> finally `live` mode! Zero gap, zero duplicate!

---

## 2. "How do you stop the AI from inventing stats (hallucinations)?"
**Files:** `server/cricket/scoring.js` (`buildMatchFacts`), `server/ai/guardrails.js`, `server/ai/ask.js`, `server/ai/commentary.js`

- **Short English answer:**  
  *"Three layers. First, the LLM never sees raw text logs or guesses totals — `buildMatchFacts()` computes exact batting, bowling, extras, strike rate, economy, and tie-aware leaders straight from the database rows, and commentary prompts only receive that single ball's JSON. Second, an out-of-scope guardrail refuses questions our DB cannot answer (weather, salaries, career stats, future matches) before calling the LLM, and the prompt enforces `CANNOT_ANSWER`. Third, after the LLM responds, `verifyNumbersInText()` extracts every number from the reply and checks it against a strict whitelist of numbers actually present in `MatchFacts`. If the AI invents even a single number, we reject it and fall back to our deterministic verified answer."*

- **Tanglish memory hook:**  
  3 lock: (1) DB facts JSON mattum dhaan prompt la pogum, (2) Weather/salary mathiri out-of-scope na direct refusal, (3) LLM reply la irukkura ella numbers ah regex la eduthu `allowedSet` oda check pannuvom — wrong number vandha reject pannitu exact DB answer kuduppom!

---

## 3. "What breaks first at 100,000 concurrent fans, and how would you fix it?"
- **Short English answer:**  
  1. **Single Node process WS fan-out & memory (breaks first!):** 100k sockets eat ~2–4 GB RAM and OS file descriptors, and a single loop-send gets slow. **Fix:** Run 10–20 stateless WS edge nodes behind Nginx/NLB connected via **Redis Pub/Sub** (already implemented in `server/realtime/pubsub.js` with distributed sim lock `SET NX PX`).
  2. **Reconnect storm hitting the database:** If a mobile tower drops 20k fans, 20k SQL replay queries hammer Postgres. **Fix:** Cache the latest 200 balls per match in a **Redis Sorted Set (`ZRANGEBYSCORE`)** for < 1 ms RAM replay + client exponential backoff with jitter (already implemented!).
  3. **LLM quota & latency:** Thousands asking "Who is top scorer?" exhaust API limits. **Fix:** Cache Q&A answers in Redis keyed by `(matchId, lastSeq, normalizedQuestion)` until the next ball lands.
  4. **Slow 3G clients causing OOM:** **Fix:** Pre-serialize JSON once per broadcast and drop slow sockets above `bufferedAmount > 2 MB` (already implemented in `wsHub.js`!).

---

## 4. Quick Follow-Up Questions

- **How do you prevent double predictions and late predictions?**  
  - Late predictions: `server/routes/predictions.js` checks if ANY ball exists in `(match_id, cycle, innings, over_num)` → HTTP `409`.
  - Double predictions (even under race condition): Database `UNIQUE(match_id, cycle, innings, over_num, user_id)` → HTTP `409`.
- **How are overs calculated for wides and no-balls?**  
  - `server/cricket/scoring.js`: `isLegal` is `false` for `wide` and `noball`, so `legalBalls` doesn't increment — `formatOvers(5) = "0.5"`, `formatOvers(6) = "1.0"`. Total runs for prediction buckets *do* include extras.
- **How does chat moderation + rate limiting work?**  
  - `server/routes/chat.js`: A generous anti-flood guard (`15 / 10s`) runs before LLM moderation so spam cannot burn API quota. Then hybrid rule + LLM moderation checks English + Hindi/Tamil transliterated abuse → HTTP `422` (nothing persisted or broadcast, and clean quota isn't wasted). Finally, the published sliding-window rate limiter enforces **5 messages / 10 seconds** (shared in Redis `ZSET` when clustered) → HTTP `429`.
- **How do you enforce roles securely?**  
  - `POST /api/auth/signup` ignores any client-sent `role` field and hardcodes `'fan'`. Admin endpoints use `requireAuth` (JWT verify + fresh DB role lookup) + `requireAdmin` → `401`/`403` on the server.
- **Why doesn't AI commentary slow down the ball feed?**  
  - `server/cricket/simulator.js` saves and broadcasts the ball immediately with a crisp data-driven line (< 5 ms), then runs `generateAiBallCommentary()` inside `setImmediate(...)` and pushes a separate `"type": "commentary"` upgrade event later.
- **What happens when the demo match loops after innings 2?**  
  - `current_cycle` increments (`1 → 2`), `innings` resets to `1`, `target` clears, while **`last_seq` never resets** so reconnecting clients with `since=<old_seq>` keep working forever!
