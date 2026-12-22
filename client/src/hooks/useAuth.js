import { useCallback, useState } from 'react';
import { apiFetch } from '../lib/api.js';

const STORAGE_KEY = 'krikbuzz_auth';

function isTokenExpired(token) {
  try {
    const part = token.split('.')[1];
    if (!part) return true;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { token: '', user: null };
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.user || isTokenExpired(parsed.token)) {
      localStorage.removeItem(STORAGE_KEY);
      return { token: '', user: null };
    }
    return { token: parsed.token, user: parsed.user };
  } catch {
    return { token: '', user: null };
  }
}

export function useAuth() {
  const [session, setSession] = useState(loadSession);

  const saveSession = useCallback((next) => {
    setSession(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or privacy-mode errors; in-memory session still works.
    }
  }, []);

  const logout = useCallback(() => {
    setSession({ token: '', user: null });
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const login = useCallback(
    async (email, password) => {
      const { ok, data } = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      if (!ok || !data?.token || !data?.user) {
        return { ok: false, error: data?.error || 'Could not log in. Please try again.' };
      }
      saveSession({ token: data.token, user: data.user });
      return { ok: true, user: data.user };
    },
    [saveSession],
  );

  const signup = useCallback(
    async (name, email, password) => {
      const { ok, data } = await apiFetch('/api/auth/signup', {
        method: 'POST',
        body: { name, email, password },
      });
      if (!ok || !data?.token || !data?.user) {
        return { ok: false, error: data?.error || 'Could not create account. Please try again.' };
      }
      saveSession({ token: data.token, user: data.user });
      return { ok: true, user: data.user };
    },
    [saveSession],
  );

  return { token: session.token, user: session.user, login, signup, logout };
}
