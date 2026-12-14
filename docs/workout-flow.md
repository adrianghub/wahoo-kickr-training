# Local workout flow

Workouts are recorded locally, exported as FIT, and optionally uploaded through a local Strava service. No production deployment is required.

## Run

Use Node 22.18 or newer. From the repository root:

```sh
npm ci
npm ci --prefix packages/fit-export
npm ci --prefix packages/strava-local
VITE_USE_MOCK_TRAINER=false VITE_USE_MOCK_HEART_RATE=false npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

For one-command startup, stop any existing app/service processes, put `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` in ignored `.env.local`, then run:

```sh
npm run dev:strava
```

This starts both processes with the expected localhost ports. Ctrl+C stops both; a failed process also stops its sibling. It does not install a background service or start automatically at login. Keep this terminal running while using Strava. Normal `npm run dev` remains independent of Strava.

Alternatively, keep the frontend command above running and start only the service in another terminal:

```sh
node --env-file=.env.local packages/strava-local/server.mjs
```

Open http://localhost:5173. Set the Strava developer application's callback domain to `localhost`. You can browse saved workouts and connect Strava without a trainer. Open Connections for the trainer, heart-rate monitor and optional Strava integration. Connect with Strava opens a separate tab; after authorization, close that tab and return to the original workout tab to retain its trainer connection. Then explicitly enable automatic upload for newly finalized activities. The opt-in is saved locally and is disabled by default. Automatic upload only applies to **completed** workouts; stopped-early sessions, free rides and interrupted sessions stay local until you upload them explicitly. Browser Bluetooth requires a supported browser such as Chrome.

Recordings are finalized locally before notifying Strava. Completed, manually ended and interrupted activities can produce FIT; interrupted activities are final partial recordings. After a completed or manually stopped workout is saved, a summary offers upload status, manual upload, FIT download and dismissal. The summary auto-fills Strava **title** and **description** from the workout plan and lets you edit them before uploading (open for notes on how it felt). These title/description fields are passed to Strava alongside the FIT. When automatic upload is off (the default) and a workout has never been uploaded, the summary asks whether you want it in Strava before moving on. You can also start a **free ride** — an open-ended resistance session (control "gears"/resistance up and down) recorded just like a scheduled workout — directly from the completion summary without losing the finished recording. Pause does not finalize a recording. Workout history provides FIT download and manual Strava upload later. Pending uploads survive reload; successful uploads retain deduplication metadata.

Active workout views open in **Zen** mode by default and request fullscreen automatically when the browser allows it. Zen exits and a confetti burst plays when a session completes. Switch to Standard/extended view any time from the toolbar.

Under **Free ride**, choose **Just ride** for an unrecorded trainer and button check, or **Record free ride** to review the ride afterward. Both use resistance control. At the end of a recorded session, choose **Save workout** or **Discard session**. The automated 20-minute FTP test is now launched as a free-ride-controlled session based on the resistance/gear support in the trainer; validate non-ERG control on your hardware before relying on it for a maximal effort.

## Verification

```sh
npm test
npm test --prefix packages/fit-export
npm test --prefix packages/strava-local
npm run build
```

Integration tests pass real Recorder output through the Garmin encoder/decoder and Strava queue/service with synthetic HTTP responses. They cover pauses, skip, delayed Stop, missing sensors, all end reasons, failed durable storage, explicit upload opt-in, polling and duplicate prevention after queue reload. No synthetic activity is sent to a real account.

## Remaining acceptance and limitations

- Physical KICKR CORE 2 command ordering, timing and disconnect behavior need low-intensity hardware acceptance.
- Real OAuth, workout uploads and Strava processing need acceptance with your own developer application; automated tests use synthetic data and mocked HTTP.
- Browser storage is device/origin-specific and may be cleared or evicted. Keep FIT backups of important rides.
- Automatic upload preference persists locally. Existing history and interrupted sessions are not automatically uploaded; use their explicit upload action.
- Confirmed upload failures offer explicit retry. Ambiguous uploads require inspection on Strava; the app deliberately avoids blind resubmission.
- Local service credentials are outside browser bundles; token storage is protected by filesystem permissions, not encryption. See the service README for stale-lock recovery.
- Garmin SDK licensing needs review before redistribution. The build currently warns about a JavaScript chunk larger than 500 kB.

## Managing recordings

Choose Delete recording directly on a collapsed Workout history row; expansion is not required. Confirmation removes the local recording and its pending upload payload. It does not delete or cancel activities already submitted to Strava. Minimal upload metadata remains for duplicate prevention. Deletion waits until any active upload request finishes; storage failures display an error and can be retried.
