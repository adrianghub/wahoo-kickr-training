# Optional Zen HUD

Start a workout and choose **Zen** in the Standard / Zen selector. Standard remains the default; changing views does not restart the session or send trainer commands. Zen shows measured power, requested target, interval countdown, cadence, heart rate, current/next steps and workout progress. Missing readings display a dash; a disconnected heart-rate monitor is not presented as a live measurement.

Use the touch controls for ±5 W, Pause/Resume and Stop. Existing shortcuts remain: Up/Down adjust target, Space pauses/resumes, N skips a step. Stop stays available during pending commands, except when Stop itself is already pending. Errors and unconfirmed trainer state remain prominent.

Fullscreen is offered only when the browser reports support. It is requested by a button click, follows native fullscreen changes, and reports a denied request without affecting the workout. Natural completion returns to Standard and leaves fullscreen so the existing summary remains visible. See the [Fullscreen API documentation](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API).

Zen fits landscape 1280×800 and 800×480 viewports. Standard retains its previous layout and can require scrolling on a small display. Very long interval names, enlarged text or longer errors can require scrolling in Zen; controls remain sticky. PWA installation and screen wake lock are deferred. No recording, FIT, Strava or Bluetooth behavior was changed.

## Verification

- 68 app tests (including 8 focused HUD tests), 9 FIT tests and 18 Strava tests passed.
- Standard TypeScript/Vite build passed; the existing bundle-size warning remains.
- Isolated Chromium preview with mock trainer and heart rate: both viewport sizes, no horizontal overflow in Zen, visible Stop, fullscreen entry/exit, pause and Stop, and command-rejection/unknown-state presentation.
- Physical tablet, browser-specific fullscreen and Wahoo acceptance remain manual checks. Screenshots use mock sensor data, not a real ride.

| Viewport | Standard | Zen |
| --- | --- | --- |
| 1280×800 | [Screenshot](screenshots/zen-hud/standard-1280x800.png) | [Screenshot](screenshots/zen-hud/zen-1280x800.png) |
| 800×480 | [Screenshot](screenshots/zen-hud/standard-800x480.png) | [Screenshot](screenshots/zen-hud/zen-800x480.png) |
