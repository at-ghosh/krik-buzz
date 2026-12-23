import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';

const STORAGE_KEY = 'krikbuzz_predictions';
const MAX_STORED_ENTRIES = 25;

const BUCKETS = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady over' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

function loadSavedPredictions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistPredictions(map) {
  try {
    const entries = Object.entries(map).slice(-MAX_STORED_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage errors.
  }
}

export default function PredictionPanel({
  matchId = 'demo',
  nextOver,
  latestBall,
  user,
  token,
  onOpenAuth,
  onAuthExpired,
  onPredicted,
  onSyncNextOver,
}) {
  const [selected, setSelected] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savedMap, setSavedMap] = useState(loadSavedPredictions);

  const predKey =
    user && nextOver
      ? `${user.id}:${nextOver.game}:${nextOver.innings}:${nextOver.over}`
      : '';
  const savedBucket = predKey ? savedMap[predKey] : null;

  const overAlreadyStarted = Boolean(
    latestBall &&
      nextOver &&
      latestBall.game === nextOver.game &&
      latestBall.innings === nextOver.innings &&
      latestBall.over === nextOver.over,
  );

  useEffect(() => {
    setError('');
    setNotice('');
    setSelected('');
  }, [nextOver?.game, nextOver?.innings, nextOver?.over, user?.id]);

  const recordPrediction = (key, value) => {
    if (!key) return;
    setSavedMap((prev) => {
      const updated = { ...prev, [key]: value };
      persistPredictions(updated);
      return updated;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user || !token) {
      onOpenAuth('login');
      return;
    }
    if (!nextOver || overAlreadyStarted) {
      setError('That over just started. Waiting for the next open over.');
      return;
    }
    if (!selected) {
      setError('Pick a run bucket first.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');

    try {
      const { ok, status, data } = await apiFetch(
        `/api/matches/${encodeURIComponent(matchId)}/predictions`,
        {
          method: 'POST',
          token,
          body: {
            innings: nextOver.innings,
            over: nextOver.over,
            bucket: selected,
          },
        },
      );

      if (ok) {
        recordPrediction(predKey, selected);
        setNotice(`Locked in ${selected} runs for Innings ${nextOver.innings}, Over ${nextOver.over}.`);
        onPredicted?.();
        return;
      }

      if (status === 401) {
        onAuthExpired?.();
        setError('Your session expired. Please log in again.');
        return;
      }

      if (status === 409 && data?.open) {
        onSyncNextOver?.(data.open);
        setNotice(
          `Previous over locked! Switched to Innings ${data.open.innings}, Over ${data.open.over}.`,
        );
        return;
      }

      if (status === 409 && typeof data?.error === 'string' && data.error.toLowerCase().includes('already')) {
        recordPrediction(predKey, 'submitted');
        setNotice('You already predicted this over.');
        return;
      }

      setError(data?.error || 'Could not submit prediction.');
    } catch {
      setError('Network error while saving your prediction.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="predict"
      aria-labelledby="predict-heading"
      className="scroll-mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="predict-heading" className="text-base font-bold text-slate-900">
            Predict next over
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            10 pts exact · 3 pts adjacent bucket
          </p>
        </div>
        {nextOver && (
          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200 tabular-nums">
            Inn {nextOver.innings} · Ov {nextOver.over}
          </span>
        )}
      </div>

      {!nextOver ? (
        <div className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-center">
          <p className="text-sm font-medium text-slate-600">Loading next open over...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Game {nextOver.game} · Locks on first ball of Over {nextOver.over}
            </span>
          </div>

          <fieldset
            disabled={!user || submitting || overAlreadyStarted || Boolean(savedBucket)}
            className="grid grid-cols-3 gap-2"
          >
            <legend className="sr-only">
              Runs bucket for innings {nextOver.innings}, over {nextOver.over}
            </legend>
            {BUCKETS.map((b) => {
              const isChosen =
                savedBucket === b.value || (!savedBucket && selected === b.value);
              return (
                <button
                  key={b.value}
                  type="button"
                  aria-pressed={isChosen}
                  onClick={() => {
                    setSelected(b.value);
                    setError('');
                  }}
                  className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-2 py-3 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60 ${
                    isChosen
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-emerald-400 hover:bg-emerald-50/50'
                  }`}
                >
                  <span className="text-sm font-bold tabular-nums">{b.label}</span>
                  <span
                    className={`mt-0.5 text-[11px] ${
                      isChosen ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    {b.hint}
                  </span>
                </button>
              );
            })}
          </fieldset>

          {overAlreadyStarted && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              Over {nextOver.over} just started — loading the next open over...
            </p>
          )}

          {savedBucket && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900"
            >
              {savedBucket === 'submitted'
                ? `Prediction locked for Innings ${nextOver.innings}, Over ${nextOver.over}.`
                : `Prediction locked: ${savedBucket} runs for Innings ${nextOver.innings}, Over ${nextOver.over}.`}{' '}
              Points score when the over ends.
            </p>
          )}

          {notice && !savedBucket && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900"
            >
              {notice}
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
            >
              {error}
            </p>
          )}

          {!user ? (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              Log in to predict
            </button>
          ) : savedBucket ? (
            <p className="text-center text-xs text-slate-500">
              Wait for Over {nextOver.over} to begin to predict the next one.
            </p>
          ) : (
            <button
              type="submit"
              disabled={submitting || overAlreadyStarted || !selected}
              className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              {submitting ? 'Locking prediction...' : 'Lock prediction'}
            </button>
          )}
        </form>
      )}
    </section>
  );
}
