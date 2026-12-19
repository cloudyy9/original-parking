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

Parking reads use hostel-parking-f11f3 in src/api/site.ts. Accounts, calendar and notifications retain the existing project in src/api/firebase.ts.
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

## KKTTF dated report

Run `npm run seed:day` for an offline validation of 19 December 2026 MYT.
Use `npm run seed:day -- --apply` to create the report only if absent, or
`npm run seed:day -- --verify` for read-only comparison with Firebase.
The REST client requires permitted reads and writes. It does not change rules.
Conflicting existing records cause verification to fail without overwriting them.

The single conditional write targets
`/gate_events/by_day/kkttf-pfi2/2026-12-19`. This branch is outside the
lot record replaced by controllers. It has no top-level timestamp, so it
does not enter the indexed sensor query. The included 136 events already
contain the latest zone events and eight matched stays. The opening
occupancy is 47. The 15:00 bucket covers through 15:59 MYT.

LiveLot reads the dated report only on the matching Malaysia day, after
its cutoff, when no fresh lot or bridge reading is available. Current-day
sensor traffic takes priority over report events. Reports are labelled,
never added to sensor counts, and never used for availability alerts.
Weekly averages are supplied reference values, including Sunday.
