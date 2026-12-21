import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { exportWorkoutSession } from '../../packages/fit-export/src/index';
import { rideDetails, WorkoutActivityActions } from './WorkoutSummary';
import type { WorkoutSession } from '../utils/workoutSession';
import { fmt, statusLabel, isCompleteSession } from '../utils/utils';

export async function archiveRides(sessions: WorkoutSession[]) {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const [i, ride] of sessions.entries()) {
    // Different rides can have the same title, date, duration and power.
    files[(i + 1) + '-' + rideDetails(ride).filename] = await exportWorkoutSession(ride);
    if (i % 5 === 4) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return zipSync(files, { level: 0 });
}

interface Props {
  sessions: WorkoutSession[];
  onDelete(ids: string[]): Promise<void>;
  onClose(): void;
  error: string | null;
  retry(): void;
}

export function WorkoutHistoryTile({ sessions, error, retry, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [expanded, setExpanded] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const rows = useMemo(() => sessions.map(ride => ({ ride, ...rideDetails(ride) })), [sessions]);
  const chosen = sessions.filter(ride => selected.has(ride.id));
  const all = chosen.length === sessions.length && !!sessions.length;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function run(action: 'export' | 'delete') {
    if (!chosen.length || busy) return;
    if (action === 'delete' && !window.confirm('Delete ' + chosen.length + ' selected workout(s) from this device? This cannot be undone. Shared copies stay on Strava.')) return;
    setMessage('');
    setBusy(action === 'delete' ? 'Deleting…' : 'Preparing ZIP…');
    try {
      if (action === 'delete') {
        await onDelete(chosen.map(ride => ride.id));
        setSelected(new Set());
      } else {
        const bytes = await archiveRides(chosen);
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
        try {
          const link = document.createElement('a');
          link.href = url;
          link.download = 'KICKR-workouts.zip';
          link.click();
        } finally { window.setTimeout(() => URL.revokeObjectURL(url), 30000); }
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not complete the action. Please retry.');
    } finally { setBusy(''); }
  }

  return <dialog ref={dialog} className="history-dialog" aria-labelledby="history-title"
    onKeyDown={event => event.stopPropagation()}
    onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="history-body">
      <div className="history-bar">
        <div><div className="eyebrow">ON THIS DEVICE · {sessions.length}</div><h2 id="history-title">Workout history</h2></div>
        <button className="secondary" disabled={!!busy} onClick={onClose}>Done</button>
      </div>
      {error && <div role="alert">{error} <button className="secondary" onClick={retry}>Retry storage</button></div>}
      {message && <p role="alert">{message}</p>}
      {!sessions.length ? <p>Your saved rides will appear here.</p> : <>
        <div className="history-bar history-tools">
          <span role="status">{busy || (chosen.length ? chosen.length + ' selected' : 'Select rides for bulk actions')}</span>
          <button className="secondary" disabled={!chosen.length || !!busy} onClick={() => run('export')}>Export ZIP</button>
          <button className="secondary delete-recording" disabled={!chosen.length || !!busy} onClick={() => run('delete')}>Delete selected</button>
        </div>
        <div className="history-scroll">
          <table aria-label="Saved workouts">
            <thead><tr>
              <th><input type="checkbox" aria-label="Select all workouts" disabled={!!busy} checked={all}
                ref={el => { if (el) el.indeterminate = !all && chosen.length > 0; }}
                onChange={() => setSelected(new Set(all ? [] : sessions.map(s => s.id)))} /></th>
              <th>Workout</th><th>Active time</th><th>Avg power</th><th>Avg HR</th><th>Status</th>
            </tr></thead>
            <tbody>{rows.map(({ride, power, hr}) => {
              const open = expanded === ride.id;
              const date = new Date(ride.startedAt).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'});
              return <Fragment key={ride.id}>
                <tr data-selected={selected.has(ride.id)}>
                  <td><input type="checkbox" checked={selected.has(ride.id)} disabled={!!busy} aria-label={'Select ' + ride.name + ' ' + date}
                    onChange={() => {
                      const next = new Set(selected);
                      if (next.has(ride.id)) next.delete(ride.id); else next.add(ride.id);
                      setSelected(next);
                    }} /></td>
                  <th scope="row"><button className="history-name" aria-expanded={open} onClick={() => setExpanded(open ? '' : ride.id)}>
                    {open ? '▾ ' : '▸ '}{ride.name}<small>{date}</small>
                  </button></th>
                  <td>{fmt(Math.floor(ride.activeMs / 1000))}</td>
                  <td>{power === null ? '—' : power + ' W'}</td>
                  <td>{hr === null ? '—' : hr + ' bpm'}</td>
                  <td><span className={'status-badge ' + (isCompleteSession(ride.status) ? 'status-complete' : 'status-partial')}>{statusLabel(ride.status)}</span></td>
                </tr>
                {open && <tr><td colSpan={6}>
                  Elapsed {fmt(Math.floor(ride.elapsedMs / 1000))} · {ride.samples.length} samples · {ride.intervals.length} planned intervals · {ride.events.filter(e => e.type === 'interval-change').length} entered
                  <WorkoutActivityActions session={ride} />
                </td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
      </>}
    </div>
  </dialog>;
}
