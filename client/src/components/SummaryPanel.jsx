import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';

export default function SummaryPanel({ matchId = 'demo', liveSummary, currentInnings }) {
  const [selectedInnings, setSelectedInnings] = useState(currentInnings || 1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(
    async (innings) => {
      setLoading(true);
      setError('');
      try {
        const { ok, data: body } = await apiFetch(
          `/api/matches/${encodeURIComponent(matchId)}/summary?innings=${innings}`,
        );
        if (!ok || !body) {
          setError(body?.error || 'Could not load innings summary.');
          return;
        }
        setData(body);
      } catch {
        setError('Network error loading innings summary.');
      } finally {
        setLoading(false);
      }
    },
    [matchId],
  );

  useEffect(() => {
    loadSummary(selectedInnings);
  }, [selectedInnings, loadSummary]);

  // Auto-update when the server pushes a completed innings summary over WebSocket.
  useEffect(() => {
    if (!liveSummary || liveSummary.empty) return;
    if (liveSummary.innings === selectedInnings) {
      setData(liveSummary);
      setLoading(false);
    }
  }, [liveSummary, selectedInnings]);

  return (
    <section
      id="summary"
      aria-labelledby="summary-heading"
      className="scroll-mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="summary-heading" className="text-base font-bold text-slate-900">
              Innings summary
            </h2>
            {data && !data.empty && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  data.source === 'groq'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {data.source === 'groq' ? 'AI' : 'Auto'}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Grounded recap + 3 highlights (G2)
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Select innings"
            className="inline-flex rounded-lg bg-slate-100 p-0.5"
          >
            {[1, 2].map((inn) => (
              <button
                key={inn}
                type="button"
                aria-pressed={selectedInnings === inn}
                onClick={() => setSelectedInnings(inn)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                  selectedInnings === inn
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Inn {inn}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => loadSummary(selectedInnings)}
            disabled={loading}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            {loading ? '...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {error}
        </p>
      )}

      {loading && !data ? (
        <div className="mt-3 space-y-2" aria-label="Loading innings summary">
          <div className="h-4 w-3/4 animate-pulse motion-reduce:animate-none rounded bg-slate-100" />
          <div className="h-3 w-full animate-pulse motion-reduce:animate-none rounded bg-slate-100" />
          <div className="h-3 w-5/6 animate-pulse motion-reduce:animate-none rounded bg-slate-100" />
        </div>
      ) : data?.empty ? (
        <p className="mt-3 rounded-xl border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
          {data.summary}
        </p>
      ) : data ? (
        <div className="mt-3 space-y-3">
          <p className="text-sm font-medium text-slate-900">{data.summary}</p>
          {Array.isArray(data.highlights) && data.highlights.length > 0 && (
            <ol className="space-y-1.5 text-xs text-slate-700 sm:text-sm" aria-label="Top 3 innings highlights">
              {data.highlights.map((h, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white tabular-nums">
                    {i + 1}
                  </span>
                  <span className="min-w-0 break-words">{h}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </section>
  );
}
