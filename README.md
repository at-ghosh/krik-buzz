# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI commentary, over predictions, a live leaderboard, moderated chat, and SQL-grounded match Q&A.

- Scores update in under 1 second over WebSocket.
- Reconnecting fans replay every missed ball in order with no duplicates (`?since=<seq>`).
- AI never blocks the live feed and never invents match stats.

## Architecture

```mermaid
flowchart LR
    Browser["React + Vite + Tailwind\n(Mobile-first PWA UI)"]
    API["Express 5 Server\n(REST + Static client/dist)"]
    WS["WebSocket /ws\n(Replay-then-live)"]
    Sim["Match Simulator\n(Looping demo match, seq++)"]
    DB[("PostgreSQL (Neon)\nusers, balls JSONB,\npredictions, chat_messages")]
    AI["Groq OpenAI-compatible API\n(with local/template fallback)"]

    Browser -- "HTTP /api/*" --> API
    Browser <-- "WS /ws?matchId=demo&since=N" --> WS
    API --> DB
    API --> AI
    Sim -- "1. Insert ball" --> DB
    Sim -- "2. Publish ball" --> WS
    Sim -. "3. Async commentary" .-> AI
    AI -. "Save + publish ballSeq" .-> DB
```

## Mandatory Requirements (M1–M7)

- **M1 Auth & RBAC:** Signup/login with `bcryptjs` + JWT; `fan` and `admin` roles enforced on the server (`/simulate` is admin-only).
- **M2 Accurate Scoreboard:** Every ball persisted with monotonic `seq`; runs, wickets, legal-ball overs, and run rate match the ball feed.
- **M3 Replay-then-Live WS:** Live fan-out under 1s; reconnect buffers live events while querying missed balls from Postgres, flushes without duplicates, and preserves chat/commentary events (`msg.type !== 'ball' || msg.seq > last`).
- **M4 Predictions & Leaderboard:** Predict next over's runs bucket (`0-5`, `6-10`, `11+`), locked synchronously when the over starts, one per fan per over (DB `UNIQUE` constraint), scored `10` exact / `3` adjacent / `0` otherwise in SQL.
- **M5 Moderated Chat:** Real-time per-match chat, `5 msgs / 10s` rate limit (`HTTP 429` + `Retry-After`) before AI moderation (`HTTP 422`), with local word-boundary fallback if Groq is unavailable.
- **M6 Grounded AI:** Non-blocking one-line commentary per ball (`ballSeq`, never `seq`, saved in `balls.data` JSONB, number-checked, template fallback + cooldown). "Ask the match" maps questions to 11 fixed intents; parameterized SQL scoped to `currentGame()` writes every number and refuses unanswerable questions.
- **M7 Responsive & Accessible UI:** Single-DOM responsive grid, mobile quick-jump pills, loading skeletons, empty/error states, WCAG AA contrast, skip link, `aria-live` updates, modal focus trap, and `prefers-reduced-motion` support.

## Extras & Bonuses Implemented

- **G2 AI Innings Summary:** `GET /api/matches/:id/summary?innings=1|2&game=<n>` computes stats in SQL, generates a 1-sentence recap + 3 highlights via Groq (with `hasInventedNumber()` guard + template fallback + caching), and pushes live `type:"summary"` events when an innings ends.
- **Offline Scorecard PWA:** Web app manifest, SVG icon, Service Worker (`network-first` for HTML + read-only scorecard APIs, `cache-first` for static assets, never caches auth/mutations), plus `localStorage` snapshot fallback with timestamp.
- **Wicket Push Notifications:** Opt-in browser/SW notifications on live wickets (skips replayed history) plus an in-page **Wicket!** alert banner.
- **Voice Ask:** Web Speech API mic button inside **Ask the match** that feeds the transcript into the same SQL-grounded `/ask` endpoint.
- **G1 Two WebSocket Instances with Redis Pub/Sub:** Optional `REDIS_URL` + `RUN_SIM=true|false` leader/follower mode keeps a single simulator while sharing live events, match state, and admin `simulate` commands across instances.

## Required Contract

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Returns `{"status":"ok"}` |
| `POST` | `/api/auth/signup` | `{email,password,name}` → `201 {token,user}` |
| `POST` | `/api/auth/login` | `{email,password}` → `200 {token,user}` |
| `GET` | `/api/matches` | Match list, live `score`, `lastSeq`, `nextOver` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Returns `{"balls":[...]}` strictly after `seq` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Streams `type:"ball"`, `type:"commentary"` (`ballSeq`), and `type:"chat"` |
| `POST` | `/api/matches/:id/predictions` | Auth; `{innings,over,bucket}` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/leaderboard` | Ranked fan points |
| `GET` | `/api/matches/:id/chat?limit=50` | Recent persisted chat messages |
| `POST` | `/api/matches/:id/chat` | Auth; `{text}` (`422` moderated, `429` rate limited) |
| `POST` | `/api/matches/:id/ask` | `{question}` → `{"answer":"...", intent, game}` |
| `GET` | `/api/matches/:id/summary` | Optional `?innings=1|2&game=<n>`; returns summary + 3 highlights (G2) |
| `POST` | `/api/matches/:id/simulate` | Admin auth only; bowls one ball immediately |

## Environment Variables (`server/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | — | Neon PostgreSQL URL (use `sslmode=verify-full`) |
| `JWT_SECRET` | Yes | — | Long random signing secret |
| `ADMIN_EMAIL` | Yes | — | Seeded admin account email |
| `ADMIN_PASSWORD` | Yes | — | Seeded admin account password |
| `PORT` | No | `3000` | HTTP + WebSocket port |
| `GROQ_API_KEY` | No | unset | Groq key for moderation, commentary, and Ask intents (falls back gracefully if unset) |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Chat/commentary/intent model ID |
| `GROQ_MODERATION_MODEL` | No | `GROQ_MODEL` | Moderation model ID (also supports `meta-llama/llama-guard-4-12b`) |
| `GROQ_COMMENTARY_ALL` | No | `false` | Set `true` to use live AI on quiet dots/singles too (uses more quota) |
| `REDIS_URL` | No | unset | Optional Redis URL for G1 two-instance pub/sub + shared match state |
| `RUN_SIM` | No | `true` | Set `false` on follower instances so only one server runs the simulator |

