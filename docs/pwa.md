# Installed app and screen wake lock

## Install

Use Node 22.18+ and install the dependencies described in the README, then:

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 5173 --strictPort
```

Open http://localhost:5173 in Chrome/Edge. Use the browser's Install app action (address bar or menu). The manifest supplies standalone display, app name and icons. Installation availability varies by browser. Keep the optional Strava service separate when using the production preview; `npm run dev:strava` starts the development app, not this preview.

The service worker registers only in production builds. After the first successful online load, the built application shell is available offline. OAuth and uploads still need network and the optional local service. Fonts fetched from Google may fall back to system fonts offline. No API responses, credentials or uploaded activity payloads are added to the service-worker cache.

A new build is installed in the background but waits for existing app windows/tabs to close. There is no forced reload, `skipWaiting` or automatic takeover during a workout. Close all app windows after finishing a session, then reopen to use the update. Development (`npm run dev` / `npm run dev:strava`) does not install a worker; use a different port/profile for development if an installed production worker already controls that origin.

## Keep screen on

Active workouts default to **Keep screen on** in both Standard and Zen. It remains enabled during pause, is released on completion, Stop/unmount or unknown trainer state, and can be switched off manually. The browser releases it when the page becomes hidden; the app requests it again when visible if the workout still needs it. Requests that resolve after leaving the workout are immediately released.

A denied/unsupported lock or a system release shows a warning and an explicit retry. The app does not continuously retry or claim the screen is protected when it is not. Power-saving settings and browser policies may still release the lock. Screen lock is independent of fullscreen and does not keep Bluetooth or timers running in the background.

## Tablet limitations

On a separate tablet, `localhost` means the tablet, not the development computer. Installation, Web Bluetooth and screen wake lock need a supported browser and a secure context (HTTPS, with loopback exceptions for local development). Plain HTTP to a computer's LAN IP is insufficient. This change does not deploy an HTTPS server or make the desktop-only Strava service reachable from Android; that integration remains a separate task.

Recordings and preferences remain tied to the device/browser origin. Installing on another device or changing host/port does not migrate existing workouts. Physical tablet/Wahoo and power-saving behavior need acceptance testing.

## Validation

104 tests pass (77 app, 9 FIT, 18 Strava), including wake-lock lifetime, visibility, late promises, denied permissions, opt-out and explicit retry; manifest/icon validation; offline shell routing; and API/OAuth cache exclusion. Production build passes with the existing bundle-size warning. Chromium reports no manifest or installability errors in an isolated persistent profile; offline reload renders the workout chooser from the actual cache.

References: [installable PWAs](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), [Screen Wake Lock API](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API).
