import { useEffect, useMemo, useRef, useState } from 'react';
import { exportWorkoutSession } from '../../packages/fit-export/src/index';
import { UploadQueue } from '../strava/client';
import { WorkoutSession } from '../utils/workoutSession';
import { fmt, defaultActivityTitle, defaultActivityDescription, estimateRampFtp } from '../utils/utils';

/** Shared actions keep history and the completion summary on the same upload ledger. */
export function WorkoutActivityActions({ session, queue, title, description }: { session: WorkoutSession; queue: UploadQueue; title?: string; description?: string }) {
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
  async function upload() {
    try {
      setError('');
      await queue.uploadSession(session, { name: title, description });
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed. Your workout is still saved.'); }
  }
  const message = busy ? 'Uploading to Strava…' : status === 'complete' ? 'Uploaded to Strava'
    : status === 'processing' ? 'Strava is processing your workout…'
    : status === 'uncertain' ? 'Upload outcome unknown. Check Strava before taking further action.'
    : item?.message ? `Upload not completed: ${item.message}` : 'Not uploaded to Strava';
  return <div className="workout-actions">
    {!queue.auto && (!status || status === 'pending' || status === 'retryable' || status === 'failed') ? (
      <p className="workout-ask-upload" role="status">Want this workout in Strava? Automatic upload is off.</p>
    ) : null}
    <p role="status" aria-live="polite">{message}</p>
    {queue.storageError && <p role="alert">{queue.storageError}</p>}
    {status !== 'complete' && status !== 'uncertain' && status !== 'deleted' && <button className="strava-upload" disabled={busy}
      onClick={() => void upload()}>
      {status === 'processing' ? 'Check upload status' : item?.message || status === 'failed' || status === 'retryable' ? 'Retry Strava upload' : 'Upload to Strava'}
    </button>}
    <button className="secondary" onClick={() => void download()}>Download FIT</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}

const FTP20_NAME = "FTP test (20min)";
const RAMP_NAME = "FTP test (ramp)";

export function WorkoutSummary({ session, queue, onDismiss, onFreeRide, onSaveFtpEstimate, onKeep, onDiscard }: { session: WorkoutSession; queue: UploadQueue; onDismiss(): void; onKeep?(): Promise<void>; onDiscard?(): Promise<void>; onFreeRide?(): void; onSaveFtpEstimate?(ftp: number): void }) {
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  async function decide(action: () => Promise<void>) {
    setDeciding(true);
    setDecisionError('');
    try { await action(); }
    catch { setDecisionError('Could not update this session. Please try again.'); }
    finally { setDeciding(false); }
  }
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => { summaryRef.current?.focus(); }, [session.id]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const initializedRef = useRef<string | null>(null);
  // Auto-generate once per session id from the workout plan, then keep user edits.
  useEffect(() => {
    if (initializedRef.current === session.id) return;
    initializedRef.current = session.id;
    setTitle(defaultActivityTitle(session));
    setDescription(defaultActivityDescription(session));
  }, [session.id, session]);
  const item = queue.items.find(i => i.id === session.id);
  const average = (field: 'powerW' | 'heartRateBpm') => {
    const values = session.samples.flatMap(sample => sample[field] === null ? [] : [sample[field]!]);
    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  };
  const power = average('powerW'), heartRate = average('heartRateBpm');
  const totalWork = useMemo(() => session.samples.reduce((sum, s) => s.powerW === null ? sum : sum + s.powerW, 0), [session]);
  return <section ref={summaryRef} tabIndex={-1} className="section workout-summary" aria-label="Workout summary">
    <h2>{session.awaitingReview ? session.name : 'Workout saved'}</h2>
    <p>{session.awaitingReview ? (session.status === 'interrupted' ? 'Interrupted ride · Save this partial recording?' : 'Save this ride to workout history?') : session.name}</p>
    {session.awaitingReview && <div className="session-review-actions">
      <button className="primary" disabled={deciding} onClick={() => onKeep && void decide(onKeep)}>Save workout</button>
      <button className="secondary" disabled={deciding} onClick={() => onDiscard && void decide(onDiscard)}>Discard session</button>
      {decisionError && <p role="alert">{decisionError}</p>}
    </div>}
    <dl className="workout-summary-metrics">
      <div><dt>Active duration</dt><dd>{fmt(Math.floor(session.activeMs / 1000))}</dd></div>
      <div><dt>Avg. power</dt><dd>{power === null ? '—' : `${power} W`}</dd></div>
      <div><dt>Avg. HR</dt><dd>{heartRate === null ? '—' : `${heartRate} bpm`}</dd></div>
      <div><dt>Total work</dt><dd>{totalWork ? `${Math.round(totalWork / 1000)} kJ` : '—'}</dd></div>
    </dl>
    <p className="muted">Averages use available sensor samples.</p>
    {(() => {
      let estimate: number | null = null; let basis = '';
      if (session.name === FTP20_NAME && power !== null) {
        estimate = Math.round(power * 0.95);
        basis = `Based on ${power} W average &times; 0.95 (20-minute test protocol).`;
      } else if (session.name === RAMP_NAME) {
        const ramp = estimateRampFtp(session);
        if (ramp !== null) { estimate = ramp; basis = `Based on the highest completed ramp minute &times; 0.75 (ramp test protocol).`; }
      }
      if (estimate === null) return null;
      return <div className="ftp-estimate-panel" role="status">
        <div className="eyebrow">FTP ESTIMATE</div>
        <strong>{estimate} W</strong>
        <span dangerouslySetInnerHTML={{ __html: basis }} />
        <div className="ftp-estimate-actions">
          <button className="primary" onClick={() => onSaveFtpEstimate?.(estimate)}>Save as my FTP</button>
        </div>
      </div>;
    })()}
    {!session.awaitingReview && <>
    <details><summary>Strava details</summary>
    <fieldset className="strava-meta-editor">
      <legend>Strava details <span>(auto-filled — edit freely)</span></legend>
      <label className="strava-meta-field">Title<input value={title} maxLength={255} onChange={e => setTitle(e.target.value)} placeholder="Workout title" /></label>
      <label className="strava-meta-field">Description<textarea value={description} maxLength={3000} rows={2} onChange={e => setDescription(e.target.value)} placeholder="How did it feel? Weather, notes…" /></label>
      {item?.description !== undefined && item.description !== defaultActivityDescription(session) ? <p className="muted strava-meta-saved">Your edits are saved with the pending upload.</p> : null}
    </fieldset></details>
    <WorkoutActivityActions session={session} queue={queue} title={title} description={description} />
    <div className="workout-summary-links">
      {onFreeRide ? <button className="primary" onClick={onFreeRide}>Start free ride ↦</button> : null}
      <button className="secondary" onClick={onDismiss}>Done</button>
    </div></>}
  </section>;
}
