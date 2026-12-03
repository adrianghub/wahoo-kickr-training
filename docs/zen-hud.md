# Optional Zen HUD

Start a workout and choose **Zen** in the Standard / Zen selector. Standard remains the default; changing views does not restart the session or send trainer commands. Zen is a calm, centered full-viewport HUD: the interval countdown is the oversized hero on the vertical axis, actual power sits centered directly below it in green, cadence and heart rate flank it symmetrically, and the target power is tucked under the power readout. A centered current/next-interval banner sits on top; a slim progress bar and the touch controls stay at the bottom. Missing readings display a dash; a disconnected heart-rate monitor is not presented as a live measurement.

Use the touch controls for ±5 W, Pause/Resume and Stop. Existing shortcuts remain: Up/Down adjust target, Space pauses/resumes, N skips a step. Stop stays available during pending commands, except when Stop itself is already pending. Errors and unconfirmed trainer state remain prominent.

Fullscreen is offered only when the browser reports support. It is requested by a button click, follows native fullscreen changes, and reports a denied request without affecting the workout. Natural completion returns to Standard and leaves fullscreen so the existing summary remains visible. See the [Fullscreen API documentation](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API).

Zen fits landscape 1280×800 and 800×480 viewports without scrolling and stacks into a single centered column on narrow portrait screens. Standard retains its previous layout and can require scrolling on a small display. Very long interval names or longer error notices can require scrolling in Zen; controls remain sticky. No recording, FIT, Strava or Bluetooth behavior was changed.

## Verification

- 77 app tests (including 8 focused HUD tests), 9 FIT tests and 18 Strava tests passed.
- Standard TypeScript/Vite build passed; the existing bundle-size warning remains.
- Headless-Chromium checks against the real component and stylesheet: at 1280×800, 800×480 and a narrow portrait width, the countdown hero, actual power and the metrics stage are horizontally centered on the viewport axis, actual power reads larger than cadence/heart rate, and there is no horizontal overflow; the two landscape sizes fit without vertical scrolling and keep Stop visible. Fullscreen entry/exit, pause and Stop, and command-rejection/unknown-state presentation also verified. Screenshots are not committed; they can be regenerated locally against mock sensor data.
- Physical tablet, browser-specific fullscreen and Wahoo acceptance remain manual checks.