See [server/.env.example](server/.env.example).

## Local Development

```bash
# 1. Install dependencies
npm run install:all

# 2. Configure server/.env from server/.env.example

# 3. Start backend (Terminal 1)
cd server && npm start

# 4. Start frontend dev server with /api & /ws proxy (Terminal 2)
cd client && npm run dev
```

Open `http://localhost:5173`.

## Single-Service Production Build (Local Check)

```bash
npm run build   # outputs client/dist
npm start       # Express serves client/dist + /api + /ws on http://localhost:3000
```

## Running Tests

With the server running (uses `BASE_URL` if set, otherwise `http://localhost:$PORT`):

```bash
# All suites (Phase 0, 3, 4, 5)
npm run test:all

# Against a deployed URL (from server/ with .env or exported ADMIN_EMAIL/ADMIN_PASSWORD)
BASE_URL=https://your-app.example.com npm --prefix server run test:all
```

*Note: running the test suites inserts temporary test fan users, predictions, and chat messages into the target database.*

## Running G1 (Two WebSocket Instances with Redis)

```bash
# Start Redis (local or Upstash/Redis Cloud URL in REDIS_URL)
# Terminal 1 — Leader (runs simulator)
cd server
PORT=3000 RUN_SIM=true REDIS_URL=redis://localhost:6379 npm start

# Terminal 2 — Follower (no simulator, shares state + events via Redis)
cd server
PORT=3001 RUN_SIM=false REDIS_URL=redis://localhost:6379 npm start

# Terminal 3 — Verify cross-instance fan-out, chat, state sync, and simulate forwarding
cd server
node --env-file=.env test-g1.js
```

## Deployment (Single Service)

**Important:** **Vercel serverless functions cannot run `server/`** (no long-lived WebSockets or continuous match loop). Choose an **always-on** Node host that **does not sleep**—e.g., **Railway**, **Render paid Starter**, **Fly.io** (`min_machines_running = 1` / `auto_stop_machines = 'off'`), or a VPS. (If you want Vercel for the frontend only, `server/` still needs one of those always-on hosts plus CORS + API/WS URL env vars.)

1. Push the repository to GitHub (confirm `server/.env` is ignored by `.gitignore`).
2. Create one Node 22.9+ web service pointing to the repo root:
   - **Build command:** `npm run install:all && npm run build`
   - **Start command:** `npm start` *(or `node server/server.js` if the host runs Node < 22.9)*
   - **Health check path:** `/api/health`
3. Configure the environment variables listed above in the host dashboard (use `sslmode=verify-full` on `DATABASE_URL`).
4. Run `BASE_URL=https://<your-url> npm --prefix server run test:all` to verify the live deployment end-to-end.

## 3-Minute Hackathon Demo Script

1. **Live match & reconnect (~30s):** Open two windows side by side. Show the score ticking every ~2s. Briefly toggle DevTools → Network → **Offline**, let a ball or two pass, turn it back **Online**, and point out the amber reconnecting banner + zero missed or duplicated `seq` balls.
2. **RBAC (~25s):** Sign up as a fan—no **Bowl ball** button (`POST /simulate` returns `403`). Log in as admin—**Bowl ball** appears and pushes a ball to every open tab in under 1 second.
3. **Predictions & live leaderboard (~35s):** As a fan, pick a bucket for the next open over and click **Lock prediction**. Refresh to show it stays locked. Wait for the over to finish and watch points (`10 / 3 / 0`) appear on the leaderboard with `(You)`.
4. **Chat moderation & rate limit (~30s):** Post `"He killed that ball!"` (allowed across tabs). Post `"shut up loser"` (blocked inline with `422`). Send 6 quick messages (6th blocked with `429`).
5. **Non-blocking AI commentary & Ask the match (~40s):** Point out `ball` appears immediately with `"Generating commentary..."` before `AI` (or quota-safe `Auto`) commentary fills in and survives refresh. Click **Current score** and **Top scorer** in **Ask the match**, then ask `"Who will win?"` or `"What's the weather?"` to show the amber refusal with zero invented numbers.
6. **Mobile & accessibility (~20s):** Resize to `390px`—show the quick-jump pills, no horizontal overflow, and `Tab` through the skip link, pills, and **Log in** focus-trapped modal.
