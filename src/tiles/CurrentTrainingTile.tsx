import { SetStateAction, useEffect, useRef, useState } from 'react';
import { Mode, Step } from '../utils/types';
import { fmt, segmentDurationSeconds } from '../utils/utils';
import { Trainer } from '../connections/ftms/shared';
import { RecordingActions } from '../recording/useWorkoutRecording';
import { useScreenWakeLock } from '../utils/useScreenWakeLock';
import { ShortcutsTile } from './ShortcutsTile';

export interface CurrentTrainingTileData {
  trainer: Trainer;
  recording?: RecordingActions;
  mode: Mode;
  power: number | null;
  cadence: number | null;
  heartRate: number | null;
  heartRateConnected: boolean;
  setMode: React.Dispatch<SetStateAction<Mode>>;
  steps: Step[] | undefined;
}

export const CurrentTrainingTile = ({ recording, trainer, mode, setMode, power, cadence, heartRate, heartRateConnected, steps }: CurrentTrainingTileData) => {
  const screenWake = useScreenWakeLock(mode === "running" || mode === "paused");
  const [zen, setZen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const sessionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (typeof document === "undefined") return;
    setFullscreenAvailable(!!document.fullscreenEnabled && !!sessionRef.current?.requestFullscreen);
    const changed = () => setFullscreen(document.fullscreenElement === sessionRef.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  async function toggleFullscreen() {
    try {
      setViewError(null);
      if (document.fullscreenElement === sessionRef.current) await document.exitFullscreen();
      else await sessionRef.current?.requestFullscreen();
    } catch {
      setViewError("Fullscreen unavailable. You can continue in this view.");
    }
  }
  useEffect(() => {
    // Let the existing completion summary outside this section remain visible.
    if (mode !== "finished") return;
    setZen(false);
    if (typeof document !== "undefined" && document.fullscreenElement === sessionRef.current) {
      void document.exitFullscreen().catch(() => setViewError("Exit fullscreen to view your workout summary."));
    }
  }, [mode]);
  const [remaining, setRemaining] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [operation, setOperation] = useState<string | null>(null);
  const operationRef = useRef<string | null>(null);
  const commandVersion = useRef(0);
  const [, refreshTarget] = useState(0);
  const timerRef = useRef<number | undefined>(undefined);
  const stepsRef = useRef<Step[]>([]);
  const stepIndexRef = useRef(0);
  const remainingRef = useRef(0);
  const startedRef = useRef(false);
  const stepListRef = useRef<HTMLOListElement>(null);

  const current = mode === "finished" ? undefined : stepsRef.current[stepIndex] ?? steps?.[stepIndex];
  const totalSeconds = steps?.reduce((sum, s) => sum + segmentDurationSeconds(s), 0) ?? 0;
  const workoutRemaining = Math.max(0, totalSeconds - elapsed);

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  useEffect(() => {
    const list = stepListRef.current;
    const activeStep = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !activeStep) return;

    const targetScrollTop = activeStep.offsetTop - list.offsetTop - (list.clientHeight - activeStep.offsetHeight) / 2;
    list.scrollTo({ top: Math.max(0, Math.min(targetScrollTop, list.scrollHeight - list.clientHeight)), behavior: "smooth" });
  }, [stepIndex, mode, remaining]);

  function clearTimer() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = undefined;
  }
  function startOperation(name: string) {
    operationRef.current = name;
    setOperation(name);
    return ++commandVersion.current;
  }
  function endOperation(version: number) {
    if (version !== commandVersion.current) return;
    operationRef.current = null;
    setOperation(null);
  }
  function controlFailed(error: unknown, version: number) {
    if (version !== commandVersion.current) return;
    clearTimer();
    recording?.interrupt("control-error");
    setMode("unknown");
    setCommandError(`${error instanceof Error ? error.message : "Trainer command failed."} Trainer state is not confirmed. Stop the trainer before continuing.`);
  }
  async function sendTarget(watts: number) {
    await trainer.setTargetPower(watts);
  }
  async function beginSteps(nextSteps: Step[]) {
    if (!nextSteps.length) return;

    stepsRef.current = nextSteps;
    stepIndexRef.current = 0;
    remainingRef.current = segmentDurationSeconds(nextSteps[0]);
    setStepIndex(0);
    setElapsed(0);
    setRemaining(remainingRef.current);
    const version = startOperation("Starting");
    try {
      await trainer.startOrResume();
      if (version !== commandVersion.current) return;
      await sendTarget(nextSteps[0].watts);
      if (version !== commandVersion.current) return;
      recording?.start(nextSteps);
      setMode("running");
      startWorkoutTimer();
    } catch (error) {
      controlFailed(error, version);
    } finally { endOperation(version); }
  }

  useEffect(() => {
    if (
      mode === "running" &&
      steps?.length &&
      !startedRef.current
    ) {
      startedRef.current = true;
      void beginSteps(steps);
    }
  }, [mode, steps]);

  // Zwift Click V2 keyboard controls
  function adjustCurrentTarget(delta: number) {
    if (operationRef.current || !current || (mode !== "running" && mode !== "paused")) return;

    const nextWatts = Math.max(
      0,
      Math.min(1800, stepsRef.current[stepIndexRef.current].watts + delta)
    );

    const nextSteps = stepsRef.current.map((step, index) =>
      index === stepIndexRef.current
        ? { ...step, watts: nextWatts }
        : step
    );

    stepsRef.current = nextSteps;
    recording?.target(nextWatts);
    refreshTarget(value => value + 1);

    // If paused, the new target will be sent when resuming.
    if (mode === "running") {
      const version = commandVersion.current;
      void trainer.setTargetPower(nextWatts).catch(error => controlFailed(error, version));
    }
  }

  function skipCurrentStep() {
    if (operationRef.current || mode !== "running") return;

    const nextIndex = stepIndexRef.current + 1;

    if (nextIndex >= stepsRef.current.length) return;

    const next = stepsRef.current[nextIndex];

    // Skipping ends the current step immediately. Account for its unused
    // time as elapsed so workout remaining reflects the time actually left.
    const skippedSeconds = remainingRef.current;
    setElapsed(value => value + skippedSeconds);
    stepIndexRef.current = nextIndex;
    remainingRef.current = segmentDurationSeconds(next);
    setStepIndex(nextIndex);
    setRemaining(remainingRef.current);

    recording?.interval(nextIndex, next.watts, "skip");
    const version = commandVersion.current;
    void sendTarget(next.watts).catch(error => controlFailed(error, version));
  }

  function startWorkoutTimer() {
    if (timerRef.current) window.clearInterval(timerRef.current);

    timerRef.current = window.setInterval(() => {
      setElapsed(value => value + 1);

      if (remainingRef.current > 1) {
        remainingRef.current -= 1;
        setRemaining(remainingRef.current);
        return;
      }

      const nextIndex = stepIndexRef.current + 1;
      if (nextIndex >= stepsRef.current.length) {
        if (timerRef.current) window.clearInterval(timerRef.current);
        timerRef.current = undefined;
        remainingRef.current = 0;
        setRemaining(0);
        void stop(true);
        return;
      }

      // Advance exactly once per timer tick. Do not put side effects inside
      // a React state updater: Strict Mode may invoke updater functions twice.
      stepIndexRef.current = nextIndex;
      const next = stepsRef.current[nextIndex];
      remainingRef.current = segmentDurationSeconds(next);
      setStepIndex(nextIndex);
      setRemaining(remainingRef.current);

      recording?.interval(nextIndex, next.watts, "advance");
      const version = commandVersion.current;
      void sendTarget(next.watts).catch(error => controlFailed(error, version));
    }, 1000);
  }

  async function pause() {
    if (operationRef.current || mode !== "running") return;
    recording?.pause();
    const version = startOperation("Pausing");
    clearTimer();
    try {
      await trainer.pause();
      if (version !== commandVersion.current) return;
      setMode("paused");
      setCommandError(null);
    } catch (error) {
      controlFailed(error, version);
    } finally { endOperation(version); }
  }
  async function resume() {
    if (operationRef.current || !steps?.length || mode !== "paused") return;
    const version = startOperation("Resuming");
    try {
      await trainer.startOrResume();
      if (version !== commandVersion.current) return;
      await sendTarget(stepsRef.current[stepIndexRef.current].watts);
      if (version !== commandVersion.current) return;
      recording?.resume();
      setMode("running");
      setCommandError(null);
      startWorkoutTimer();
    } catch (error) {
      controlFailed(error, version);
    } finally { endOperation(version); }
  }
  async function stop(completed = false) {
    if (operationRef.current === "Stopping") return;
    recording?.stopping(completed);
    const version = startOperation("Stopping");
    clearTimer();
    try {
      await trainer.stop();
      if (version !== commandVersion.current) return;
      setCommandError(null);
      recording?.finish(completed ? "completed" : "manually-ended");
      if (completed) {
        setMode("finished");
        return;
      }
      remainingRef.current = 0;
      stepIndexRef.current = 0;
      stepsRef.current = [];
      setStepIndex(0);
      setElapsed(0);
      setRemaining(0);
      setMode("idle");
      startedRef.current = false;
    } catch (error) {
      controlFailed(error, version);
    } finally { endOperation(version); }
  }

  useEffect(() => {
    return trainer.onConnectionChange(connected => {
      if (!connected) {
        ++commandVersion.current;
        operationRef.current = null;
        setOperation(null);
        clearTimer();
        recording?.interrupt("disconnect");
        setMode("unknown");
        setCommandError("Trainer disconnected; resistance is unknown. Reconnect and Stop before continuing.");
      }
    });
  }, [trainer, setMode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement | null;
      const tag = element?.tagName?.toLowerCase();

      // Don't intercept keys while editing form fields.
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        element?.isContentEditable
      ) {
        return;
      }

      if (event.repeat) return;

      if (event.key === "ArrowUp") {
        event.preventDefault();
        adjustCurrentTarget(5);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        adjustCurrentTarget(-5);
      } else if (event.code === "Space") {
        event.preventDefault();

        if (mode === "running") {
          void pause();
        } else if (mode === "paused") {
          void resume();
        }
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        skipCurrentStep();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  return (
    <section id="session" ref={sessionRef} className={`section workout-view${zen ? " zen-view" : ""}${commandError || mode === "unknown" || (screenWake.enabled && (screenWake.status === "unavailable" || screenWake.status === "released")) ? " has-control-error" : ""}`} aria-label="Active workout">
      <div className="workout-view-toolbar">
        <div className="workout-view-toggle" role="group" aria-label="Workout view">
          <button type="button" aria-pressed={!zen} onClick={() => setZen(false)}>Standard</button>
          <button type="button" aria-pressed={zen} onClick={() => setZen(true)}>Zen</button>
        </div>
        {zen && <span className="zen-state">{mode === "running" ? "LIVE SESSION" : mode === "paused" ? "PAUSED" : mode === "finished" ? "COMPLETE" : "STATE UNCONFIRMED"}</span>}
        <label className="screen-wake-toggle"><input type="checkbox" checked={screenWake.enabled} onChange={event => screenWake.setEnabled(event.target.checked)} />Keep screen on{screenWake.status === "on" ? " · on" : ""}</label>
        {fullscreenAvailable && <button type="button" className="secondary" onClick={() => void toggleFullscreen()}>{fullscreen ? "Exit fullscreen" : "Fullscreen"}</button>}
      </div>
      {screenWake.enabled && (mode === "running" || mode === "paused") && (screenWake.status === "unavailable" || screenWake.status === "released") && <p className="screen-wake-notice" role="status">Screen may sleep — keep this app visible or adjust device settings. <button className="secondary" onClick={screenWake.retry}>Retry screen lock</button></p>}
      {viewError && <p role="alert" className="connection-error">{viewError}</p>}
      {operation ? <p role="status">{operation} · waiting for trainer confirmation</p> : null}
      {mode === "unknown" ? <p role="status">Trainer state unknown</p> : null}
      {commandError ? <p className="connection-error" role="alert">{commandError}</p> : null}
      {zen ? <>
        <div className="zen-intervals">
          <div><small>CURRENT · {current ? `${stepIndex + 1} / ${stepsRef.current.length}` : "—"}</small><strong>{current?.label ?? "Workout complete"}</strong></div>
          <div><small>UP NEXT</small><strong>{current && stepsRef.current[stepIndex + 1] ? `${stepsRef.current[stepIndex + 1].label} · ${stepsRef.current[stepIndex + 1].watts} W` : "No more intervals"}</strong></div>
        </div>
        <div className="zen-metrics">
          <div className="zen-power"><small>ACTUAL POWER</small><strong>{power ?? "—"}<i>W</i></strong></div>
          <div className="zen-countdown"><small>INTERVAL REMAINING</small><strong>{current ? fmt(remaining) : mode === "finished" ? "00:00" : "—:—"}</strong></div>
          <div className="zen-target"><small>TARGET POWER</small><strong>{current?.watts ?? "—"}<i>W</i></strong></div>
          <div><small>CADENCE</small><strong>{cadence ?? "—"}<i>RPM</i></strong></div>
          <div><small>HEART RATE</small><strong>{heartRateConnected ? heartRate ?? "—" : "—"}<i>BPM</i></strong></div>
        </div>
        <div className="zen-progress">
          <div><span>WORKOUT PROGRESS</span><span>{fmt(workoutRemaining)} remaining</span></div>
          <progress aria-label="Workout progress" max={Math.max(1, totalSeconds)} value={Math.min(elapsed, totalSeconds)} />
        </div>
        <div className="zen-actions">
          <div className="zen-adjust" role="group" aria-label="Adjust target power">
            <button className="secondary" aria-label="Decrease target by 5 watts" disabled={!!operation || !current || (mode !== "running" && mode !== "paused")} onClick={() => adjustCurrentTarget(-5)}>−5 W</button>
            <button className="secondary" aria-label="Increase target by 5 watts" disabled={!!operation || !current || (mode !== "running" && mode !== "paused")} onClick={() => adjustCurrentTarget(5)}>+5 W</button>
          </div>
          {mode === "running" ? <button className="secondary" disabled={!!operation} onClick={() => void pause()}>Pause</button> : mode === "paused" ? <button className="primary" disabled={!!operation} onClick={() => void resume()}>Resume</button> : null}
          <button className="stop" disabled={mode === "idle" || operation === "Stopping"} onClick={() => void stop()}>Stop session</button>
        </div>
      </> : <div className="live-session-layout">
        <aside className="workout-step-sidebar" aria-label="Workout steps">
          <div className="workout-step-sidebar-heading">
            <span className="eyebrow">WORKOUT PLAN</span>
            <strong>{stepsRef.current.length} STEPS</strong>
          </div>
          <ol className="workout-step-list" ref={stepListRef}>
            {stepsRef.current.map((step, index) => {
              const isPast = mode === "finished" || index < stepIndex;
              const isCurrent = mode !== "finished" && index === stepIndex;
              return (
                <li key={step.id + "-" + index} className={`workout-step-item ${isPast ? "is-past" : isCurrent ? "is-current" : "is-upcoming"}`} aria-current={isCurrent ? "step" : undefined}>
                  <span className="workout-step-number">{isPast ? "✓" : index + 1}</span>
                  <span className="workout-step-details">
                    <strong>{step.label}</strong>
                    <span>{fmt(segmentDurationSeconds(step))} <i>·</i> {step.watts} W</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </aside>
        <div className="live-session-main">
      <div className="panel current-step-card">
        <div className="current-step-heading">
          <span className="eyebrow">CURRENT STEP</span>
          <span className="current-step-number">{current ? `STEP ${current.index} OF ${current.total}` : "NO ACTIVE STEP"}</span>
        </div>
        <div className="current-step-details">
          <div className="current-step-name">{current?.label ?? (mode === "finished" ? "Workout complete" : "Ready when you are")}</div>
          <div className="current-step-metric">
            <small>TIME REMAINING</small>
            <strong>{mode === "finished" ? "00:00" : current ? fmt(remaining) : "—:—"}</strong>
          </div>
          <div className="current-step-metric">
            <small>TARGET POWER</small>
            <strong>{current?.watts ?? "—"}<i>{current ? " W" : ""}</i></strong>
          </div>
        </div>
      </div>
      <div className="panel session">
        <div className="session-main">
          <div className="workout-remaining">
            <span>WORKOUT REMAINING</span>
            <strong>{mode === "finished" ? "00:00" : current ? fmt(workoutRemaining) : "—:—"}</strong>
          </div>
        </div>

        <div className={`session-target${heartRateConnected ? " has-heart-rate" : ""}`}>
          <div className="metric">
            <small><span className="metric-icon">⚡</span> CURRENT POWER</small>
            <strong>
              {power ?? "—"}
              <i>W</i>
            </strong>
          </div>
          <div className="metric">
            <small><span className="metric-icon">🚴</span> CADENCE</small>
            <strong>
              {cadence ?? "—"}
              <i>RPM</i>
            </strong>
          </div>
          {heartRateConnected ? (
            <div className="metric">
              <small><span className="metric-icon heart-pulse">♥</span> HEART RATE</small>
              <strong>
                {heartRate ?? "—"}
                <i>BPM</i>
              </strong>
            </div>
          ) : null}
        </div>

        <div className="progress-track"><div style={{ width: `${totalSeconds ? Math.min(100, elapsed / totalSeconds * 100) : 0}%` }} /></div>
        <div className="session-actions">{mode === "running" ? <button className="secondary" disabled={!!operation} onClick={() => void pause()}>Pause</button> : mode === "paused" ? <button className="primary" disabled={!!operation} onClick={() => void resume()}>Resume</button> : <button className="primary" disabled>{mode === "finished" ? "Workout complete" : "Trainer state unknown"}</button>}<button className="stop" disabled={mode === "idle" || operation === "Stopping"} onClick={() => void stop()}>Stop session</button></div>
      </div>
      <ShortcutsTile />
        </div>
      </div>}
    </section>
  );
}
