import { useEffect, useRef, useState } from 'react';
import { exportWorkoutSession } from '../../packages/fit-export/src/index';
import { UploadQueue } from '../strava/client';
import { WorkoutSession } from '../utils/workoutSession';
import { fmt } from '../utils/utils';

/** Shared actions keep history and the completion summary on the same upload ledger. */
export function WorkoutActivityActions({ session, queue }: { session: WorkoutSession; queue: UploadQueue }) {
  const [error, setError] = useState('');
  const item = queue.items.find(item => item.id === session.id);
  const busy = queue.isBusy(session.id);
  const status = item?.status;
  async function download() {
    try {
      setError('');
      const bytes = await exportWorkoutSession(session);
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url; link.download = `${session.id}.fit`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setError(e instanceof Error ? e.message : 'FIT export failed. Your workout is still saved.'); }
  }
  const message = busy ? 'Uploading to Strava…' : status === 'complete' ? 'Uploaded to Strava'
    : status === 'processing' ? 'Strava is processing your workout…'
    : status === 'uncertain' ? 'Upload outcome unknown. Check Strava before taking further action.'
    : item?.message ? `Upload not completed: ${item.message}` : 'Not uploaded to Strava';
  return <div className="workout-actions">
    <p role="status" aria-live="polite">{message}</p>
    {queue.storageError && <p role="alert">{queue.storageError}</p>}
    {status !== 'complete' && status !== 'uncertain' && status !== 'deleted' && <button className="strava-upload" disabled={busy}
      onClick={() => void queue.uploadSession(session).catch(e => setError(String(e)))}>
      {status === 'processing' ? 'Check upload status' : item?.message || status === 'failed' || status === 'retryable' ? 'Retry Strava upload' : 'Upload to Strava'}
    </button>}
    <button className="secondary" onClick={() => void download()}>Download FIT</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function WorkoutSummary({ session, queue, onDismiss }: { session: WorkoutSession; queue: UploadQueue; onDismiss(): void }) {
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => { summaryRef.current?.focus(); }, [session.id]);
  const average = (field: 'powerW' | 'heartRateBpm') => {
    const values = session.samples.flatMap(sample => sample[field] === null ? [] : [sample[field]!]);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  };
  const power = average('powerW'), heartRate = average('heartRateBpm');
  return <section ref={summaryRef} tabIndex={-1} className="section workout-summary" aria-label="Workout summary">
    <div className="eyebrow">SAVED ON THIS DEVICE</div>
    <h2>✓ Workout saved</h2>
    <p>{session.name}</p>
    <dl className="workout-summary-metrics">
      <div><dt>Active duration</dt><dd>{fmt(Math.floor(session.activeMs / 1000))}</dd></div>
      <div><dt>Avg. power</dt><dd>{power === null ? '—' : `${power} W`}</dd></div>
      <div><dt>Avg. HR</dt><dd>{heartRate === null ? '—' : `${heartRate} bpm`}</dd></div>
    </dl>
    <p className="muted">Averages use available sensor samples.</p>
    <WorkoutActivityActions session={session} queue={queue} />
    <button className="secondary" onClick={onDismiss}>Done</button>
  </section>;
}
