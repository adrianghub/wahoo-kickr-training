import { useState } from 'react';
import { UploadQueue } from '../strava/client';
import { WorkoutActivityActions } from './WorkoutSummary';
import { WorkoutSession } from '../utils/workoutSession';
import { fmt, statusLabel, isCompleteSession } from '../utils/utils';

export function WorkoutHistoryTile({ sessions, error, retry, queue, onDelete }: { onDelete?: (id: string) => Promise<void>; queue: UploadQueue; sessions: WorkoutSession[]; error: string | null; retry(): void }) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');
  async function remove(session: WorkoutSession) {
    if (!window.confirm(`Delete “${session.name}” from this device? This removes its local recording and pending upload. Activities already sent to Strava are not deleted or cancelled.`)) return;
    setDeleting(session.id); setDeleteError('');
    try { await onDelete?.(session.id); }
    catch (error) { setDeleteError(error instanceof Error ? error.message : 'Could not delete recording. Please retry.'); }
    finally { setDeleting(null); }
  }
  return <section className="section" aria-label="Workout history">
    <div className="eyebrow">SAVED ON THIS DEVICE</div><h2>Workout history</h2>
    {deleteError && <p role="alert" className="connection-error">{deleteError}</p>}
    {error ? <div role="alert" className="connection-error"><p>{error}</p><button className="secondary" onClick={retry}>Retry storage</button></div> : null}
    {!sessions.length ? <p>Finished and interrupted workouts are saved on this device.</p> : sessions.map(session => {
      const measured = session.samples.filter(sample => sample.powerW !== null);
      const average = measured.length ? Math.round(measured.reduce((sum, sample) => sum + sample.powerW!, 0) / measured.length) : null;
      return <article className="panel workout-history-item" key={session.id}>
        <details>
        <summary><span className={`status-badge ${isCompleteSession(session.status) ? 'status-complete' : 'status-partial'}`}>{statusLabel(session.status)}</span> {session.name} · {new Date(session.startedAt).toLocaleString()}</summary>
        <p>Elapsed {fmt(Math.floor(session.elapsedMs / 1000))} · Active {fmt(Math.floor(session.activeMs / 1000))}</p>
        <p>Average measured power (available samples): {average === null ? '—' : `${average} W`} · {session.samples.length} samples</p>
        <p>{session.intervals.length} planned intervals · {session.events.filter(event => event.type === 'interval-change').length} entered</p>
        <WorkoutActivityActions session={session} queue={queue} />
        </details>
        {onDelete && <button className="secondary delete-recording" disabled={deleting !== null || queue.isBusy(session.id)} onClick={() => void remove(session)}>{deleting === session.id ? "Deleting…" : "Delete recording"}</button>}
      </article>;
    })}
  </section>;
}
