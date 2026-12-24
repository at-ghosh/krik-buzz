import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';

const SUGGESTIONS = [
  'Current score',
  'Top scorer',
  'Boundaries',
  'Last over',
];

function getSpeechRecognition() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export default function AskPanel({ matchId = 'demo' }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const voiceSupported = Boolean(getSpeechRecognition());

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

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

  const toggleVoice = () => {
    const SpeechRec = getSpeechRecognition();
    if (!SpeechRec) return;

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    setError('');
    const recognition = new SpeechRec();
    recognition.lang = navigator.language || 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => {
      setListening(false);
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Microphone permission denied. Type your question instead.');
      } else if (event.error === 'no-speech') {
        setError('No speech detected. Try again.');
      } else if (event.error !== 'aborted') {
        setError('Voice input failed. Type your question instead.');
      }
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
      setError('Could not start voice input right now.');
    }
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
        {voiceSupported && (
          <button
            type="button"
            onClick={toggleVoice}
            disabled={loading}
            aria-pressed={listening}
            aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
            title={listening ? 'Stop listening' : 'Ask with voice'}
            className={`inline-flex shrink-0 items-center justify-center rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
              listening
                ? 'border-red-500 bg-red-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <svg
              className={`h-4 w-4 ${listening ? 'animate-pulse motion-reduce:animate-none' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          {loading ? '...' : 'Ask'}
        </button>
      </form>

      {listening && (
        <p className="mt-2 text-xs font-medium text-red-700" aria-live="polite">
          Listening... speak your question about the match.
        </p>
      )}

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
