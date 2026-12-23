import { useState } from 'react';
import { apiFetch } from '../lib/api.js';

const SUGGESTIONS = [
  'Current score',
  'Top scorer',
  'Boundaries',
  'Last over',
];

export default function AskPanel({ matchId = 'demo' }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submitQuestion = async (raw) => {
    const clean = raw.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError('');
    try {
      const { ok, data } = await apiFetch(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: 'POST',
          body: { question: clean },
        },
      );
      if (!ok || typeof data?.answer !== 'string') {
        setError(data?.error || 'Could not answer that right now.');
        return;
      }
      setHistory((prev) => [
        {
          id: `${Date.now()}-${prev.length}`,
          question: clean,
          answer: data.answer,
          refused: data.intent === 'refuse',
        },
        ...prev.slice(0, 4),
      ]);
      setQuestion('');
    } catch {
      setError('Network error while asking the match.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitQuestion(question);
  };

  return (
    <section
      id="ask"
      aria-labelledby="ask-heading"
      className="scroll-mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
    >
      <div>
        <h2 id="ask-heading" className="text-base font-bold text-slate-900">
          Ask the match
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Grounded in current game SQL · never guesses
        </p>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(s)}
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            {s}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the current game
        </label>
        <input
          id="ask-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
            if (error) setError('');
          }}
          placeholder="e.g. Who took the most wickets?"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-2 focus:outline-offset-0 focus:outline-emerald-600/30"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>

      {error && (
        <p
          role="alert"
          className="mt-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {error}
        </p>
      )}

      {loading && (
        <p className="mt-3 text-xs italic text-slate-500" aria-live="polite">
          Checking stored match data...
        </p>
      )}

      {history.length > 0 && (
        <ul className="mt-3 space-y-2.5" aria-label="Recent answers" aria-live="polite">
          {history.map((item) => (
            <li
              key={item.id}
              className={`rounded-xl border px-3 py-2.5 text-xs ${
                item.refused
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <p className="font-semibold text-slate-900">Q: {item.question}</p>
              <p className="mt-1 text-slate-700">{item.answer}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
