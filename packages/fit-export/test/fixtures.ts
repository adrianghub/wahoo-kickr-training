import type { WorkoutSession, WorkoutEvent, WorkoutSample } from '../../../src/utils/workoutSession.js';
export function fixture(status: 'completed' | 'manually-ended' | 'interrupted' = 'completed'): WorkoutSession {
  const startedAt = Date.UTC(2026, 10, 29, 12);
  const time = (elapsedMs: number, activeMs: number) => ({ timestamp: startedAt + elapsedMs, elapsedMs, activeMs });
  const events: WorkoutEvent[] = [
    { sequence: 0, ...time(0, 0), type: 'start' },
    { sequence: 1, ...time(0, 0), type: 'interval-change', intervalIndex: 0, reason: 'start' },
    { sequence: 2, ...time(2000, 2000), type: 'pause', reason: 'disconnect' },
    { sequence: 3, ...time(5000, 2000), type: 'resume' },
    { sequence: 4, ...time(6000, 3000), type: 'interval-change', intervalIndex: 2, reason: 'skip' },
    { sequence: 5, ...time(8000, 5000), type: 'end', reason: status },
  ];
  const samples: WorkoutSample[] = [0, 1000, 2000, 5000, 6000, 8000].map((ms, sequence) => ({
    sequence, ...time(ms, ms <= 2000 ? ms : ms - 3000),
    powerW: sequence === 1 ? null : sequence * 50,
    cadenceRpm: sequence === 1 ? null : 80,
    heartRateBpm: sequence === 1 ? null : 130,
    speedMps: sequence === 1 ? null : 8.125,
    distanceM: sequence === 1 ? null : sequence * 10,
    targetPowerW: 999, intervalIndex: ms < 6000 ? 0 : 2,
  }));
  return { schemaVersion: 1, id: 'synthetic-fit-test', name: 'Synthetic', startedAt, endedAt: startedAt + 8000,
    status, elapsedMs: 8000, activeMs: 5000, ftpW: 250,
    intervals: [0, 1, 2].map(i => ({ label: `Interval ${i}`, plannedDurationMs: 60000, targetPowerW: 999 })), samples, events };
}
