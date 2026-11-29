# Optional local Strava integration

Requires Node 22+. The training app runs normally without this service, a Strava account, cloud storage or deployment. No credentials or live uploads are needed for tests.

## Setup

Create your developer application at https://www.strava.com/settings/api. Set Authorization Callback Domain to `localhost`. The service uses exactly `http://localhost:8787/callback` and requests only `activity:write`. Use the browser app at `http://localhost:5173` (or set `STRAVA_APP_ORIGIN` to its exact loopback HTTP origin). Never put credentials in `VITE_*` variables or source control.

In a private terminal environment, set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`, then run:

```sh
npm ci --prefix packages/strava-local
npm start --prefix packages/strava-local
```

Alternatively, with the two credentials in the ignored root `.env.local`, run `node --env-file=.env.local packages/strava-local/server.mjs` from the repository root.

Or use `npm run dev:strava` from the root to start both the Vite app and this service together (Node 22.18+). Stop separately running copies first. The launcher fixes Vite to port 5173 with `--strictPort`, so an occupied port cannot silently change the OAuth app origin. Ctrl+C stops both children gracefully. Normal `npm run dev` still starts only the frontend.

## Local service not running

`GET http://localhost:8787/status net::ERR_CONNECTION_REFUSED` means the browser cannot reach the local service. Start it with either command above, then click **Check connection**. Do not reload the app merely to check Strava: reloading loses the live Bluetooth connection. Saved authorization and upload history survive normal service restarts.

If startup reports `EEXIST` for `service.lock`, another instance may be running or an unclean shutdown may have left a stale lock. Check the PID recorded in that file and confirm that process is no longer running before removing only `service.lock` from the configured data directory (default `~/.kickr-strava`). Do not remove `state.json`, browser storage or workout records. The launcher deliberately does not delete locks automatically or terminate pre-existing processes.

Run the normal Vite app separately with `npm run dev`. Open the optional Strava panel and choose Connect with Strava. Authorization opens a separate tab. The callback displays a static success page rather than mounting another workout app; return to the original tab, whose panel refreshes on focus. This preserves its Bluetooth connection and avoids recovering an active recording in a second tab. Disconnection uses the current `POST https://www.strava.com/oauth/revoke` endpoint with HTTP Basic client authentication and a form-encoded refresh token. Empty HTTP 200 is success. No access-token refresh is needed. Remote failures retain credentials for retry, including across restarts; local cleanup failure also keeps retry state in memory. Workouts and the upload ledger are not removed. Automatic upload is disabled by default, persists in localStorage when changed, and is turned off on disconnect. Interrupted recordings never upload automatically.

## Local data and security

The backend binds only to IPv4 loopback, checks Host and exact browser Origin, and requires an unpredictable in-memory CSRF token for every mutation. OAuth callback is the only cross-origin navigation endpoint and requires expiring, single-use OAuth state. No access/refresh tokens are returned to the browser. Refreshed tokens are persisted atomically before further calls; mutations and rotation are serialized.

`~/.kickr-strava/state.json` (override with `STRAVA_DATA_DIR`) holds tokens and upload metadata. Directory mode is 0700 and files are 0600; tokens are plaintext protected by OS permissions, not encrypted against a compromised OS account. Use a private directory outside synced/project folders. Do not run multiple backend instances against it. A lifetime `service.lock` prevents competing processes; after an unclean shutdown, confirm its recorded PID is no longer running before removing that lock. No secret-bearing request logs are emitted. Back up/protect this directory: losing the deduplication ledger removes local duplicate guarantees.

Pending activity payloads live in a separate IndexedDB store (`kickr-strava-queue`); completed entries retain only ID/name/status metadata. Deleting a local recording discards its queued payload and keeps a non-uploadable metadata tombstone to prevent duplicate submissions. Recording storage is never modified. Storage corruption or quota failure disables upload and displays an error while preserving the authoritative recording; recover pending activities from that library when storage is available. Clearing browser data loses this additional queue. No automatic destructive repair occurs.

## Upload semantics and integration seam

Recording must dispatch `window.dispatchEvent(new CustomEvent('workout-session-finalized', { detail: session }))` only after durable local finalization. Completed, manually-ended and interrupted sessions require `endedAt` and a matching end event. Interrupted is a finalized partial activity, never a resumable session.

`StravaPanel` accepts `encodeSession: (session: WorkoutSession) => Promise<Uint8Array>`. `src/App.tsx` injects `exportWorkoutSession` from `packages/fit-export/src/index.ts`. The history panel also offers FIT downloads. If used without an encoder, the panel reports encoder unavailable and preserves pending data. The generator/fixture is only used by tests, never as a fallback encoder. Existing library activities are not automatically enumerated. Completion summaries and history use `UploadQueue.uploadSession(session)` for explicit upload, while the recorder emits new finalized events after durable persistence. A single queue supplies status to all three views.

Manual upload and opt-in automatic upload share the same queue. The backend sends multipart FIT, `data_type=fit` and a stable `external_id`. A durable ID/hash ledger prevents repeated submission, including across restarts. Identical FIT content under a different session ID is also deduplicated. Status polling is at most once per two seconds in the service and every five seconds in the UI. Only a returned activity ID means completion. Confirmed processing errors and explicit HTTP rejections remain failed with their message and offer manual retry (`?retry=1`); rate/auth failures can also be retried. Complete, processing and ambiguous submissions remain deduplicated. HTTP 429 pauses requests to the next quota window (daily if headers indicate it) or longer Retry-After.

A network error, server error, or restart during submission is **uncertain**, because Strava may already have accepted the upload. Such entries are never blindly resubmitted; inspect Strava manually. There is deliberately no force-retry/reset button in this MVP. Pending metadata is retained on disconnect and all failures. An upload associated with another athlete cannot be polled or retried under the wrong account. The backend accepts FIT only from the trusted local frontend; basic header checks are not a general-purpose FIT validator.

## Verification and current official references

```sh
npm test --prefix packages/strava-local
npm test
npm run build
```

Backend tests use mocked Strava HTTP plus a temporary local HTTP listener; frontend tests inject an encoder and synthetic fixture. No live OAuth, upload, or physical KICKR validation was performed.

Requirements checked 2026-11-29 against official sources:
- OAuth, granted scopes, refresh rotation and deauthorization: https://developers.strava.com/docs/authentication/
- Multipart FIT uploads, async processing and polling: https://developers.strava.com/docs/uploads/ and https://developers.strava.com/docs/reference/#api-Uploads-createUpload
- Rate-limit windows and headers: https://developers.strava.com/docs/rate-limits/
- Garmin SDK encoder/decoder API (fixture only): https://github.com/garmin/fit-javascript-sdk

## Reconnect troubleshooting

A Strava-hosted “Limit of connected athletes exceeded” error is an athlete-capacity rejection, not an upload rate limit. Check the API dashboard and confirm the signed-in account is the app owner when in Single Player Mode. A provider-hosted error may never reach our callback, so the disconnected panel links to these checks.

If local tokens are already absent, the backend cannot revoke the old grant. Revoke it in Strava My Apps, then retry authorization as the owner. If capacity still blocks the same owner after removal, contact Strava developer support with the app ID and capacity information, never tokens or secrets. Do not delete local recordings, browser databases or the upload ledger to troubleshoot this error.

Official references: https://developers.strava.com/docs/authentication/#deauthorization and https://developers.strava.com/docs/rate-limits/#athlete-capacity .
