# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI commentary, over predictions, a live leaderboard, moderated chat, and SQL-grounded match Q&A.

- **Live URL:** **https://krikbuzz.atray.me**
- **Architecture, data model & trade-offs:** **[ARCHITECTURE.md](ARCHITECTURE.md)**
- Scores update in under 1 second over WebSocket (`wss://krikbuzz.atray.me/ws`).
- Reconnecting fans replay every missed ball in order with no duplicates (`?since=<seq>`).
- AI never blocks the live feed and never invents match stats.

## Feature Status

| ID | Feature | Status |
|---|---|---|
| M1 | Signup/login (`bcryptjs` + JWT) with server-enforced `fan` and `admin` roles | Complete & Live |
| M2 | Every ball persisted with monotonic `seq`; exact runs, wickets, legal-ball overs & run rate | Complete & Live |
| M3 | WebSocket fan-out `<1s`; reconnect buffers live events and replays missed balls with no duplicates | Complete & Live |
| M4 | Next-over bucket predictions (`0-5`, `6-10`, `11+`), locked on start, `10`/`3`/`0` scoring & live leaderboard | Complete & Live |
| M5 | Realtime per-match chat, `5 msgs / 10s` rate limit (`HTTP 429`), AI moderation (`HTTP 422`) + local fallback | Complete & Live |
| M6 | Non-blocking AI commentary (`ballSeq`, number-checked, template fallback) + intent-only SQL "Ask the match" | Complete & Live |
| M7 | Responsive mobile UI, quick-jump pills, loading/empty/error states, WCAG AA contrast, focus trap & `aria-live` | Complete & Live |
| G1 | Two WebSocket instances (`app-a` leader / `app-b` follower) synced via Redis pub/sub & shared state | Complete & Live (`4/4` PASS) |
| G2 | Grounded AI innings summary with 3 highlights, cached & pushed live on innings end | Complete & Live |
| Bonus | Offline scorecard PWA (`manifest.webmanifest`, `sw.js`, `localStorage` snapshot fallback) | Complete & Live |
| Bonus | Opt-in wicket notifications (OS/SW + in-page **Wicket!** toast) | Complete & Live |
| Bonus | Voice Ask mic input (Web Speech API fed into SQL-grounded `/ask`) | Complete & Live |

*Latest live verification against `https://krikbuzz.atray.me`: **33/33 checks passed** (`test-g1.js` `4/4` + `test:all` `29/29` across 5 suites in 15s, ball `#151` delivered in `102ms`).*

## Test Logins

- **Fan account:** Create one instantly via **Sign up** on **https://krikbuzz.atray.me** (or `POST /api/auth/signup`). Fans can predict overs, chat, ask questions, and view summaries; admin-only `POST /api/matches/demo/simulate` returns `403`.
- **Admin account:** Automatically seeded from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables on server startup. **No real credentials are stored in this public repository** — set your own in `.env` when running locally, or use the admin login shared separately in the private submission notes to test the **Bowl ball** button on the live site.

## Architecture Overview

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for the full architecture diagram, replay-then-live sequence diagram, database schema, Redis channels, AI guardrails, and engineering trade-offs.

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
# All 5 suites (Phase 0, 3, 4, 5, and G2)
npm run test:all

# Against the live deployment (from server/ with .env or exported ADMIN_EMAIL/ADMIN_PASSWORD)
BASE_URL=https://krikbuzz.atray.me npm --prefix server run test:all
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

## AI Usage Log

### 1. AI Inside the Running App (Groq API — `openai/gpt-oss-20b`)

| Feature | Role of AI | Guardrail & Fallback |
|---|---|---|
| Chat moderation | Classifies non-obvious harassment/abuse while allowing sports banter (e.g., *"killed that ball"*) | Rate limit runs first (`429`); local regex filter blocks obvious abuse at `0ms`; falls back to local filter on outage |
| Ball commentary | Writes one short line per key ball (wicket, 4, 6, end-of-over) from structured ball JSON only | Non-blocking (`ballSeq`); `hasInventedNumber()` rejects hallucinated numbers; `Retry-After` cooldown + varied template fallback; zero calls when no WS viewers are connected |
| Ask the Match | Maps a fan's question to 1 of 11 fixed JSON intents (`score`, `top_scorer`, `refuse`, etc.) | Never writes SQL or numbers; parameterized SQL scoped to `game` produces all stats; deterministic keyword fallback + refusal guard |
| Innings Summary (G2) | Phrases a 1-sentence recap + 3 highlights from SQL-computed innings stats | `hasInventedNumber()` guard; cached per `(matchId, game, innings, ballCount)`; template fallback |

