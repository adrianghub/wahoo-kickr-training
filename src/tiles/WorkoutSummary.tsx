import { useEffect, useMemo, useRef, useState } from 'react';
import { exportWorkoutSession } from '../../packages/fit-export/src/index';
import type { WorkoutSession } from '../utils/workoutSession';
import { fmt, estimateRampFtp } from '../utils/utils';

const uploadUrl = 'https://www.strava.com/upload/select';

export function rideDetails(session: WorkoutSession) {
  const date = new Date(session.startedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  const name = session.name.trim() || 'Ride';
  const slug = name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'Ride';
  function average(field: 'powerW' | 'cadenceRpm' | 'heartRateBpm') {
    const values = session.samples.flatMap(s => s[field] == null ? [] : [s[field]]);
    return values.length ? Math.round(values.reduce((sum, n) => sum + n, 0) / values.length) : null;
  }
  const power = average('powerW'), cadence = average('cadenceRpm'), hr = average('heartRateBpm');
  const description = [name, fmt(Math.floor(session.activeMs / 1000)) + ' active',
    power !== null && power + ' W avg', cadence !== null && cadence + ' rpm avg',
    hr !== null && hr + ' bpm avg', session.ftpW && 'FTP ' + session.ftpW + ' W'
  ].filter(Boolean).join(' · ');
  const filename = [stamp, slug, session.activeMs < 60000 ? Math.floor(session.activeMs / 1000) + 's' : Math.round(session.activeMs / 60000) + 'min',
    power !== null && power + 'W'].filter(Boolean).join('_') + '.fit';
  return { filename, description, power, hr };
}

async function download(session: WorkoutSession) {
  const bytes = await exportWorkoutSession(session);
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = rideDetails(session).filename;
    link.click();
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 30000); }
}

export function WorkoutActivityActions({ session, onKeep, onDiscard }: {
  session: WorkoutSession; onKeep?(): Promise<void>; onDiscard?(): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [showDescription, setShowDescription] = useState(false);
  const [fallback, setFallback] = useState(false);
  async function run(action: 'share' | 'save' | 'discard' | 'download') {
    setBusy(true);
    setFallback(false);
    setShowDescription(false);
    setMessage('');
    let tab: Window | null = null;
    let saved = !session.awaitingReview;
    try {
      if (action === 'discard') { await onDiscard?.(); return; }
      // Clipboard access needs focus. Start before opening another tab.
      const copy = async () => {
        try { await navigator.clipboard.writeText(rideDetails(session).description); return true; }
        catch { return false; }
      };
      const copying = action === 'share' && copy();
      if (action === 'share') {
        // Reserve the tab during the click, before IndexedDB and FIT encoding.
        tab = window.open('about:blank', '_blank');
        if (tab) tab.opener = null;
      }
      if (!saved) {
        if (!onKeep) throw new Error('Missing save handler');
        await onKeep();
        saved = true;
      }
      if (action === 'save') return;
      await download(session);
      if (action === 'share') {
        const copied = await copying;
        setShowDescription(!copied);
        if (tab && !tab.closed) tab.location.replace(uploadUrl);
        else setFallback(true);
        setMessage(copied ? 'Select the downloaded FIT on Strava. Description copied for pasting.'
          : 'Select the downloaded FIT on Strava. Copy this description if you like.');
      }
    } catch {
      tab?.close();
      setMessage(saved ? 'Workout saved. Try Download FIT again.' : 'Could not update this ride. Please try again.');
    } finally { setBusy(false); }
  }
  return <div className="session-review-actions">
    <button className="primary" disabled={busy} onClick={() => run('share')}>{session.awaitingReview ? 'Save & share to Strava' : 'Share to Strava'}</button>
    {session.awaitingReview ? <>
      <button className="secondary" disabled={busy} onClick={() => run('save')}>Save only</button>
      <button className="secondary" disabled={busy} onClick={() => run('discard')}>Discard session</button>
    </> : <button className="secondary" disabled={busy} onClick={() => run('download')}>Download FIT</button>}
    {message && <div role="status" className="share-result">{message}
      {fallback && <> <a href={uploadUrl} target="_blank" rel="noreferrer">Open Strava</a></>}
      {showDescription && <p>{rideDetails(session).description}</p>}
    </div>}
  </div>;
}

const FTP20_NAME = "FTP test (20min)";
const RAMP_NAME = "FTP test (ramp)";

export function WorkoutSummary({ session, onDismiss, onFreeRide, onSaveFtpEstimate, onKeep, onDiscard }: { session: WorkoutSession; onDismiss(): void; onKeep?(): Promise<void>; onDiscard?(): Promise<void>; onFreeRide?(): void; onSaveFtpEstimate?(ftp: number): void }) {
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => { summaryRef.current?.focus(); }, [session.id]);
  const { power, hr: heartRate } = rideDetails(session);
  const totalWork = useMemo(() => session.samples.reduce((sum, s) => s.powerW === null ? sum : sum + s.powerW, 0), [session]);
  return <section ref={summaryRef} tabIndex={-1} className="section workout-summary" aria-label="Workout summary">
    <h2>{session.awaitingReview ? session.name : 'Workout saved'}</h2>
    <p>{session.awaitingReview ? (session.status === 'interrupted' ? 'Interrupted ride · Save this partial recording?' : 'Save this ride to workout history?') : session.name}</p>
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
    <WorkoutActivityActions session={session} onKeep={onKeep} onDiscard={onDiscard} />
    {!session.awaitingReview && <>
    <div className="workout-summary-links">
      {onFreeRide ? <button className="primary" onClick={onFreeRide}>Start free ride ↦</button> : null}
      <button className="secondary" onClick={onDismiss}>Done</button>
    </div></>}
  </section>;
}
