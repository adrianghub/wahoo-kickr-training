import { Mode, Workout } from '../utils/types';
import { fmt, buildSteps, setFtpTarget } from '../utils/utils';

export interface IntervalWorkoutTileData {
  workout: Workout;
  setWorkout: React.Dispatch<React.SetStateAction<Workout>>
  ftp: number;
  connected: boolean;
  mode: Mode;
  runWorkout: () => void;
}

const SEGMENTS = [
  { key: "warmup", title: "Warm-up", hint: "Start easy and build into the session.", pct: 60 },
  { key: "work", title: "Work interval", hint: "Your hard effort.", pct: 100 },
  { key: "recovery", title: "Recovery", hint: "Easy spinning between efforts.", pct: 55 },
  { key: "cooldown", title: "Cool-down", hint: "Bring the effort down gradually.", pct: 45 },
] as const;

export const IntervalWorkoutTile = ({ connected, ftp, mode, runWorkout, workout, setWorkout }: IntervalWorkoutTileData) => {

  const updateSegment = (
    key: "warmup" | "work" | "recovery" | "cooldown",
    field: "minutes" | "seconds" | "watts",
    value: number
  ) => {
    const max =
      field === "minutes" ? 240 :
        field === "seconds" ? 59 : 1800;

    const safeValue = Math.max(0, Math.min(max, Math.round(value)));

    setWorkout(w => ({
      ...w,
      [key]: {
        ...w[key],
        [field]: safeValue
      }
    }));
  };

  const applyFtpPct = (key: "warmup" | "work" | "recovery" | "cooldown", pct: number) =>
    updateSegment(key, "watts", setFtpTarget(ftp, pct));

  const restoreLast = () => {
    const stored = localStorage.getItem("workout");
    if (!stored) return;
    try { const parsed = JSON.parse(stored); if (parsed && parsed.name) { setWorkout(parsed); } } catch { /* ignore */ }
  };

  const steps = buildSteps(workout);
  const durationSec = steps.reduce((n, s) => n + s.minutes * 60 + (s.seconds ?? 0), 0);
  const workSeconds = (workout.reps * (workout.work.minutes * 60 + (workout.work.seconds ?? 0)));
  const totalWattSeconds = steps.reduce((n, s) => n + s.watts * (s.minutes * 60 + (s.seconds ?? 0)), 0);
  const avgTarget = durationSec ? Math.round(totalWattSeconds / durationSec) : 0;

  return (
    <section id="builder" className="section">
      <div className="section-title"><div><div className="eyebrow">DESIGN YOUR SESSION</div><h2>Workout builder</h2></div><div className="pill">AUTO-SAVED LOCALLY</div></div>
      <div className="panel builder">
        <label className="field wide">Workout name<input value={workout.name} onChange={e => setWorkout(w => ({ ...w, name: e.target.value }))} /></label>
        <div className="segment-grid">
          {SEGMENTS.map(({ key, title, hint, pct }) => <div className="segment" key={key}>
            <div className="segment-title"><span>{title}</span><small>{hint}</small></div>
            <div className="inputs">
              <label>
                Minutes
                <input
                  type="number"
                  min="0"
                  max="240"
                  step="1"
                  value={workout[key].minutes}
                  onChange={e =>
                    updateSegment(key, "minutes", Number(e.target.value))
                  }
                />
              </label>

              <label>
                Seconds
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="1"
                  value={workout[key].seconds ?? 0}
                  onChange={e =>
                    updateSegment(key, "seconds", Number(e.target.value))
                  }
                />
              </label>

              <label>
                Power · W
                <input
                  type="number"
                  min="0"
                  max="1800"
                  step="1"
                  value={workout[key].watts}
                  onChange={e =>
                    updateSegment(key, "watts", Number(e.target.value))
                  }
                />
              </label>
            </div>
            <button className="text-button" onClick={() => applyFtpPct(key, pct)}>Set {pct}% FTP ({setFtpTarget(ftp, pct)} W)</button>
          </div>)}
        </div>
        <div className="reps-row"><div><b>Repeat work + recovery</b><small>Number of hard efforts in this workout</small></div><div className="stepper"><button onClick={() => setWorkout(w => ({ ...w, reps: Math.max(1, w.reps - 1) }))}>−</button><strong>{workout.reps}</strong><button onClick={() => setWorkout(w => ({ ...w, reps: Math.min(30, w.reps + 1) }))}>+</button></div></div>
        <div className="builder-footer">
          <div className="builder-footer-stats">
            <div><small>ESTIMATED DURATION</small><strong>{fmt(durationSec)}</strong></div>
            <div><small>AVG TARGET</small><strong>{avgTarget} W</strong></div>
            <div><small>HARD EFFORTS</small><strong>{workout.reps}</strong></div>
            <div><small>WORK TOTAL</small><strong>{fmt(workSeconds)}</strong></div>
          </div>
          <button className="primary" disabled={!connected || mode === "running"} onClick={runWorkout}>Start workout <span>↗</span></button>
        </div>
        <button className="text-button builder-restore" onClick={restoreLast}>Restore last saved workout</button>
      </div>
    </section>
  );
}