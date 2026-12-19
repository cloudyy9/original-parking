import assert from 'node:assert/strict';
import { databaseURL, dayPath, projectId } from '../src/api/site.ts';
import { hourlyTraffic, readEvents, readLot, zoneNames, zoneIds } from '../src/api/parking.ts';
import { summarize, windowLabel } from '../src/api/turnover.ts';

const date = '2026-12-19';
const start = Date.parse(date + 'T00:00:00+08:00');
const at = (minute: number) => start + minute * 60000;
const counts = [
  [1, 2],
  [0, 1],
  [0, 0],
  [0, 0],
  [1, 1],
  [2, 1],
  [4, 3],
  [10, 5],
  [14, 4],
  [9, 4],
  [7, 5],
  [6, 5],
  [6, 7],
  [7, 7],
  [7, 6],
  [6, 5],
];
const zones = Object.fromEntries(
  zoneIds.map((id) => {
    const occupied = id === 'B' ? 17 : 18;
    return [id, { name: zoneNames[id], capacity: 30, occupied, free: 30 - occupied }];
  }),
);
const hourly = Object.fromEntries(
  counts.map(([entries, exits], h) => [String(h).padStart(2, '0') + ':00', { entries, exits }]),
);
const gate_events: Record<string, Record<string, unknown>> = {};
const remaining = counts.map((c) => c.slice());
function add(
  id: string,
  minute: number,
  type: 'entry' | 'exit',
  extra: Record<string, unknown> = {},
) {
  const slot = remaining[Math.floor(minute / 60)];
  assert.ok(--slot[type === 'entry' ? 0 : 1] >= 0);
  gate_events[id] = { type, timestamp: at(minute), gate: 'KKTTF (PFI 2)', ...extra };
}
const sessions = Object.fromEntries(
  [315, 90, 95, 100, 115, 130, 145, 178].map((dwellMinutes, i) => {
    const minute = [370, 432, 459, 482, 509, 545, 619, 699][i];
    const zoneId = zoneIds[i % 4],
      sessionId = 'stay-' + (i + 1);
    add(sessionId + '-in', minute, 'entry', { zoneId, sessionId });
    add(sessionId + '-out', minute + dwellMinutes, 'exit', { zoneId, sessionId });
    return [
      sessionId,
      { entryAt: at(minute), exitAt: at(minute + dwellMinutes), zoneId, dwellMinutes },
    ];
  }),
);
const activity = Object.fromEntries(
  zoneIds.map((zoneId, i) => {
    const minute = 952 + i * 2;
    const type = i % 2 ? 'exit' : 'entry';
    const item = {
      zoneId,
      bayId: ['A-14', 'B-07', 'C-22', 'D-03'][i],
      eventType: type.toUpperCase(),
      timestamp: at(minute),
      status: type === 'entry' ? 'occupied' : 'free',
    };
    add('latest-' + zoneId, minute, type, item);
    return [zoneId, item];
  }),
);
// Reserve the matched stays and latest events before filling the remaining hourly slots.
remaining.forEach(([ins, outs], h) => {
  const n = ins + outs;
  for (let j = 0; j < n; j++) {
    const type = Math.floor(((j + 1) * ins) / n) > Math.floor((j * ins) / n) ? 'entry' : 'exit';
    add(
      'movement-' + h + '-' + j,
      h * 60 + Math.floor(((j + 1) * (h === 15 ? 50 : 60)) / (n + 1)) + 0.5,
      type,
    );
  }
});
const weekly = [
  { hour: 8, entries: 18, exits: 6 },
  { hour: 12, entries: 12, exits: 15 },
  { hour: 8, entries: 14, exits: 4 },
  { hour: 19, entries: 11, exits: 7 },
].map((p, i) => ({
  ...p,
  group: ['Mon–Thu', 'Friday', 'Saturday', 'Sunday'][i],
  window: windowLabel(p.hour),
}));
const payload = {
  date,
  site: 'KKTTF (PFI 2)',
  timeZone: 'Asia/Kuala_Lumpur',
  provenance: 'Seeded daily snapshot',
  updatedAt: at(959),
  openingOccupied: 47,
  capacity: 120,
  occupied: 71,
  free: 49,
  zones,
  hourly,
  activity,
  sessions,
  weekly,
  gate_events,
};

function verify(value: typeof payload) {
  assert.deepEqual(value, payload);
  const records = readEvents(value.gate_events, start);
  const stats = summarize(records, value.updatedAt);
  const lot = readLot(value, value.updatedAt)?.lot;
  assert.deepEqual(lot, { capacity: 120, occupied: 71, free: 49 });
  assert.deepEqual(
    hourlyTraffic(records, start)
      .slice(0, 16)
      .map((b) => [b.entries, b.exits]),
    counts,
  );
  assert.deepEqual(
    [
      stats.entries,
      stats.exits,
      stats.closed,
      stats.average! / 60000,
      stats.longest!.ms / 60000,
      stats.longest!.zone,
    ],
    [80, 56, 8, 146, 315, 'A'],
  );
  assert.deepEqual(stats.peak, { hour: 8, entries: 14, exits: 4 });
  for (const id of zoneIds) assert.equal(stats.latest.get(id)?.ts, value.activity[id].timestamp);
  let inside = value.openingOccupied;
  for (const e of records.reverse()) {
    inside += e.direction === 'in' ? 1 : -1;
    assert.ok(inside >= 0 && inside <= lot.capacity);
  }
  assert.equal(inside, lot.occupied);
  console.log({
    free: lot.free,
    entries: stats.entries,
    exits: stats.exits,
    peak: windowLabel(stats.peak.hour),
    inside,
    closed: stats.closed,
    meanMinutes: stats.average! / 60000,
  });
}
const url = databaseURL + '/' + dayPath(date) + '.json';
async function get() {
  const res = await fetch(url, {
    headers: { 'X-Firebase-ETag': 'true' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error('Firebase read failed ' + res.status);
  return { data: await res.json(), etag: res.headers.get('etag') };
}
verify(payload);
console.log(projectId, dayPath(date));
if (process.argv.includes('--apply') || process.argv.includes('--verify')) {
  const current = await get();
  if (current.data === null && process.argv.includes('--apply')) {
    assert.ok(current.etag);
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': current.etag },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!res.ok) throw Error('Conditional create failed ' + res.status);
    console.log('Created daily snapshot');
  } else console.log('Read only. No data changed.');
  verify((await get()).data);
  console.log('Verified Firebase readback');
} else console.log('Dry run. Pass --apply to create or --verify to check Firebase.');
