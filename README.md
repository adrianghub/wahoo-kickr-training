# KICKR Interval Coach (starter)

A local-first React + TypeScript + Vite prototype for building interval workouts and controlling a Bluetooth FTMS trainer.

## Requirements

- A laptop with Bluetooth LE.
- Recent Google Chrome or Microsoft Edge.
- Node.js 22.18+ and npm.
- KICKR CORE 2 powered on and not actively controlled by another app.
- Browser access from `localhost` or HTTPS.

## Run locally

```bash
npm ci
npm ci --prefix packages/fit-export
npm run dev
```

### Optional Strava service

For recording/FIT dependencies and initial setup, see [Local workout flow](docs/workout-flow.md).
With Node 22.18+ and Strava credentials in the ignored root `.env.local`, run:

```sh
npm run dev:strava
```

This starts the app at http://localhost:5173 and the optional Strava service on port 8787 together. Ctrl+C stops both. Stop any separately running copies first. The existing `npm run dev` command still starts only the app and requires no Strava credentials.

If Connections shows `ERR_CONNECTION_REFUSED` for port 8787, the local service is unavailable; this does not mean your Strava authorization was revoked. Start the service, then click **Check connection** without reloading the trainer tab. See [service troubleshooting](packages/strava-local/README.md#local-service-not-running).

### Development mocks

To simulate the trainer and heart-rate monitor without Bluetooth devices, copy `.env.example` to `.env.local` and enable the relevant flags. The heart-rate mock generates a fluctuating BPM reading once per second and is only enabled in development.

Open the localhost URL printed by Vite (normally http://localhost:5173). Open **Connections**, choose **Connect KICKR**, and select the trainer. You can browse history and configure optional Strava access without connecting hardware.

Build a production bundle:

```bash
npm run build
npm run preview
```

## Important prototype limitations

1. **Hardware validation is required.** The app uses the standard Bluetooth Fitness Machine Service (FTMS), including Request Control (`0x00`) and Set Target Power (`0x05`). The KICKR CORE 2 advertises Bluetooth connectivity, but the exact GATT services, control-point response behavior and target-power support must be verified against your trainer and firmware before relying on this app.
2. This is a starter prototype, not a medically validated training product. Use a fan, hydrate, stay alert, and stop if you feel unwell. FTP tests are maximal efforts; consider your health and training experience before performing one.
3. The 20-minute test is a basic protocol: FTP estimate = 95% of average 20-minute power. A commonly used protocol includes a progressive warm-up and a hard 5-minute effort before the 20-minute effort. This prototype currently records a manually performed, self-paced 20-minute test result; its automated 20-minute free-ride control is intentionally disabled until trainer-specific non-ERG control is validated.
4. Ramp-test FTP estimate uses 75% of the highest fully completed one-minute stage. Ramp protocols differ; do not compare results from different protocols as if they were identical.
5. Settings remain in localStorage; recordings and pending uploads use IndexedDB on this device. Clearing browser data can remove them. Download FIT files for backups.
6. BLE disconnects, control-point timeouts and unsupported trainer features must be handled conservatively. If target-power control is not confirmed, do not use the app for hard intervals.

## Safety / control notes

- Do not have Wahoo, Zwift, or another training app connected to the trainer simultaneously.
- Keep the physical stop option accessible. The app's Stop button sends the FTMS Stop command on a best-effort basis.
- Test Bluetooth connection and low target powers before attempting a maximal workout.
- A browser tab must remain open and awake throughout a workout.

## Project structure

- `src/ftms.ts`: FTMS Bluetooth communication.
- `src/App.tsx`: workout builder, FTP screens and session timer.
- `src/style.css`: visual styling.

## FTMS references

- Bluetooth SIG Fitness Machine Service specification: https://www.bluetooth.com/specifications/specs/fitness-machine-service-1-0/
- MDN Web Bluetooth API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API
- Wahoo KICKR CORE 2 support/specifications: https://support.wahoofitness.com/


## Optional HeartCast heart-rate connection

1. Open HeartCast on both the iPhone and Apple Watch and start its heart-rate broadcast.
2. In the app, connect the KICKR in the connection dialog.
3. In the same dialog, choose **Connect HeartCast** and select the HeartCast / heart-rate device in the Bluetooth picker.
4. Press **Done**. Live BPM appears in the **HEART RATE** metric on the Live session tile.
5. To manage it later, use **Connections** in the app header.

Heart rate is optional: the KICKR trainer is still required, but workouts work normally without a heart-rate monitor. The app reads the standard Bluetooth LE Heart Rate service, so use Chrome or Edge on Windows and keep HeartCast broadcasting while riding. If the device does not appear, restart the broadcast in HeartCast and try Connect HeartCast again.

## Zwift Click through BikeControl on the same Mac

Pair the Click in BikeControl and select an OpenBikeControl trainer profile with the network (mDNS) connection enabled. Assign the two buttons to Shift Up and Shift Down. In the local Chrome app or installed PWA, open **Connections → Connect BikeControl**. Press each button and check for **Received Shift Up** and **Received Shift Down** before riding.

Assign Z (Single Click) to the HUD Toggle / Toggle UI action in BikeControl to switch between Zen and Standard during a workout. The keyboard Z does the same. Other buttons can be assigned to Pause, Resume, or Skip Interval.

During an interval the shift buttons adjust the target by 5 W. In free ride they adjust resistance by 5 points. Keep the local Vite development or preview server running. It resolves BikeControl’s advertised TCP port using macOS Bonjour and forwards the button presses to the PWA. If the connection drops, the PWA retries while Connect BikeControl is enabled.

Keyboard mapping is also available. Assign ↑ and ↓ in BikeControl and keep the workout window focused.

## Workout recording, FIT and optional Strava

At the end of a ride, choose **Save workout** to keep it in history or **Discard session** to remove its local draft. Unreviewed rides survive reloads. Saving a completed workout honors your Strava auto-upload preference. Partial rides can be uploaded manually.

Strava is optional and requires your own developer application plus the local Node service; training, recording and FIT download work without it. Credentials stay in ignored local configuration, tokens stay outside the repository, and no cloud deployment is required. Automatic upload is off by default and can be enabled in Connections.

See [setup and full flow](docs/workout-flow.md), [recording details](docs/workout-recording.md), [FIT export](packages/fit-export/README.md), and [Strava setup/security](packages/strava-local/README.md). Review the Garmin FIT SDK license before redistribution.

Run regression checks:

```sh
npm ci --prefix packages/strava-local
npm test
npm test --prefix packages/fit-export
npm test --prefix packages/strava-local
npm run build
```

Tests use synthetic fixtures and mocked Strava HTTP; physical trainer and real account acceptance remain separate.

## Install as an app / keep screen on

Production builds support installation from the browser menu and cache the app shell for offline use. Active workouts offer **Keep screen on**, including during pause; unsupported or denied requests show a fallback message. See [PWA setup, updates and tablet limitations](docs/pwa.md). This does not change the optional local Strava service or enable background Bluetooth.
