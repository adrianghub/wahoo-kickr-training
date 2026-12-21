import { prepareAudio } from './utils/rideAudio';
import { ConfettiBurst } from './tiles/ConfettiBurst';
import { useCallback, useEffect, useMemo, useState } from "react";
import { IntervalWorkoutTile } from './tiles/IntervalWorkoutTile';
import { WorkoutTemplatesTile } from './tiles/WorkoutTemplatesTile';
import { getWorkoutTemplates, WorkoutTemplateId } from './utils/workoutTemplates';
import { Workout, Mode, WorkoutType, TestType } from './utils/types';
import { buildSteps, getTestSteps, getFreeRideStep } from './utils/utils';
import { FtpTestTile } from './tiles/FtpTestTile';
import { FreeRideTile } from './tiles/FreeRideTile';
import { ConnectTrainerPopUp } from './tiles/ConnectTrainerPopUp';
import { CLICK_ACTIONS, OBC_SELECT } from './connections/obc/obc';
import { CurrentTrainingTile } from './tiles/CurrentTrainingTile';
import { useHeartRateMonitor } from './connections/useHeartRateMonitor';
import { WorkoutHistoryTile } from './tiles/WorkoutHistoryTile';
import { useWorkoutRecording } from './recording/useWorkoutRecording';
import { useFtmsTrainer } from './connections/ftms/useFtmsTrainer';

import type { WorkoutSession } from './utils/workoutSession';
import { FreeRideKind } from './utils/types';
import { StravaPanel } from './strava/StravaPanel';
import { StravaClient, UploadQueue, indexedQueueStorage } from './strava/client';
import { exportWorkoutSession } from '../packages/fit-export/src/index';
import { WorkoutSummary } from './tiles/WorkoutSummary';

const initial: Workout = {
  name: "5 × 4 min intervals",
  warmup: { id: "warmup", label: "Warm-up", minutes: 10, watts: 120 },
  work: { id: "work", label: "Work", minutes: 4, watts: 250 },
  recovery: { id: "recovery", label: "Recovery", minutes: 3, watts: 120 },
  reps: 5,
  cooldown: { id: "cooldown", label: "Cool-down", minutes: 5, watts: 100 }
};

