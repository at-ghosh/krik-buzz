import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';

const MAX_LEN = 280;

function formatTime(value) {
  try {
    return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatPanel({
  matchId = 'demo',
  messages,
  loading,
  user,
  token,
  onNewMessage,
  onOpenAuth,
  onAuthExpired,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const shouldStickRef = useRef(true);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    shouldStickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
  };

  useEffect(() => {
    const el = listRef.current;
    if (el && shouldStickRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user || !token) {
      onOpenAuth('login');
      return;
    }
    const clean = text.trim();
    if (!clean) return;

    setSending(true);
    setError('');
    try {
      const { ok, status, data } = await apiFetch(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        {
          method: 'POST',
          token,
          body: { text: clean },
        },
      );

      if (ok && data) {
        shouldStickRef.current = true;
        onNewMessage?.(data);
        setText('');
        return;
      }

      if (status === 401) {
        onAuthExpired?.();
        setError('Your session expired. Please log in again.');
        return;
      }
      if (status === 422) {
        setError(data?.error || 'Message blocked by moderation.');
        return;
      }
      if (status === 429) {
        setError(data?.error || 'Slow down — max 5 messages per 10 seconds.');
        return;
      }
      setError(data?.error || 'Could not send message.');
    } catch {
      setError('Network error while sending message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      id="chat"
      aria-labelledby="chat-heading"
      className="scroll-mt-4 flex flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="chat-heading" className="text-base font-bold text-slate-900">
            Live chat
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Max 5 msgs / 10s · AI moderated
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
          {messages.length}
        </span>
      </div>

      <div
        ref={listRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Match chat messages"
        className="mt-3 h-64 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-2.5"
      >
        {loading && messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">Loading chat...</p>
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            No messages yet. Start the banter!
          </p>
        ) : (
          messages.map((m) => {
            const isMe = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`rounded-lg px-3 py-2 text-sm shadow-2xs ring-1 ${
                  isMe
                    ? 'bg-emerald-50 ring-emerald-200'
                    : 'bg-white ring-slate-200/80'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-slate-900">
                    {m.name}
                    {isMe && (
                      <span className="ml-1.5 rounded bg-emerald-100 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                        You
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-slate-500">
                    {formatTime(m.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-sm text-slate-800">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {error}
        </p>
      )}

      {user ? (
        <form onSubmit={handleSubmit} className="mt-3 space-y-2">
          <label htmlFor="chat-input" className="sr-only">
            Send a chat message
          </label>
          <div className="flex gap-2">
            <input
              id="chat-input"
              type="text"
              maxLength={MAX_LEN}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (error) setError('');
              }}
              placeholder="Say something about the match..."
              className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-2 focus:outline-offset-0 focus:outline-emerald-600/30"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            >
              {sending ? '...' : 'Send'}
            </button>
          </div>
          <p className="text-right text-[11px] tabular-nums text-slate-500">
            {text.length}/{MAX_LEN}
          </p>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => onOpenAuth('login')}
          className="mt-3 w-full rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          Log in to chat
        </button>
      )}
    </section>
  );
}
