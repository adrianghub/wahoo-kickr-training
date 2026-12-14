# Follow-up items (noted for later)

Captured during review so they're not lost. None of these block the current
feature — they're hardening / next-step items.

## BikeControl / OBC controller path

1. **Socket message parser assumes 3 bytes per report** (`scripts/bikecontrol.ts`).
   The OBC spec allows multiple `(buttonId, state)` pairs in one message
   (`[0x01, id1, s1, id2, s2, …]`). The current loop reads exactly 3 bytes per
   report, so multi-pair messages would mis-parse. Works today because the
   Click sends single-pair messages, but should parse `type + (id,state) pairs`.

2. **macOS-only.** The bridge uses `/usr/bin/dns-sd` (Bonjour). Fine for the
   author's setup, but the app targets Chrome/Edge on any OS. Add a guard and
   document the platform limit.

3. **Dev-server-only.** `bikeControl()` is a Vite plugin, so BikeControl works
   in `npm run dev` / `preview` but **not** in a production PWA build (`dist/`
   is static). Acceptable for a local tool; document it.

4. **Dead code.** `parseObcButtonReports` in `src/connections/obc/obc.ts` is now
   unused (the socket handler parses inline). Either wire the parser in or drop
   it.

## Controller hardware (Zwift Click)

5. **Click V2 "unlock" quirk.** The Click V2 can drop / restart ~every minute
   until it's connected once in the free Zwift app. A device/firmware issue, not
   app-side. The right pad is more reliable than the left on V2.

6. **No native in-browser OBC on macOS.** A browser can't be an OBC mDNS/TCP or
   Web-Bluetooth endpoint when BikeControl runs on macOS desktop; the local
   bridge (item 1-3) is the way to get "no keyboard" OBC.

## Review list (from earlier full review)

7. **Hardware-validate `setTargetResistance`** (FTMS 0x04) on the real KICKR at
   low effort before relying on free-ride / FTP20 resistance control.

8. **Confirm the re-pairing fix** — reconnect without the device chooser
   re-appearing after a disconnect.

## Not doing now

- Reverse-engineering the Zwift Click's proprietary BLE protocol directly
  (encrypted, undocumented; blocked unless protocol data is captured).