import { useEffect, useMemo, useState } from 'react';

/** The current time, updated every `ms` while active. */
export function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

/**
 * Turns a server "milliseconds left" value into whole seconds left on this device's clock.
 * The server sends a duration rather than a timestamp, so phone clocks that are off don't matter.
 */
export function useSecondsLeft(msLeft: number | null | undefined): number | null {
  const deadline = useMemo(() => (msLeft == null ? null : Date.now() + msLeft), [msLeft]);
  const now = useNow(deadline !== null);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Keeps the screen from dimming and locking while active. Needs HTTPS (or localhost) and a supporting browser. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (stopped) void lock.release();
      } catch { /* denied, e.g. battery saver */ }
    };
    // The browser drops the lock whenever the tab is hidden, so take it again on return.
    const onVisible = () => void request();
    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active]);
}
