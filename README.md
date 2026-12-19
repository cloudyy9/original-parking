# Hostel Parking

[Integrated ESP32 tabletop test](docs/BENCH-TEST.md) · [Arduino sketch](firmware/KKTTF_Bench/KKTTF_Bench.ino)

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

## Admin tools

Sign in as Admin or open Profile → Demo switcher → Admin Siti. Choose
Admin tools in Administration (More on a phone). The demo identity is a
preview. The navigation check is not server authorization.

- **Status** reports the controller heartbeat, time of the last lot update
  and the time this browser received the Firebase lot snapshot in MYT.
  An old lot can be synchronized successfully. The browser receipt time
  does not certify that a device uploaded a new reading.
- **Reports** uses the selected Malaysia date, Monday–Sunday week or calendar
  month. Pick Main gate or a zone. Daily rows are hourly, longer periods
  show daily totals. CSV exports include source, location and date range.
  A saved daily snapshot can be selected separately. Unpersisted bridge
  traffic and snapshots never enter measured weekly or monthly totals.
- **Audit log** retains the last 500 system transitions, administrative
  requests and outcomes, and export requests in this browser origin.
  Filter or download CSV before clearing site data. The app must be open
  to observe transitions. History is local and editable. For production,
  record trusted server-side actions in restricted append-only storage.

### Gate telemetry

Use device diagnostics for the main gate and parking zone entrances and
exits. No per-bay sensors are required. In Firebase send a Unix millisecond
timestamp at `/lot/esp32/updatedAt` or send `/lot/source` as `esp32` with
`/lot/updatedAt`. Set `online` false for a confirmed outage. Supply
`/lot/gates/{location}/{direction}/online` as a boolean, where location is
`main`, `A`, `B`, `C` or `D` and direction is `entry` or `exit`. Send a
sibling `updatedAt` heartbeat, otherwise the lot timestamp applies. With
the local bridge, include the same `gates` object in each ingest packet.
Only report a channel as healthy when the device can verify that status.
Heartbeats expire after 20 seconds. Missing fields show no telemetry.
In-app alerts clear when current healthy readings return.

Set `gateId` on each gate event to the physical counter location. Legacy
events default to main unless their gate label identifies a zone. The
`zoneId` field may describe a destination, not the sensor. The main and
zone counters are never summed together. Store movements in Firebase
to retain them for reporting.

The management database uses `users/roles/actionGrants/calendar_edit` for
the `calendar.edit` permission because Firebase keys cannot contain periods.
The app maps the key on read and write. No rules or records are migrated
automatically.
