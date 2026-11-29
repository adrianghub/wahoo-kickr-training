import { useEffect, useMemo, useState } from 'react';
import { HeartRateMonitor, Trainer } from '../connections/ftms/shared';
import { Step } from '../utils/types';
import { segmentDurationSeconds } from '../utils/utils';
import { WorkoutSession } from '../utils/workoutSession';
import { Recorder, recoverInterrupted, Telemetry } from './recorder';
import { IndexedSessionStore, SessionWriter } from './storage';

export interface RecordingActions {
  start(steps: Step[]): void;
  pause(): void;
  stopping(completed: boolean): void;
  resume(): void;
  interval(index: number, watts: number, reason: 'advance' | 'skip'): void;
  target(watts: number): void;
  finish(reason: 'completed' | 'manually-ended'): void;
  interrupt(reason: 'disconnect' | 'control-error' | 'interruption'): void;
}
export function useWorkoutRecording(trainer: Trainer, monitor: HeartRateMonitor, name: string, ftpW: number) {
  const [summary, setSummary] = useState<WorkoutSession | null>(null);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const state = useMemo(() => {
    const store = new IndexedSessionStore();
    const telemetry = new Telemetry();
    const notified = new Set<string>();
    const writer = new SessionWriter(store, session => {
      setError(null);
      if (session.endedAt === null) return;
      setSessions(previous => [session, ...previous.filter(item => item.id !== session.id)].sort((a, b) => b.startedAt - a.startedAt));
      if (!notified.has(session.id)) {
        notified.add(session.id);
        if (session.status !== 'interrupted') setSummary(session);
        window.dispatchEvent(new CustomEvent('workout-session-finalized', { detail: structuredClone(session) }));
      }
    }, () => setError('Workout storage failed. Unsaved recordings remain in this tab. Keep it open and retry saving.'));
    return { store, telemetry, writer, recorder: null as Recorder | null };
  }, []);
  const actions = useMemo<RecordingActions>(() => ({
    start(steps) {
      if (state.recorder) return;
      state.recorder = new Recorder({ id: crypto.randomUUID(), name, ftpW: Number.isFinite(ftpW) ? ftpW : null,
        intervals: steps.map(step => ({ label: step.label, plannedDurationMs: segmentDurationSeconds(step) * 1000, targetPowerW: step.watts })) }, state.telemetry);
      state.recorder.sample(); void state.writer.save(state.recorder.snapshot());
    },
    stopping(completed) {
      state.recorder?.hold(completed ? 'interruption' : 'user');
      if (state.recorder) void state.writer.save(state.recorder.snapshot());
    },
    pause() { state.recorder?.pause('user'); if (state.recorder) void state.writer.save(state.recorder.snapshot()); },
    resume() { state.recorder?.resume(); if (state.recorder) void state.writer.save(state.recorder.snapshot()); },
    interval(index, watts, reason) { state.recorder?.interval(index, watts, reason); if (state.recorder) void state.writer.save(state.recorder.snapshot()); },
    target(watts) { state.recorder?.targetPower(watts); },
    finish(reason) { if (state.recorder) { void state.writer.save(state.recorder.finish(reason)); state.recorder = null; } },
    interrupt(reason) {
      if (!state.recorder) return;
      state.recorder.pause(reason);
      void state.writer.save(state.recorder.finish('interrupted')); state.recorder = null;
    }
  }), [state, name, ftpW]);
  useEffect(() => {
    let cancelled = false;
    void state.store.list().then(async rows => {
      if (cancelled) return;
      setSessions(previous => [...new Map([...rows.filter(row => row.endedAt !== null), ...previous].map(row => [row.id, row])).values()].sort((a, b) => b.startedAt - a.startedAt));
      for (const row of rows) if (row.endedAt === null) await state.writer.save(recoverInterrupted(row));
    }).catch(() => { if (!cancelled) setError('Workout history could not be loaded. Existing data has not been removed. Retry storage.'); });
    return () => { cancelled = true; };
  }, [state]);
  useEffect(() => {
    const unsubscribes = [trainer.onData(data => state.telemetry.trainer(data)),
      trainer.onConnectionChange(connected => { if (!connected) { state.telemetry.disconnectTrainer(); actions.interrupt('disconnect'); } }),
      monitor.onData(data => state.telemetry.heartRate(data.heartRate)),
      monitor.onConnectionChange(connected => { if (!connected) state.telemetry.heartRate(); })];
    const timer = window.setInterval(() => {
      if (!state.recorder) return;
      state.recorder.sample(); void state.writer.save(state.recorder.snapshot());
    }, 1000);
    const pagehide = () => actions.interrupt('interruption');
    window.addEventListener('pagehide', pagehide);
    return () => { unsubscribes.forEach(unsubscribe => unsubscribe()); window.clearInterval(timer); window.removeEventListener('pagehide', pagehide); };
  }, [state, trainer, monitor, actions]);
  const retry = async () => {
    await state.writer.flush();
    try {
      const rows = await state.store.list();
      for (const row of rows) {
        if (row.endedAt === null && !state.writer.pending.has(row.id) && row.id !== state.recorder?.snapshot().id) await state.writer.save(recoverInterrupted(row));
      }
      setSessions(previous => [...new Map([...rows.filter(row => row.endedAt !== null), ...previous].map(row => [row.id, row])).values()].sort((a, b) => b.startedAt - a.startedAt));
      if (!state.writer.pending.size) setError(null);
    } catch { setError('Workout history could not be loaded. Keep this tab open and retry storage.'); }
  };
  const remove = async (id: string) => {
    if (state.recorder?.snapshot().id === id) throw new Error('Finish the active workout before deleting it.');
    await state.writer.flush();
    if (state.writer.pending.has(id)) throw new Error('Save the workout successfully before deleting it.');
    await state.store.delete(id);
    setSessions(previous => previous.filter(session => session.id !== id));
    setSummary(previous => previous?.id === id ? null : previous);
  };
  return { actions, sessions, summary, remove, dismissSummary: () => setSummary(null), error, retry };
}
