# Krikbuzz Live — Architecture

Live deployment: **https://krikbuzz.atray.me**

Krikbuzz Live is a real-time, mobile-first cricket match centre built as a single deployable Node.js service (Express 5 serving the built React/Vite/Tailwind PWA, REST API, and WebSocket stream from one origin), scaled across two WebSocket instances with Redis pub/sub and backed by PostgreSQL.

## System Architecture

```mermaid
flowchart LR
    Client["Browser / Mobile PWA\n(React + Vite + Tailwind\nService Worker + Offline Snapshot)"]
    Caddy["Caddy 2 Reverse Proxy\n(Auto HTTPS / HTTP/2 / WS\nlb_policy ip_hash)"]

    subgraph App["Krikbuzz Containers (node:22-alpine)"]
        A["app-a (Leader)\nRUN_SIM=true\nMatch Simulator + API + WS"]
        B["app-b (Follower)\nRUN_SIM=false\nAPI + WS (no simulator)"]
    end

    Redis[("Redis 7 (internal)\nPub/Sub events & commands\nCached match state")]
    PG[("PostgreSQL 17 (internal)\nusers, balls JSONB,\npredictions, chat_messages")]
    Groq["Groq OpenAI-compatible API\n(openai/gpt-oss-20b)\nwith local/SQL/template fallbacks"]

    Client -- "HTTPS /api/* + WSS /ws" --> Caddy
    Caddy --> A
    Caddy --> B
    A <-->|"krikbuzz:events:demo\nkrikbuzz:commands:demo\nkrikbuzz:state:demo"| Redis
    B <-->|"krikbuzz:events:demo\nkrikbuzz:commands:demo\nkrikbuzz:state:demo"| Redis
    A -->|"1. Persist ball / query"| PG
    B -->|"Replay / query"| PG
    A -.->|"Non-blocking AI"| Groq
    B -.->|"Moderation / Ask intents"| Groq
```

## Real-Time Delivery & Non-Blocking Commentary Flow

```mermaid
sequenceDiagram
    participant Sim as Simulator (app-a)
    participant DB as PostgreSQL
    participant Redis as Redis Pub/Sub
    participant WS as WebSocket Clients (app-a & app-b)
    participant AI as Groq API

    Sim->>DB: INSERT INTO balls (match_id, seq, game, data)
    DB-->>Sim: Committed
    Sim->>WS: Broadcast {type: "ball", seq, ...} (< 1s)
    Sim->>Redis: Publish ball event + updated state
    Redis->>WS: Forward ball to follower (app-b)
    Sim-->>AI: Async attachCommentary(ball) (no await on feed)
    AI-->>Sim: 1-line text (checked via hasInventedNumber)
    Sim->>DB: Merge commentary + commentarySource into balls.data
    Sim->>WS: Broadcast {type: "commentary", ballSeq, text, source}
    Sim->>Redis: Forward commentary to follower (app-b)
```

### Gap-Free Reconnect Replay (`?since=<seq>`)

1. When a WebSocket connects to `/ws?matchId=demo&since=<seq>`, the server puts that client in **`buffer` mode** *before* querying PostgreSQL.
2. Any live balls, chat messages, commentary, or summaries published during the DB query wait in `client.buffer`.
3. Once historical balls (`seq > since`) finish streaming in ascending `seq` order, the server flushes buffered events where **`msg.type !== 'ball' || msg.seq > last`** — preserving non-ball events (chat, commentary, summaries) while eliminating duplicate balls.
4. The client clears `client.buffer = null` for direct live delivery.
5. As a second safety net, the React client tracks `seenSeqRef` (`Set`), `seenChatIdsRef` (`Set`), and `scoreSeqRef` so overlapping REST bootstrap and WS replay frames never duplicate balls or roll the scoreboard backward.

## Data Model

Defined in [server/db.js](server/db.js). PostgreSQL is the single source of truth; nothing important exists only in memory.

### PostgreSQL Tables

