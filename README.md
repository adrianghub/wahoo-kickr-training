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

### Development mocks

To simulate the trainer and heart-rate monitor without Bluetooth devices, copy `.env.example` to `.env.local` and enable the relevant flags. The heart-rate mock generates a fluctuating BPM reading once per second and is only enabled in development.

Open the localhost URL printed by Vite (normally http://localhost:5173). Open **Connections**, choose **Connect KICKR**, and select the trainer. You can browse history without connecting hardware.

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

## Zwift Click on Mac

Connect the right Click V2 in Swift Click and enable its MyWhoosh profile. In Connections choose Zwift Click. Map + and B to Gear up and Gear down. Optional Continuous hold actions Move right and Move left adjust the trainer by one step repeatedly. For background shortcuts use Control + Option + Shift with Z (Zen), A (pause/resume), and Y (skip). The helper requires Xcode command line tools. Test in Just ride.

## Saving and sharing

[Workout flow](docs/workout-flow.md) covers local history, FIT files and manual Strava sharing. Run `npm test` and `npm test --prefix packages/fit-export` to check both components.

## Install as an app / keep screen on

Production builds support installation from the browser menu and cache the app shell for offline use. Active workouts automatically request a screen wake lock, including during pause. Unsupported or denied requests show a fallback message. See [PWA setup, updates and tablet limitations](docs/pwa.md).

## Ride audio

The local audio sprite combines original finish music with edited controller, guitar toggle and lock samples from [Button Sounds](https://buttons.joshwcomeau.com/) 1.0.2 by Josh Comeau ([MIT license](public/button-sounds-LICENSE.txt)). Rebuild with Python 3 and ffmpeg using the command in scripts/ride-fx.py. The app falls back to synthesized tones while decoding. Hold + or X for Sweat up and − or B for Cooling down. In ERG, holding changes the target by 1 W every 500 ms. In resistance mode, a tap shifts one gear. Continuous hold changes one trainer level at a time, accelerating from 450 ms to 200 ms per step over three seconds. Release retains the intermediate level. Resistance rides start in gear 8 for an easier warm-up. Gears 1–20 cover the full trainer resistance range.
