# FIT activity export

Independent, private TypeScript subpackage. No React, Bluetooth, persistence, recording or Strava dependency. Its sole input is the approved root `WorkoutSession` contract, imported as a type from `src/utils/workoutSession.ts`; it does not define a second activity schema.

## Setup and API

Use Node **22.18+** (native TypeScript stripping) and npm. From repository root:

```sh
npm ci
npm ci --prefix packages/fit-export
npm test --prefix packages/fit-export
npm run typecheck --prefix packages/fit-export
npm test
npm run build
```

Root npm scripts do not automatically run subpackage checks. Root build output and tracked `tsconfig.tsbuildinfo` changes should not be committed. No root dependency or compiler configuration changes are needed. Consumers import the TypeScript entry through their existing bundler, which resolves this subpackage's installed SDK dependency:

```ts
import { exportWorkoutSession } from './packages/fit-export/src/index';
const bytes: Uint8Array = await exportWorkoutSession(session);
// The caller owns download/storage/upload of bytes, typically with a .fit filename.
```

The Promise rejects with `Cannot export FIT: …` and a field or transition explanation. Only finalized `completed`, `manually-ended`, and `interrupted` sessions are accepted. `endedAt`, final clocks and matching final end event are mandatory. There is no interrupted-session resumption. Validation checks FIT numeric ranges, monotonic samples/events, timer transitions and active clocks, valid interval indices, and normalized cumulative distance. Clocks allow 1 ms tolerance for rounding. Wall timestamps and monotonic elapsed durations remain separate; wall-clock differences are not substituted for recorded durations.

## Encoding decisions

- FIT ACTIVITY with file ID, timer events, measured records, laps, one cycling/indoorCycling session and activity summary. The file identifies the exporter as `development` / product 1, not as a Garmin or Wahoo device.
- Start/resume produce timer `start`; pause produces `stop`; final end produces `stopAll`. Elapsed time includes pauses; timer time comes from `activeMs` and excludes them. Finalization during a pause works.
- Records preserve actual samples and their gaps. Null measurements are omitted; measured zero remains zero. Requested power and FTP are never used as actual sensor readings. No GPS, elevation, calories, timezone offset or device identity is invented.
- Power is watts, cadence rpm, heart rate bpm, enhanced speed m/s, distance metres. The SDK applies FIT scales and integer quantization. UTC timestamps are explicitly floored to whole seconds (FIT timestamp resolution); duration fields preserve milliseconds. Integer power/cadence/HR fields quantize fractional readings to FIT precision.
- Laps follow actual `interval-change` events, not plan durations. `wktStepIndex` preserves the original interval index even when intervening intervals are skipped. Simultaneous boundaries may yield zero-duration laps. A session without planned intervals gets one lap. Ending partway through an interval closes only the actual partial lap.
- Session/lap summaries include elapsed/timer durations and observed sensor maxima. No averages or integrated totals are estimated across missing samples: gaps and irregular sampling do not establish a reliable time-weighted average. Maxima describe observations, including any recorded while paused. A boundary sample belongs to the new lap; the final endpoint belongs to the final lap.
- Session distance is emitted only with a measured final endpoint; the contract establishes session-relative zero at the start. Lap distance additionally requires a measured starting boundary. Otherwise summary distance is omitted, while all available record distances remain. There is no interpolation, speed integration or stale last-distance carry-forward.
- Final reasons are validated but have no dedicated standard FIT summary field here. All three final statuses produce valid activities containing their actual duration; consumers needing the reason retain the source session.

## SDK and license evaluation

Selected and exactly pinned **`@garmin/fitsdk` 21.222.0**, verified against the npm registry on 2026-11-29. The official current JavaScript SDK supports both Encoder and Decoder, ES modules, browsers, built-in TypeScript declarations, profile scaling and CRC generation. It is a better fit than maintaining an independent binary encoder; Decoder and integrity checks also provide profile-aware round-trip validation. The manifest and lockfile are local to this subpackage.

Sources:

- [Garmin SDK distribution and supported languages](https://developer.garmin.com/fit/get-the-sdk/)
- [Official JavaScript SDK and Encoder/Decoder documentation](https://github.com/garmin/fit-javascript-sdk)
- [Selected npm package version](https://www.npmjs.com/package/@garmin/fitsdk/v/21.222.0)
- [Official FIT Protocol License](https://github.com/garmin/fit-javascript-sdk/blob/main/LICENSE.txt)
- [Garmin activity encoding cookbook](https://developer.garmin.com/fit/cookbook/encoding-activity-files/)

Package license metadata is **`SEE LICENSE IN LICENSE.txt`**, specifically the **Flexible and Interoperable Data Transfer (FIT) Protocol License Agreement**, last updated October 12, 2022. It is a custom restricted license, **not MIT/Apache/BSD**. The exact installed 21.222.0 `LICENSE.txt` SHA-256 is `6cc7ff94b5afc8c3a2b14aeb3e90da97a9fb6c8d40644304da94df5cf56428cf`. Read that version's installed file rather than relying on a moving main-branch link.

Section 1 grants a limited royalty-free license including FIT use in licensee software. Sections 2–3 restrict redistribution, sublicensing, notice removal and incompatible modifications, and require FIT interoperability. This local development package does not establish permission to redistribute Garmin SDK code: review the full agreement and applicable permission before distributing a browser bundle or publishing the package. SDK source/license text is not vendored or relicensed here; npm installs the upstream package and notices. No Garmin web API credentials or Garmin Connect developer membership are required for local FIT encoding.

## Validation and limits

Synthetic fixtures exercise completed/manual/interrupted results, pauses, skips, missing measurements, measured zeros, no-sensor sessions, finalization while paused, zero-duration sessions, fractional-second timing, and invalid input rejection. Every successful fixture passes SDK `isFIT`, CRC integrity and error-free decode; a corrupted file fails integrity. Decoded assertions cover message types, units, timestamps, summary clocks, lap indices, absent GPS/targets and incomplete distance endpoints.

Tests do not claim independent certification: encoder and decoder are from the same Garmin SDK. No physical KICKR CORE 2 session or live Strava/Garmin upload has been tested. Those integration checks are separate from deterministic local export. The exporter deliberately does not add UI or upload wiring.