| Table | Columns & Constraints | Purpose |
|---|---|---|
| `users` | `id SERIAL PRIMARY KEY`, `email TEXT UNIQUE NOT NULL`, `name TEXT NOT NULL`, `password TEXT NOT NULL` (bcrypt), `role TEXT NOT NULL DEFAULT 'fan'` | Auth accounts (`fan` / `admin`) |
| `balls` | `match_id TEXT`, `seq INT`, `game INT NOT NULL`, `data JSONB NOT NULL`, `PRIMARY KEY (match_id, seq)` | Monotonic ball-by-ball timeline across looping demo games |
| `predictions` | `user_id INT REFERENCES users`, `match_id TEXT`, `game INT`, `innings INT`, `over_no INT`, `bucket TEXT`, `points INT NOT NULL DEFAULT 0`, `UNIQUE (user_id, match_id, game, innings, over_no)` | One prediction per fan per over, scored in SQL (`10` exact, `3` adjacent, `0` otherwise) |
| `chat_messages` | `id SERIAL PRIMARY KEY`, `match_id TEXT NOT NULL`, `user_id INT REFERENCES users`, `user_name TEXT NOT NULL`, `text TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, index `(match_id, id DESC)` | Persistent per-match fan chat |

#### `balls.data` JSONB Payload
```json
{
  "type": "ball",
  "seq": 151,
  "matchId": "demo",
  "game": 1,
  "innings": 2,
  "over": 6,
  "ball": 3,
  "batter": "Anik",
  "bowler": "Nikhil",
  "extra": null,
  "runs": 1,
  "batterRuns": 1,
  "wicket": false,
  "score": {
    "innings": 2,
    "battingTeam": "Kolkata Kings",
    "target": 156,
    "runs": 37,
    "wickets": 0,
    "overs": "5.3",
    "runRate": 6.73
  },
  "commentary": "Taken for 1 by Anik off Nikhil (37/0).",
  "commentarySource": "template"
}
```
- `seq` **never resets** across server restarts or demo match loops, giving reconnecting clients a single increasing timeline.
- `game` **increments** per loop so predictions and "Ask the match" queries never mix stats across different games.

### Redis Channels & Keys (G1 Multi-Instance Mode)

Used only when `REDIS_URL` is set ([server/realtime.js](server/realtime.js)); otherwise single-instance mode runs with zero Redis dependency.

| Key / Channel | Type | Purpose |
|---|---|---|
| `krikbuzz:events:demo` | Pub/Sub channel | Broadcasts `event` (`ball`, `commentary`, `chat`, `summary`), `state`, and `sim_ack` tagged with `origin: INSTANCE_ID` so the sender skips its own echo |
| `krikbuzz:commands:demo` | Pub/Sub channel | Forwards admin `simulate` requests from follower (`app-b`) to leader (`app-a`) |
| `krikbuzz:state:demo` | String (JSON) | Latest `{ score, lastSeq, game, nextOver }` so followers serve `/api/matches`, `/predictions`, `/ask`, and `/summary` with fresh state |

## AI Design & Guardrails

All LLM calls go through Groq's OpenAI-compatible API (`GROQ_MODEL` default: `openai/gpt-oss-20b`, timeout `4s`) in [server/ai.js](server/ai.js), with deterministic fallbacks when Groq is unset, slow, or rate-limited:

- **Chat moderation (`moderateChat`):** Runs the rate limit (`5 msgs / 10s`) *first* to protect API quota. A local word-boundary regex filter blocks obvious abuse/threats at `0ms`; remaining messages are checked by Groq (`GROQ_MODERATION_MODEL`) with a cricket-aware prompt so slang like *"killed that ball"* passes while harassment returns HTTP `422`.
- **Non-blocking commentary (`generateCommentary`):** Fires after the ball is sent (`ballSeq`, never `seq`), skips AI calls when zero WS viewers are connected, uses live AI on highlights (wickets, 4s, 6s, end-of-over; override with `GROQ_COMMENTARY_ALL=true`), rejects any text containing invented integers via `hasInventedNumber()`, enforces a `Retry-After` cooldown on `429`s, and falls back to varied templates.
- **Ask the Match ([server/ask.js](server/ask.js)):** The AI *never* writes SQL or numbers. It maps questions to one of **11 fixed intents** (`score`, `top_scorer`, `top_bowler`, `boundaries`, `extras`, `wickets`, `last_over`, `last_ball`, `over_runs`, `player_stats`, `refuse`). Parameterized SQL scoped to `AND game = $2` computes every number; obvious out-of-scope questions are refused early at `0ms`.
- **Innings Summary ([server/summary.js](server/summary.js)):** Computes totals, top batter, top bowler, and biggest over in SQL, asks Groq to phrase a 1-sentence recap + 3 highlights (checked with `hasInventedNumber()`), caches by `(matchId, game, innings, ballCount)`, and pushes live `type: "summary"` events on innings end.

## Key Trade-offs & Design Decisions

| Decision | Why We Chose It | Trade-off / Production Upgrade |
|---|---|---|
| **DB write *before* WS broadcast** | Guarantees any live ball a fan sees can be replayed after a crash or reconnect. | Adds a few milliseconds before broadcast (still well under 1s). |
| **Advance `game++` synchronously before `await scoreOver()`** | Prevents a race where a prediction filed during end-of-game scoring lands under the finished game. | Explicit `g` parameter passed into `scoreOver()`. |
| **Single leader (`RUN_SIM=true`) + follower (`RUN_SIM=false`)** | Avoids duplicate `seq` inserts and double-bowled balls across instances. | Leader restart pauses ball generation briefly until `app-a` returns; production would add leader election (e.g., Redis lease / advisory lock). |
| **Caddy `lb_policy ip_hash`** | Keeps the per-instance in-memory chat rate limiter (`chatHits`) accurate per client IP without extra Redis round-trips per message. | Shared NAT IPs land on the same instance; production would move rate-limit counters to Redis (`INCR` + `EXPIRE`). |
| **`localStorage` JWT** | Simple stateless auth across both containers for a hackathon build (client checks `exp`; server verifies signature on every request). | Vulnerable if an XSS bug occurred; production would use `HttpOnly`, `Secure`, `SameSite` cookies. |
| **Intent-only AI + parameterized SQL** | Eliminates SQL injection and hallucinated statistics completely. | Narrower than free-form SQL chat, deliberately refusing unsupported questions instead of guessing. |
| **One origin (Express 5 serves `client/dist`)** | Eliminates production CORS issues, extra Nginx containers, and split deploys. Unknown `/api/*` paths return JSON `404` before the `app.use(...)` SPA fallback (Express 5-safe). | Static assets go through Node (mitigated by Caddy compression and immutable hashed Vite bundles). |
| **Tuned Redis (`--save "" --appendonly no`) & Postgres on 887 MiB VPS** | Avoids Redis `BGSAVE` copy-on-write memory spikes; all 5 containers run in **~180 MiB total RAM** (with 2 GB swap safety net). | Redis cache is ephemeral (Postgres remains the durable source of truth). |
| **Both server & client deduplication** | Guarantees zero duplicate balls even across overlapping REST bootstrap and WS reconnect frames. | Small in-memory `Set` in the browser (`seenSeqRef`). |

## Required Contract

All required endpoints and message formats are preserved verbatim — see [README.md](README.md#required-contract).