export default function App() {
  const [clickEnabled, setClickEnabled] = useState(() => {
    try { return (localStorage.getItem('kickr.swiftClick') ?? localStorage.getItem('kickr.bikeControl')) === 'true'; } catch { return false; }
  });
  const [clickStatus, setClickStatus] = useState('Looking for Swift Click…');
  const [clickEvents] = useState(() => new EventTarget());
  useEffect(() => {
    if (!clickEnabled) return;
    const source = new EventSource('/api/swift-click');
    let token = '';
    let pending = Promise.resolve();
    const updateFocus = () => {
      if (!token) return;
      const state = document.hasFocus() ? 'foreground' : 'background';
      const url = '/api/swift-click/focus/' + token + '/' + state;
      pending = pending.then(async () => { await fetch(url, { method: 'POST' }); }).catch(() => {});
    };
    source.addEventListener('focus-token', event => {
      token = event.data;
      updateFocus();
    });
    window.addEventListener('focus', updateFocus);
    window.addEventListener('blur', updateFocus);
    source.addEventListener('status', event => setClickStatus(event.data));
    const release = () => clickEvents.dispatchEvent(new Event('hold-cancel'));
    source.addEventListener('hold', event => {
      clickEvents.dispatchEvent(new CustomEvent('hold', { detail: JSON.parse(event.data) }));
    });
    source.onmessage = event => {
      const buttonId = Number(event.data);
      const action = buttonId === OBC_SELECT ? 'Pause / resume' : CLICK_ACTIONS[buttonId];
      if (!action) return;
      setClickStatus(`Received ${action}`);
      clickEvents.dispatchEvent(new CustomEvent('action', { detail: buttonId }));
    };
    source.onerror = () => {
      release();
      setClickStatus('Waiting for Swift Click…');
    };
    return () => {
      window.removeEventListener('focus', updateFocus);
      window.removeEventListener('blur', updateFocus);
      release();
      source.close();
    };
  }, [clickEnabled, clickEvents]);
  const [, redrawUploads] = useState(0);
  const [stravaClient] = useState(() => new StravaClient());
  const [uploads] = useState(() => {
    let preference: Storage | undefined;
    try { preference = window.localStorage; } catch { /* Disabled by default if unavailable. */ }
    return new UploadQueue(indexedQueueStorage(), stravaClient, exportWorkoutSession, () => redrawUploads(n => n + 1), preference);
  });
  // Recording notifications and upload polling must stay active when Connections is closed.
  useEffect(() => {
    const listener = (event: Event) => {
      void uploads.finalized((event as CustomEvent<WorkoutSession>).detail).catch(() => {
        uploads.storageError = 'Could not queue the saved workout. Retry from workout history.';
        redrawUploads(n => n + 1);
      });
    };
    window.addEventListener('workout-session-finalized', listener);
    const timer = window.setInterval(() => {
      for (const item of uploads.items) if (item.status === 'processing') void uploads.retry(item.id);
    }, 5000);
    return () => { window.removeEventListener('workout-session-finalized', listener); window.clearInterval(timer); };
  }, [uploads]);
  const { trainer } = useFtmsTrainer();
  const { heartRate, heartRateConnected, heartRateMonitor } = useHeartRateMonitor();
  const [showConnectionDialog, setShowConnectionDialog] = useState(true);
  const [trainerConnected, setTrainerConnected] = useState(trainer.connected);
  const [ftpHistory, setFtpHistory] = useState<number[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("ftpHistory") || "[]");
      return Array.isArray(stored) ? stored.filter((value): value is number => Number.isInteger(value) && value > 0 && value <= 2000) : [];
    } catch { return []; }
  });

  const [power, setPower] = useState<number | null>(null);
  const [cadence, setCadence] = useState<number | null>(null);
  const [ftp, setFtp] = useState(() => Number(localStorage.getItem("ftp") || 200));
  const [editingFtp, setEditingFtp] = useState(false);
  const [ftpDraft, setFtpDraft] = useState(String(ftp));
  const startEditingFtp = () => { setFtpDraft(String(ftp)); setEditingFtp(true); };
  const saveFtp = () => {
    const next = Number(ftpDraft);
    if (Number.isInteger(next) && next >= 1 && next <= 2000) { setFtp(next); setEditingFtp(false); }
  };
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutType>();
  const [workout, setWorkout] = useState<Workout>(() => JSON.parse(localStorage.getItem("workout") || "null") || initial);
  const [testKind, setTestKind] = useState<TestType>(TestType.MIN_20);
  const [celebration, setCelebration] = useState(0);
  const [mode, setMode] = useState<Mode>("idle");
  useEffect(() => {
    if (mode === "running") setCelebration(0);
  }, [mode]);
  const [freeRideKind, setFreeRideKind] = useState<FreeRideKind>(FreeRideKind.FREE);

  const [templateMinutes, setTemplateMinutes] = useState(() => Number(localStorage.getItem('templateMinutes') || 60));
  const templates = useMemo(() => getWorkoutTemplates(ftp, templateMinutes), [ftp, templateMinutes]);
  const [selectedTemplate, setSelectedTemplate] = useState<WorkoutTemplateId>('over-under');
  const templateSteps = templates.find(template => template.id === selectedTemplate)?.steps;

  const freeRide = selectedWorkout === WorkoutType.FREE_RIDE;
  const trainingSteps = useMemo(() => {
    if (selectedWorkout === WorkoutType.FREE_RIDE) return [getFreeRideStep()];
    if (selectedWorkout === WorkoutType.INTERVAL) return buildSteps(workout);
    if (selectedWorkout === WorkoutType.TEMPLATE) return templateSteps;
    return getTestSteps(testKind, ftp);
  }, [selectedWorkout, ftp, testKind, templateSteps, workout]);

  const recordingName = selectedWorkout === WorkoutType.FREE_RIDE && freeRideKind === FreeRideKind.FTP20 ? "FTP test (20min)"
    : selectedWorkout === WorkoutType.FREE_RIDE ? "Free ride"
    : selectedWorkout === WorkoutType.INTERVAL ? workout.name
    : selectedWorkout === WorkoutType.TEMPLATE ? templates.find(template => template.id === selectedTemplate)?.name ?? 'Workout'
    : `FTP test (${testKind})`;
  const recording = useWorkoutRecording(trainer, heartRateMonitor, recordingName, ftp);

  useEffect(() => {
    const unsubscribe = trainer.onConnectionChange(connected => {
      setTrainerConnected(connected);
      if (!connected) setShowConnectionDialog(true);
    });
    void trainer.restoreConnection?.().catch(() => { /* Manual connection remains available. */ });
    return unsubscribe;
  }, [trainer]);

  useEffect(() => {
    const unsubscribe = trainer.onData((data) => {
      if (data.power !== undefined) {
        setPower(data.power);
      }

      if (data.cadence !== undefined) {
        setCadence(data.cadence);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [trainer]);

  useEffect(() => {
    localStorage.setItem("workout", JSON.stringify(workout));
  }, [workout]);

  useEffect(() => { localStorage.setItem("ftp", String(ftp)); }, [ftp]);
  useEffect(() => { localStorage.setItem('templateMinutes', String(templateMinutes)); }, [templateMinutes]);
  useEffect(() => { localStorage.setItem("ftpHistory", JSON.stringify(ftpHistory)); }, [ftpHistory]);

  const startWorkout = useCallback((workout: WorkoutType) => {
    prepareAudio();
    setSelectedWorkout(workout);
    setMode("running");
  }, []);

  const startFreeRide = useCallback((kind: FreeRideKind = FreeRideKind.FREE) => {
    prepareAudio();
    setSelectedWorkout(WorkoutType.FREE_RIDE);
    setFreeRideKind(kind);
    setMode("running");
  }, []);

  const startFtp20Test = useCallback(() => {
    prepareAudio();
    setSelectedWorkout(WorkoutType.FREE_RIDE);
    setFreeRideKind(FreeRideKind.FTP20);
    setMode("running");
  }, []);

  return (
    <main className="shell">
      {showConnectionDialog ? (
        <ConnectTrainerPopUp
          trainer={trainer}
          heartRate={heartRate}
          heartRateConnected={heartRateConnected}
          heartRateMonitor={heartRateMonitor}
          onClose={() => setShowConnectionDialog(false)}
        >
          <section className="connection-section device-row">
            <div>
              <h2>Zwift Click</h2>
              <span role="status" className={`connection-status ${clickEnabled && (clickStatus.endsWith(' connected') || clickStatus.startsWith('Received')) ? 'is-connected' : ''}`}>
                <i />{clickEnabled ? clickStatus : 'Via Swift Click'}
              </span>
            </div>
            <button className="secondary" aria-label={clickEnabled ? 'Disconnect Zwift Click' : 'Connect Zwift Click'} onClick={() => {
              setClickStatus('Looking for Swift Click…');
              try { localStorage.setItem('kickr.swiftClick', String(!clickEnabled)); } catch { /* Storage is optional. */ }
              setClickEnabled(!clickEnabled);
            }}>{clickEnabled ? 'Disconnect' : 'Connect'}</button>
          </section>
          <StravaPanel queue={uploads} client={stravaClient} /></ConnectTrainerPopUp>
      ) : null}
      <header className="topbar">
        <div><div className="eyebrow">INDOOR CYCLING · ERG CONTROL</div><h1>KICKR <span>INTERVAL COACH</span></h1></div>
        {trainerConnected ? (
          <div className="header-controls">
            <div className="ftp-header-control">
              {editingFtp ? (
                <input aria-label="FTP in watts" className="ftp-header-input" type="number" min="1" max="2000"
                  value={ftpDraft} autoFocus onChange={event => setFtpDraft(event.target.value)} onBlur={saveFtp}
                  onKeyDown={event => {
                    if (event.key === "Enter") saveFtp();
                    if (event.key === "Escape") { setEditingFtp(false); setFtpDraft(String(ftp)); }
                  }} />
              ) : (
                <span className="ftp-header-value" title="Functional Threshold Power">{ftp} <small>FTP</small></span>
              )}
              {!editingFtp ? <button className="ftp-edit-button" aria-label="Edit FTP" title="Edit FTP" onClick={startEditingFtp}>✎</button> : null}
            </div>
            <button className="secondary" onClick={() => setShowConnectionDialog(true)}>Connections</button>
          </div>
        ) : <button className="secondary" onClick={() => setShowConnectionDialog(true)}>Connections</button>}
      </header>

      {celebration > 0 && (mode === 'idle' || mode === 'finished') && <ConfettiBurst key={celebration} />}
      {recording.summary && mode !== 'running' && mode !== 'paused' && <WorkoutSummary key={recording.summary.id} onKeep={() => recording.keep(recording.summary!)} onDiscard={async () => {
        await recording.remove(recording.summary!.id);
        if (mode === 'finished') setMode('idle');
      }} session={recording.summary} queue={uploads} onDismiss={() => { recording.dismissSummary(); if (mode === 'finished') setMode('idle'); }} onFreeRide={() => { recording.dismissSummary(); startFreeRide(); }} onSaveFtpEstimate={estimate => { setFtp(estimate); setFtpHistory(history => [estimate, ...history]); }} />}
      {mode === "idle" ? (
        <>
          <WorkoutTemplatesTile templates={templates} selected={selectedTemplate} onSelect={setSelectedTemplate} connected={trainer.connected} onStart={() => startWorkout(WorkoutType.TEMPLATE)} templateMinutes={templateMinutes} onTemplateMinutesChange={setTemplateMinutes} />
          <IntervalWorkoutTile workout={workout} setWorkout={setWorkout} ftp={ftp} connected={trainer.connected} mode={mode} runWorkout={() => startWorkout(WorkoutType.INTERVAL)} />
          <FreeRideTile connected={trainer.connected} onStart={() => startFreeRide()} onJustRide={() => startFreeRide(FreeRideKind.JUST_RIDE)} />
          <FtpTestTile runFtpTest={() => startWorkout(WorkoutType.TEST)} setTestKind={setTestKind} ftp={ftp} setFtp={setFtp} connected={trainer.connected} mode={mode} history={ftpHistory} setHistory={setFtpHistory} onStartFtp20Test={startFtp20Test} />
        </>
      ) : (
        <>
          <CurrentTrainingTile onCelebrate={() => setCelebration(n => n + 1)} clickEvents={clickEvents} recording={recording.actions} trainer={trainer} mode={mode} power={power} cadence={cadence} heartRate={heartRate} heartRateConnected={heartRateConnected} setMode={setMode} steps={trainingSteps} freeRide={freeRide} freeRideKind={freeRideKind} />
        </>
      )
      }
      <WorkoutHistoryTile onDelete={async id => { await uploads.discard(id); await recording.remove(id); }} queue={uploads} sessions={recording.sessions} error={recording.error} retry={() => void recording.retry()} />
    </main >
  );
}