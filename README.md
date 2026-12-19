# Hostel Parking

The React dashboard reads Firebase Realtime Database and optionally a local ESP32 bridge.
See the [user guide](docs/USER-GUIDE.md) and [hardware notes](docs/HARDWARE-SETUP.md).

## Run from the repository root

Use Node 24 and run `npm ci`, then `npm run dev`. For a local ESP32, run
`npm run bridge` and `npm run dev:bridge` in separate terminals instead.
A deployed bridge needs a same-origin `/api/state` proxy and a build with
`VITE_BRIDGE_ENABLED=true`. Static Firebase Hosting uses Firebase alone.

Run `npm test`, `npm run lint` and `npm run build` before release.

## Live data contract

Check the Firebase project in `src/api/firebase.ts` before deployment.
The supplied rules allow public writes to several paths. Do not deploy them
as production security rules. Demo role switching is a local UI preview
and does not grant Firebase credentials.

- `/lot` supplies `updatedAt` in Unix milliseconds and optional integer
  `capacity` and `occupied` totals. Publish more often than every 20 seconds.
  The browser never writes counts or seeds the database.
- `/lot/zones` accepts keys A through D or an array with an `id` per row.
  Each row needs `capacity` and `occupied` and may include `updatedAt` and
  `online`. Without a zone timestamp the lot heartbeat applies. Missing
  readings remain unknown. Only a complete set can supply a derived lot total.
- `/gate_events/{id}` requires `type` (entry or exit) and a millisecond
  `timestamp`, with optional `gate` and `source`. Keep the timestamp index.
  Sensor and ESP32 sources are accepted, as are legacy untagged readings.
  Old untagged records require a separate audit to verify their origin.
- The dashboard subscribes to one Malaysia calendar day at a time. The bridge
  supplies current zones while online. If today's Firebase records are missing,
  recent bridge events appear as partial totals. The two feeds are never added.
  The local bridge does not persist history to Firebase.

## Live lot metrics

Live lot reads the previous and current Malaysia calendar weeks through today.
The previous week supplies context for overnight stays and recent zone events.
The four peak groups sum entries and exits by clock hour from Monday until now.
Ties use the earliest hour. Today starts at 00:00 MYT.

Publish zone A–D as `zone` or `zoneId` and a unique string `sessionId` on both
gate events for a stay. Alternatively an exit can carry `entryTimestamp` in
Unix milliseconds. Dwell includes only matched stays ending today. Unlinked
records count toward traffic without implying a duration. For stays beginning
before the query window, send the entry timestamp with the exit.

Complete fresh zones determine occupancy, followed by fresh lot totals. If
neither is available, the gate estimate takes the larger of zero, today's
net movement and linked sessions still open within the query window. Missing
exits or older arrivals can affect this estimate. Partial bridge data alone
does not provide a current vehicle count.
