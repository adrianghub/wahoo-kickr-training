# Local workout recording

Recording starts after Start/Resume and the initial target are acknowledged. The plan and FTP are immutable snapshots. Target adjustments affect `targetPowerW`, never measured `powerW`. No FIT encoding, Strava dependency, or FTMS command changes are included.

## Clocks and telemetry

The recorder uses `performance.now()` for elapsed and active durations, anchored to `Date.now()` for UTC timestamps. Start and initial interval events are explicitly at zero. Later fractional milliseconds are preserved. Active time excludes user pause, resume acknowledgement latency, and Stop acknowledgement latency. Elapsed time includes these periods. Entering Stop command wait emits a recorder pause event (`user` for manual Stop, `interruption` for automatic end of plan); it pauses the recording clock and does not claim a trainer pause acknowledgement. This keeps event-derived active time consistent with samples. Completion is only finalized after acknowledged Stop; failure or disconnect finalizes an interrupted partial activity while the UI retains its existing unknown-state safety behavior. A startup that never receives both confirmations creates no recording.

The recorder samples approximately once per second, plus initial/final samples. Each callback records the actual clock; delayed callbacks do not manufacture missing seconds. The workout engine's planned progress still advances by timer callbacks and accounts for skipped time. Those values never feed recording durations. Skips emit an actual interval boundary without adding elapsed or active time. This is a recording-focused change, not a workout scheduler rewrite.

Trainer and HR subscriptions capture monotonic receipt times. Trainer fields expire independently after 3 seconds; omitted fields do not refresh an older reading. Invalid, negative, nonfinite, disconnected, and stale values become null. Zero remains a measurement. FTMS speed arrives in km/h and is divided by 3.6 for m/s. Distance is measured cumulative meters relative to the initial reading (or first available reading); decreases are treated as a reset, adding the new counter value. Missing distance remains null; no speed integration or estimated distances are generated. Mock trainers that omit speed/distance yield null for those fields.

Events have independent increasing sequence numbers; interval-change is emitted when the local interval changes, before its new target is requested. A sample at that boundary carries whichever interval was current when the sampling callback ran. Thus equal-time samples may describe the prior interval if sampled before the boundary. Subsequent samples carry the new interval. Target requests remain distinct from confirmed/measured output. Final samples precede the end event. An interrupted session always has `endedAt` and a matching interrupted end event, with no resumption.

## Persistence and recovery

IndexedDB database `kickr-workout-recordings`, version 1, contains `sessions`, keyed by the stable UUID. Writes are serialized full snapshots at one-second checkpoints and lifecycle boundaries. A write is successful only after transaction completion. Failed writes retain the latest snapshot per session in memory, display an alert, and can be retried; existing stored records are never cleared. Keep the tab open when the alert appears: memory cannot survive a reload if storage remains unavailable. History lists finalized records and summarizes actual durations and the unweighted mean of available measured power samples.

On the next app load, unfinished durable records are finalized as interrupted at their last saved checkpoint, without counting offline time. `pagehide` attempts immediate finalization, but browsers may terminate before asynchronous persistence completes. Abrupt exits may therefore lose the last uncommitted checkpoint. Use one recording tab at a time; multi-tab ownership/locking and scalable chunked storage for very long recordings are outside this MVP. Storage is local to this browser/origin and subject to browser clearing/eviction; this is not a cloud backup.

## Optional integration notification

After successfully persisting a finalized session, recording dispatches:

```ts
window.dispatchEvent(new CustomEvent('workout-session-finalized', {
  detail: session // complete WorkoutSession snapshot, including samples/events
}));
```

The event is an optional notification, not persistence or a replayable queue. It is sent once per session per mounted recording controller, including successful recovery finalization and retry. Consumers should register early, validate the snapshot, and deduplicate by session UUID. Existing finalized history is not re-emitted on startup. Strava owns its listener/upload behavior and must not infer persistence from a lifecycle event preceding this notification. Recording has no Strava dependency. Shared `src/utils/workoutSession.ts` remains unchanged.

## Validation

`npm test` runs deterministic synthetic tests for advancing clocks, stale/partial telemetry, unit conversion, counter resets, immutable plans, pauses/skips, interruption recovery, failed/serialized persistence, and UI acknowledgement/error ordering. `npm run build` checks TypeScript and Vite. Physical KICKR CORE 2 tests, actual browser IndexedDB quota/eviction and forced-process termination tests remain separate manual validation; no hardware claim is made from synthetic tests.
