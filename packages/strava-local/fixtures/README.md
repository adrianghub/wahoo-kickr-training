# Synthetic FIT fixture

`synthetic.fit` contains an invented two-second indoor cycling activity at 2020-01-01 UTC, three timestamped records, timer events, lap, session and activity messages. It contains no real athlete data. The fixture and generator are original project test data, dedicated to the public domain under CC0-1.0. Never send this fixture to a real athlete's Strava account.

Regenerate with `node fixtures/generate.mjs` from this package. Serialization is entirely delegated to the official Garmin JavaScript FIT SDK, pinned in this package's lockfile; this package does not implement FIT encoding. SDK license: see `node_modules/@garmin/fitsdk/LICENSE.txt` and https://github.com/garmin/fit-javascript-sdk. The SDK is a development-only dependency, never imported by the service or frontend. Tests decode the binary with the SDK and check integrity and messages.
