import { useCallback, useEffect, useRef, useState } from 'react';

const INITIAL_HISTORY_COUNT = 30;
const MAX_BALLS = 200;
const BACKOFF_STEPS_MS = [500, 1000, 2000, 4000, 8000, 10000];
const SNAPSHOT_KEY = 'krikbuzz_offline_snapshot';

function saveSnapshot(snapshot) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function loadSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.match?.id !== matchId || !parsed.score) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function useMatchFeed(matchId = 'demo') {
  const [match, setMatch] = useState(null);
  const [score, setScore] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [liveSummary, setLiveSummary] = useState(null);
  const [offlineSavedAt, setOfflineSavedAt] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | live | reconnecting | error
  const [error, setError] = useState('');
  const [lastSeq, setLastSeq] = useState(0);

  const seenSeqRef = useRef(new Set());
  const seenChatIdsRef = useRef(new Set());
  const pendingCommentaryRef = useRef(new Map());
  const lastSeqRef = useRef(0);
  const scoreSeqRef = useRef(0);
  const hasLoadedRef = useRef(false);
  const wsRef = useRef(null);
  const retryTimerRef = useRef(null);
  const stableTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const disposedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (stableTimerRef.current !== null) {
      clearTimeout(stableTimerRef.current);
      stableTimerRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
    }
  }, []);

  const applyBalls = useCallback((incoming) => {
    const fresh = [];
    let latestScoreBall = null;

    for (const msg of incoming) {
      if (!msg || msg.type !== 'ball' || !Number.isInteger(msg.seq)) continue;
      if (seenSeqRef.current.has(msg.seq)) continue;

      seenSeqRef.current.add(msg.seq);
      if (msg.seq > lastSeqRef.current) lastSeqRef.current = msg.seq;
      if (msg.score && msg.seq >= scoreSeqRef.current) {
        scoreSeqRef.current = msg.seq;
        latestScoreBall = msg;
      }
      const pending = pendingCommentaryRef.current.get(msg.seq);
      if (pending && !msg.commentary) {
        fresh.push({ ...msg, commentary: pending.text, commentarySource: pending.source });
        pendingCommentaryRef.current.delete(msg.seq);
      } else {
        fresh.push(msg);
      }
    }

    if (fresh.length === 0) return;

    setLastSeq(lastSeqRef.current);
    if (latestScoreBall) setScore(latestScoreBall.score);
    setBalls((prev) => {
      const merged = [...prev, ...fresh];
      merged.sort((a, b) => b.seq - a.seq);
      return merged.slice(0, MAX_BALLS);
    });
  }, []);

  const applyChatMessages = useCallback((incoming) => {
    const fresh = [];
    for (const msg of incoming) {
      if (!msg || msg.type !== 'chat' || !Number.isInteger(msg.id)) continue;
      if (seenChatIdsRef.current.has(msg.id)) continue;
      seenChatIdsRef.current.add(msg.id);
      fresh.push(msg);
    }
    if (fresh.length === 0) return;

    setChatMessages((prev) => {
      const merged = [...prev, ...fresh];
      merged.sort((a, b) => a.id - b.id);
      return merged.slice(-100);
    });
  }, []);

  const applyCommentary = useCallback((msg) => {
    if (!msg || msg.type !== 'commentary' || !Number.isInteger(msg.ballSeq) || typeof msg.text !== 'string') {
      return;
    }
    const source = msg.source === 'groq' ? 'groq' : 'template';
    setBalls((prev) => {
      let found = false;
      const next = prev.map((b) => {
        if (b.seq !== msg.ballSeq) return b;
        found = true;
        return { ...b, commentary: msg.text, commentarySource: source };
      });
      if (!found) {
        pendingCommentaryRef.current.set(msg.ballSeq, { text: msg.text, source });
        if (pendingCommentaryRef.current.size > 50) {
          const oldestKey = pendingCommentaryRef.current.keys().next().value;
          pendingCommentaryRef.current.delete(oldestKey);
        }
        return prev;
      }
      return next;
    });
  }, []);

  const connectWs = useCallback(() => {
    if (disposedRef.current) return;
    clearTimers();
    closeSocket();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const since = lastSeqRef.current;
    const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onopen = () => {
      if (disposedRef.current || wsRef.current !== ws) return;
      setStatus('live');
      setError('');
      setOfflineSavedAt(null);
      // Reset backoff only after the socket stays healthy briefly.
      stableTimerRef.current = setTimeout(() => {
        attemptRef.current = 0;
      }, 2000);
    };

    ws.onmessage = (event) => {
      if (disposedRef.current || wsRef.current !== ws) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg?.type === 'ball') applyBalls([msg]);
        else if (msg?.type === 'commentary') applyCommentary(msg);
        else if (msg?.type === 'chat') applyChatMessages([msg]);
        else if (msg?.type === 'summary') setLiveSummary(msg);
      } catch {
        // Ignore malformed messages without breaking the live stream.
      }
    };

    ws.onerror = () => {
      // onclose runs immediately after and schedules the reconnect.
    };

    ws.onclose = () => {
      if (disposedRef.current || wsRef.current !== ws) return;
      wsRef.current = null;
      if (stableTimerRef.current !== null) {
        clearTimeout(stableTimerRef.current);
        stableTimerRef.current = null;
      }
      setStatus('reconnecting');
      const delay = BACKOFF_STEPS_MS[Math.min(attemptRef.current, BACKOFF_STEPS_MS.length - 1)];
      attemptRef.current += 1;
      retryTimerRef.current = setTimeout(() => {
        connectWs();
      }, delay);
    };
  }, [applyBalls, applyChatMessages, applyCommentary, clearTimers, closeSocket, matchId]);

  const loadAndConnect = useCallback(async () => {
    if (disposedRef.current) return;
    clearTimers();
    closeSocket();
    setStatus('loading');
    setError('');

    try {
      const matchRes = await fetch('/api/matches');
      if (!matchRes.ok) {
        throw new Error(`Could not load matches (HTTP ${matchRes.status}).`);
      }
      const matchData = await matchRes.json();
      const target = matchData.matches?.find((m) => m.id === matchId);
      if (!target) {
        throw new Error(`Match "${matchId}" was not found.`);
      }

      if (disposedRef.current) return;

      setMatch(target);

      const currentSeq = Number.isInteger(target.lastSeq) ? target.lastSeq : 0;
      const initialSince = Math.max(0, currentSeq - INITIAL_HISTORY_COUNT);

      const ballsRes = await fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${initialSince}`);
      if (!ballsRes.ok) {
        throw new Error(`Could not load recent balls (HTTP ${ballsRes.status}).`);
      }
      const ballsData = await ballsRes.json();
      const initialBalls = Array.isArray(ballsData.balls) ? ballsData.balls : [];

      if (disposedRef.current) return;

      if (initialBalls.length > 0) {
        applyBalls(initialBalls);
      } else {
        setScore(target.score);
        if (currentSeq > lastSeqRef.current) {
          lastSeqRef.current = currentSeq;
          setLastSeq(currentSeq);
        }
      }

      hasLoadedRef.current = true;
      attemptRef.current = 0;
      setOfflineSavedAt(null);
      connectWs();

      // Load recent chat history in the background so it never blocks the scoreboard.
      fetch(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=50`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!disposedRef.current && Array.isArray(data?.messages)) {
            applyChatMessages(data.messages);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!disposedRef.current) setChatLoading(false);
        });
    } catch (err) {
      if (disposedRef.current) return;
      const snap = loadSnapshot(matchId);
      if (snap) {
        setMatch(snap.match);
        setScore(snap.score);
        if (Array.isArray(snap.balls) && snap.balls.length > 0) {
          applyBalls(snap.balls);
        } else if (Number.isInteger(snap.lastSeq)) {
          lastSeqRef.current = snap.lastSeq;
          setLastSeq(snap.lastSeq);
        }
        setOfflineSavedAt(snap.savedAt || null);
        setChatLoading(false);
        setStatus('reconnecting');
        setError('Offline mode — showing saved scorecard snapshot.');
        return;
      }
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Unable to reach the Krikbuzz server.');
    }
  }, [applyBalls, applyChatMessages, clearTimers, closeSocket, connectWs, matchId]);

  const refreshMatch = useCallback(async () => {
    try {
      const res = await fetch('/api/matches');
      if (!res.ok) return;
      const data = await res.json();
      const target = data.matches?.find((m) => m.id === matchId);
      if (target && !disposedRef.current) setMatch(target);
    } catch {
      // Keep the existing match metadata if a background refresh fails.
    }
  }, [matchId]);

  const setNextOver = useCallback((open) => {
    if (!open) return;
    setMatch((prev) => (prev ? { ...prev, nextOver: open } : prev));
  }, []);

  const reconnect = useCallback(() => {
    attemptRef.current = 0;
    if (!hasLoadedRef.current) {
      loadAndConnect();
    } else {
      setStatus('reconnecting');
      connectWs();
    }
  }, [connectWs, loadAndConnect]);

  useEffect(() => {
    if (!match || !score || offlineSavedAt) return;
    saveSnapshot({
      match,
      score,
      balls: balls.slice(0, INITIAL_HISTORY_COUNT),
      lastSeq,
      savedAt: new Date().toISOString(),
    });
  }, [match, score, balls, lastSeq, offlineSavedAt]);

  useEffect(() => {
    disposedRef.current = false;
    loadAndConnect();

    const handleOnline = () => {
      if (disposedRef.current) return;
      if (!hasLoadedRef.current) {
        loadAndConnect();
      } else if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        attemptRef.current = 0;
        connectWs();
      }
    };

    const handleOffline = () => {
      if (disposedRef.current) return;
      if (hasLoadedRef.current) setStatus('reconnecting');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      disposedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimers();
      closeSocket();
    };
  }, [clearTimers, closeSocket, connectWs, loadAndConnect]);

  const addChatMessage = useCallback(
    (msg) => {
      if (msg) applyChatMessages([msg]);
    },
    [applyChatMessages],
  );

  return {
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
  };
}
