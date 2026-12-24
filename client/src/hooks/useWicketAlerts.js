import { useCallback, useEffect, useRef, useState } from 'react';

const PREF_KEY = 'krikbuzz_wicket_alerts';

function isSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

function readPref() {
  if (!isSupported()) return false;
  try {
    return Notification.permission === 'granted' && localStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

async function showBrowserNotification(title, body, tag) {
  if (!isSupported() || Notification.permission !== 'granted') return;
  const options = {
    body,
    tag,
    icon: '/icon.svg',
    badge: '/icon.svg',
    renotify: false,
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg?.showNotification) {
        await reg.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to direct Notification API below.
  }
  try {
    new Notification(title, options);
  } catch {
    // Ignore if blocked by browser policy.
  }
}

export function useWicketAlerts(latestBall, status) {
  const supported = isSupported();
  const [enabled, setEnabled] = useState(readPref);
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported');
  const [wicketToast, setWicketToast] = useState(null);
  const lastSeenSeqRef = useRef(0);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!latestBall) return;
    const isInitial = lastSeenSeqRef.current === 0;
    if (latestBall.seq <= lastSeenSeqRef.current) return;
    lastSeenSeqRef.current = latestBall.seq;
    if (isInitial || status !== 'live' || !latestBall.wicket) return;

    const summary = `${latestBall.batter} out off ${latestBall.bowler} — ${latestBall.score.battingTeam} ${latestBall.score.runs}/${latestBall.score.wickets} (${latestBall.score.overs} ov)`;
    setWicketToast({ seq: latestBall.seq, text: summary });
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setWicketToast(null), 6000);

    if (enabled) {
      showBrowserNotification(
        `WICKET! ${latestBall.batter} is out`,
        summary,
        `wicket-${latestBall.seq}`,
      );
    }
  }, [latestBall, status, enabled]);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (enabled) {
      setEnabled(false);
      try {
        localStorage.setItem(PREF_KEY, '0');
      } catch {
        // Ignore storage errors.
      }
      return;
    }

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    setPermission(perm);
    if (perm === 'granted') {
      setEnabled(true);
      try {
        localStorage.setItem(PREF_KEY, '1');
      } catch {
        // Ignore storage errors.
      }
      showBrowserNotification(
        'Krikbuzz Live',
        'Wicket alerts are on! You will be notified when a wicket falls.',
        'wicket-alerts-enabled',
      );
    }
  }, [supported, enabled]);

  const dismissToast = useCallback(() => {
    setWicketToast(null);
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  return { supported, enabled, permission, toggle, wicketToast, dismissToast };
}
