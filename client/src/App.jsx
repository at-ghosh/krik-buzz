import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMatchFeed } from './hooks/useMatchFeed.js';
import { useAuth } from './hooks/useAuth.js';
import { useWicketAlerts } from './hooks/useWicketAlerts.js';
import { apiFetch } from './lib/api.js';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import AuthModal from './components/AuthModal.jsx';
import PredictionPanel from './components/PredictionPanel.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskPanel from './components/AskPanel.jsx';
import SummaryPanel from './components/SummaryPanel.jsx';
import { getBallAnnouncement } from './lib/ballFormat.js';

function isOverOrInningsEnd(ball) {
  if (!ball?.score) return false;
  if (ball.extra === null && ball.score.overs?.endsWith('.0')) return true;
  if (ball.score.wickets === 10) return true;
  if (ball.score.target !== null && ball.score.runs >= ball.score.target) return true;
  return false;
}

export default function App() {
  const {
    match,
    score,
    balls,
    chatMessages,
    chatLoading,
    addChatMessage,
    liveSummary,
    offlineSavedAt,
    status,
    error,
    lastSeq,
    reconnect,
    refreshMatch,
    setNextOver,
  } = useMatchFeed('demo');
  const { token, user, login, signup, logout } = useAuth();

  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });
  const [leaderboard, setLeaderboard] = useState([]);
  const [lbLoading, setLbLoading] = useState(true);
  const [lbError, setLbError] = useState('');
  const [simBusy, setSimBusy] = useState(false);
  const [adminNotice, setAdminNotice] = useState('');

  const handledBallSeqRef = useRef(0);
  const lbDelayTimerRef = useRef(null);

  const latestBall = balls[0] || null;
  const nextOver = match?.nextOver || null;
  const wicketAlerts = useWicketAlerts(latestBall, status);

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

  const fetchLeaderboard = useCallback(async () => {
    setLbLoading(true);
    try {
      const { ok, data } = await apiFetch('/api/matches/demo/leaderboard');
      if (!ok || !Array.isArray(data?.leaderboard)) {
        setLbError(data?.error || 'Could not load leaderboard.');
        return;
      }
      setLeaderboard(data.leaderboard);
      setLbError('');
    } catch {
      setLbError('Network error loading leaderboard.');
    } finally {
      setLbLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaderboard();
    const timer = setInterval(fetchLeaderboard, 10000);
    return () => {
      clearInterval(timer);
      if (lbDelayTimerRef.current !== null) clearTimeout(lbDelayTimerRef.current);
    };
  }, [fetchLeaderboard]);

  // Keep nextOver and leaderboard synced as overs start and finish.
  useEffect(() => {
    if (!latestBall) return;
    const isInitialBatch = handledBallSeqRef.current === 0;
    const isNewBall = latestBall.seq > handledBallSeqRef.current;
    if (isNewBall) handledBallSeqRef.current = latestBall.seq;

    const startedOpenOver =
      nextOver &&
      latestBall.game === nextOver.game &&
      latestBall.innings === nextOver.innings &&
      latestBall.over === nextOver.over;
    const endedOver = isNewBall && isOverOrInningsEnd(latestBall);

    if (startedOpenOver || (endedOver && !isInitialBatch)) {
      refreshMatch();
    }
    if (endedOver && !isInitialBatch) {
      if (lbDelayTimerRef.current !== null) clearTimeout(lbDelayTimerRef.current);
      // Give the server a moment to finish scoring predictions in Postgres.
      lbDelayTimerRef.current = setTimeout(() => {
        fetchLeaderboard();
      }, 800);
    }
  }, [latestBall, nextOver, refreshMatch, fetchLeaderboard]);

  const openAuth = useCallback((mode = 'login') => {
    setAuthModal({ open: true, mode });
  }, []);

  const closeAuth = useCallback(() => {
    setAuthModal((prev) => ({ ...prev, open: false }));
  }, []);

  const handleAuthExpired = useCallback(() => {
    logout();
    setAuthModal({ open: true, mode: 'login' });
  }, [logout]);

  const handleSimulateBall = async () => {
    if (!token || user?.role !== 'admin') return;
    setSimBusy(true);
    setAdminNotice('');
    try {
      const { ok, status: httpStatus, data } = await apiFetch('/api/matches/demo/simulate', {
        method: 'POST',
        token,
      });
      if (httpStatus === 401) {
        handleAuthExpired();
        return;
      }
      if (!ok) {
        setAdminNotice(data?.error || 'Could not simulate ball.');
      }
    } catch {
      setAdminNotice('Network error while simulating ball.');
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#ball-feed"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-emerald-500"
      >
        Skip to ball feed
      </a>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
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

          <div className="flex flex-wrap items-center gap-2">
            {wicketAlerts.supported && (
              <button
                type="button"
                onClick={wicketAlerts.toggle}
                disabled={wicketAlerts.permission === 'denied'}
                aria-pressed={wicketAlerts.enabled}
                title={
                  wicketAlerts.permission === 'denied'
                    ? 'Notifications are blocked in browser settings'
                    : wicketAlerts.enabled
                      ? 'Disable wicket alerts'
                      : 'Enable wicket alerts'
                }
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                  wicketAlerts.enabled
                    ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {wicketAlerts.permission === 'denied'
                  ? 'Alerts blocked'
                  : wicketAlerts.enabled
                    ? 'Alerts on'
                    : 'Wicket alerts'}
              </button>
            )}

            {(status === 'reconnecting' || status === 'error') && (
              <button
                type="button"
                onClick={reconnect}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              >
                Reconnect
              </button>
            )}

            {user ? (
              <>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={handleSimulateBall}
                    disabled={simBusy}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  >
                    {simBusy ? 'Bowling...' : 'Bowl ball'}
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800">
                  <span className="max-w-28 truncate">{user.name}</span>
                  {user.role === 'admin' && (
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      Admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={logout}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuth('login')}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => openAuth('signup')}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-6">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {wicketAlerts.wicketToast && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-600 px-4 py-3 text-sm font-medium text-white shadow-md"
          >
            <span>
              <strong className="font-bold uppercase tracking-wide">Wicket!</strong>{' '}
              {wicketAlerts.wicketToast.text}
            </span>
            <button
              type="button"
              onClick={wicketAlerts.dismissToast}
              className="rounded-md bg-red-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {adminNotice && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-900"
          >
            <span>{adminNotice}</span>
            <button
              type="button"
              onClick={() => setAdminNotice('')}
              className="font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Dismiss
            </button>
          </div>
        )}

        {status === 'reconnecting' && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <span>
              {offlineSavedAt
                ? `Offline mode — showing saved scorecard from ${new Date(offlineSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Will sync from ball #${lastSeq} when back online.`
                : `Connection interrupted. Reconnecting from ball #${lastSeq} so you miss nothing...`}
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
          <div className="grid gap-6 lg:grid-cols-3 lg:items-start" role="status" aria-live="polite">
            <div className="space-y-4 lg:col-span-2">
              <div className="h-48 animate-pulse motion-reduce:animate-none rounded-2xl bg-slate-200" />
              <div className="h-24 animate-pulse motion-reduce:animate-none rounded-xl bg-slate-200" />
              <div className="h-24 animate-pulse motion-reduce:animate-none rounded-xl bg-slate-200" />
            </div>
            <div className="space-y-4">
              <div className="h-44 animate-pulse motion-reduce:animate-none rounded-2xl bg-slate-200" />
              <div className="h-40 animate-pulse motion-reduce:animate-none rounded-2xl bg-slate-200" />
            </div>
            <span className="sr-only">Loading live match scoreboard and recent balls...</span>
          </div>
        ) : status === 'error' && !score ? null : (
          <>
            <nav
              aria-label="Jump to section"
              className="-mx-1.5 mb-3 flex gap-2 overflow-x-auto px-1.5 py-1.5 lg:hidden"
            >
              {[
                ['#scoreboard', 'Score'],
                ['#summary', 'Summary'],
                ['#predict', 'Predict'],
                ['#leaderboard', 'Board'],
                ['#chat', 'Chat'],
                ['#ask', 'Ask'],
                ['#ball-feed', 'Feed'],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-emerald-300 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                >
                  {label}
                </a>
              ))}
            </nav>

            <div className="grid gap-6 lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:items-start">
              <div className="min-w-0 lg:col-span-2">
                <Scoreboard
                  match={match}
                  score={score}
                  status={status}
                  lastSeq={lastSeq}
                  thisOverBalls={thisOverBalls}
                />
              </div>

              <aside
                className="min-w-0 space-y-5 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-6"
                aria-label="Predictions, leaderboard, chat, and ask the match"
              >
                <PredictionPanel
                  nextOver={nextOver}
                  latestBall={latestBall}
                  user={user}
                  token={token}
                  onOpenAuth={openAuth}
                  onAuthExpired={handleAuthExpired}
                  onPredicted={fetchLeaderboard}
                  onSyncNextOver={setNextOver}
                />
                <Leaderboard
                  rows={leaderboard}
                  loading={lbLoading}
                  error={lbError}
                  currentUserId={user?.id}
                  onRefresh={fetchLeaderboard}
                />
                <ChatPanel
                  messages={chatMessages}
                  loading={chatLoading}
                  user={user}
                  token={token}
                  onNewMessage={addChatMessage}
                  onOpenAuth={openAuth}
                  onAuthExpired={handleAuthExpired}
                />
                <AskPanel />
              </aside>

              <div className="min-w-0 space-y-6 lg:col-span-2">
                <SummaryPanel liveSummary={liveSummary} currentInnings={score?.innings} />
                <BallFeed balls={balls} status={status} />
              </div>
            </div>
          </>
        )}
      </main>

      <AuthModal
        open={authModal.open}
        initialMode={authModal.mode}
        onClose={closeAuth}
        onLogin={login}
        onSignup={signup}
      />
    </div>
  );
}
