import { useEffect, useState } from 'react';

export function useScreenWakeLock(active: boolean) {
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState<'off' | 'pending' | 'on' | 'unavailable' | 'released'>('off');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active || !enabled) { setStatus('off'); return; }
    if (typeof navigator === 'undefined' || !navigator.wakeLock) { setStatus('unavailable'); return; }
    let disposed = false;
    let pending = false;
    let lock: WakeLockSentinel | undefined;
    const release = () => {
      const previous = lock;
      lock = undefined;
      if (previous) void previous.release().catch(() => {});
    };
    const acquire = async () => {
      if (disposed || pending || lock || document.visibilityState !== 'visible') return;
      pending = true;
      setStatus('pending');
      try {
        const acquired = await navigator.wakeLock.request('screen');
        if (disposed || document.visibilityState !== 'visible') {
          await acquired.release();
          return;
        }
        lock = acquired;
        setStatus('on');
        acquired.addEventListener('release', () => {
          if (lock !== acquired) return;
          lock = undefined;
          if (!disposed) setStatus('released');
        });
      } catch {
        if (!disposed) setStatus('unavailable');
      } finally { pending = false; }
    };
    const changed = () => {
      if (document.visibilityState === 'visible') void acquire();
      else { release(); setStatus('released'); }
    };
    document.addEventListener('visibilitychange', changed);
    changed();
    return () => { disposed = true; document.removeEventListener('visibilitychange', changed); release(); };
  }, [active, enabled, attempt]);
  return { enabled, setEnabled, status, retry: () => setAttempt(value => value + 1) };
}