### 2. AI Used During Development

- Used an AI coding assistant across Phases 0–8D for code generation/refactoring, debugging, test scripts, Docker/Caddy VPS deployment config, and documentation drafting (`README.md`, `ARCHITECTURE.md`).
- Every change was reviewed and verified by running builds, automated suites (`test-phase0.js`, `test-phase3.js`, `test-phase4.js`, `test-phase5.js`, `test-g1.js`, `test-g2.js`), and live checks against `https://krikbuzz.atray.me`.

## Deployment

### Live Stack (Docker Compose + Caddy on VPS)

Deployed as 5 lightweight containers in [compose.yaml](compose.yaml) with [Dockerfile](Dockerfile) and [Caddyfile](Caddyfile) on a 2 vCPU / 887 MiB RAM VPS (+ 2 GB swap):

- **Caddy 2:** automatic Let's Encrypt HTTPS, HTTP/2, WebSocket proxying, and `lb_policy ip_hash` (keeps in-memory chat rate limiting consistent per client IP).
- **`app-a` (`RUN_SIM=true`) & `app-b` (`RUN_SIM=false`):** two `node:22-alpine` containers running `krikbuzz:1.0`, synced via Redis pub/sub (`~180 MiB` RAM total across all 5 containers).
- **PostgreSQL 17 & Redis 7:** internal-only Docker network (no public ports), tuned for low RAM.

```bash
# Build locally (linux/amd64) and transfer to VPS
docker build -t krikbuzz:1.0 .
docker save krikbuzz:1.0 | gzip > krikbuzz-1.0.tar.gz
scp krikbuzz-1.0.tar.gz compose.yaml Caddyfile <user>@<host>:/opt/krikbuzz/

# On the VPS (with /opt/krikbuzz/.env configured from server/.env.example)
docker load -i krikbuzz-1.0.tar.gz
docker compose up -d
docker compose exec -e BASE_A=http://app-a:3000 -e BASE_B=http://app-b:3000 app-a node test-g1.js
```

### Alternative Single-Service Cloud Host

**Important:** **Vercel serverless functions cannot run `server/`** (no long-lived WebSockets or continuous match loop). For managed hosting, choose an **always-on** Node host (**Railway**, **Render paid Starter**, or **Fly.io** with `min_machines_running = 1`):

1. Push the repository to GitHub (confirm `.env` is ignored by `.gitignore`).
2. Create one Node 22.9+ web service pointing to the repo root:
   - **Build command:** `npm run install:all && npm run build`
   - **Start command:** `npm start` *(or `node server/server.js` if the host runs Node < 22.9)*
   - **Health check path:** `/api/health`
3. Configure the environment variables listed above in the host dashboard (use `sslmode=verify-full` for Neon Postgres).
4. Run `BASE_URL=https://<your-url> npm --prefix server run test:all` to verify the live deployment end-to-end.

## 3-Minute Hackathon Demo Script

1. **Live match & reconnect (~30s):** Open two windows side by side. Show the score ticking every ~2s. Briefly toggle DevTools → Network → **Offline**, let a ball or two pass, turn it back **Online**, and point out the amber reconnecting banner + zero missed or duplicated `seq` balls.
2. **RBAC (~25s):** Sign up as a fan—no **Bowl ball** button (`POST /simulate` returns `403`). Log in as admin—**Bowl ball** appears and pushes a ball to every open tab in under 1 second.
3. **Predictions & live leaderboard (~35s):** As a fan, pick a bucket for the next open over and click **Lock prediction**. Refresh to show it stays locked. Wait for the over to finish and watch points (`10 / 3 / 0`) appear on the leaderboard with `(You)`.
4. **Chat moderation & rate limit (~30s):** Post `"He killed that ball!"` (allowed across tabs). Post `"shut up loser"` (blocked inline with `422`). Send 6 quick messages (6th blocked with `429`).
5. **Non-blocking AI commentary & Ask the match (~40s):** Point out `ball` appears immediately with `"Generating commentary..."` before `AI` (or quota-safe `Auto`) commentary fills in and survives refresh. Click **Current score** and **Top scorer** in **Ask the match**, then ask `"Who will win?"` or `"What's the weather?"` to show the amber refusal with zero invented numbers.
6. **Mobile & accessibility (~20s):** Resize to `390px`—show the quick-jump pills, no horizontal overflow, and `Tab` through the skip link, pills, and **Log in** focus-trapped modal.
