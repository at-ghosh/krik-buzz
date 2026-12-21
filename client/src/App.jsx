import { useMemo } from 'react';
import { useMatchFeed } from './hooks/useMatchFeed.js';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import { getBallAnnouncement } from './lib/ballFormat.js';

export default function App() {
  const { match, score, balls, status, error, lastSeq, reconnect } = useMatchFeed('demo');

  const latestBall = balls[0] || null;

  const thisOverBalls = useMemo(() => {
    if (!latestBall) return [];
    return balls
      .filter(
        (b) =>
          b.game === latestBall.game &&
          b.innings === latestBall.innings &&
          b.over === latestBall.over,
      )
      .sort((a, b) => a.seq - b.seq);
  }, [balls, latestBall]);

  const announcement = useMemo(() => getBallAnnouncement(latestBall), [latestBall]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#ball-feed"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-emerald-500"
      >
        Skip to ball feed
      </a>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-sm font-black text-white"
              aria-hidden="true"
            >
              K
            </span>
            <div>
              <h1 className="text-base font-bold leading-tight tracking-tight text-slate-900 sm:text-lg">
                Krikbuzz Live
              </h1>
              <p className="text-xs text-slate-500">Real-time match centre</p>
            </div>
          </div>

          {(status === 'reconnecting' || status === 'error') && (
            <button
              type="button"
              onClick={reconnect}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              Reconnect
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-6">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {status === 'reconnecting' && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <span>
              Connection interrupted. Reconnecting from ball #{lastSeq} so you miss nothing...
            </span>
            <button
              type="button"
              onClick={reconnect}
              className="rounded-md bg-amber-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-900"
            >
              Retry now
            </button>
          </div>
        )}

        {status === 'error' && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950"
          >
            <span>{error || 'Could not connect to the live match server.'}</span>
            <button
              type="button"
              onClick={reconnect}
              className="rounded-md bg-red-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {status === 'loading' && !score ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
            <p className="text-sm font-medium text-slate-700">Loading live match...</p>
            <p className="mt-1 text-xs text-slate-500">Fetching the latest scoreboard and balls.</p>
          </div>
        ) : status === 'error' && !score ? null : (
          <>
            <Scoreboard
              match={match}
              score={score}
              status={status}
              lastSeq={lastSeq}
              thisOverBalls={thisOverBalls}
            />
            <BallFeed balls={balls} status={status} />
          </>
        )}
      </main>
    </div>
  );
}
