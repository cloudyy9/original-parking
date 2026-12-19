import test from 'node:test';
import assert from 'node:assert/strict';
import { readLot, readEvents, hourlyTraffic, midnight, DAY, hour } from '../src/api/parking.ts';

const start = Date.parse('2026-12-18T16:00:00Z');
test('midnight and hour boundaries use Malaysia time', () => {
  assert.equal(midnight(start), start);
  assert.equal(midnight(start - 1), start - DAY);
  assert.equal(hour(start - 1), 23);
});
test('range excludes next day, invalid readings and non-sensor events', () => {
  const record = { type: 'entry', timestamp: start };
  const events = readEvents(
    {
      a: record,
      b: { ...record, type: 'exit', timestamp: start + DAY - 1 },
      c: { ...record, timestamp: start + DAY },
      d: { ...record, source: 'demo' },
      e: { type: 'entry' },
      f: { ...record, type: 'invalid' },
      g: { ...record, source: 'manual' },
    },
    start,
  );
  assert.deepEqual(
    events.map((e) => e.id),
    ['b', 'a'],
  );
  const buckets = hourlyTraffic(events, start);
  assert.equal(buckets[0].entries, 1);
  assert.equal(buckets[23].exits, 1);
  assert.deepEqual(readEvents(null, start), []);
});
test('no synthetic zone allocation, missing and stale readings stay unknown', () => {
  const row = { capacity: 9, occupied: 3, updatedAt: start };
  assert.equal(readLot(row, start).zones.size, 0);
  assert.equal(readLot(row, start).lot.free, 6);
  assert.equal(readLot(row, start + 20000).stale, true);
  assert.equal(readLot({ ...row, occupied: -1 }, start), undefined);
  assert.equal(readLot({ ...row, source: 'demo' }, start), undefined);
  assert.equal(readLot(null, start), undefined);
  const partial = readLot(
    {
      zones: { A: row, B: { ...row, online: false }, C: { ...row, updatedAt: start - 21000 } },
      updatedAt: start,
    },
    start,
  );
  assert.equal(partial.zones.size, 1);
  assert.equal(partial.lot, undefined);
});
test('all four sensor rows sum correctly including full and empty zones', () => {
  const zones = ['A', 'B', 'C', 'D'].map((id, occupied) => ({ id, occupied, capacity: 3 }));
  const result = readLot({ zones, updatedAt: start }, start);
  assert.deepEqual(result.lot, { capacity: 12, occupied: 6, free: 6 });
  assert.equal(result.zones.get('D').free, 0);
  assert.equal(result.zones.get('A').free, 3);
});

import { summarize, monday, duration, windowLabel } from '../src/api/turnover.ts';
const hourMs = 3600000;
const event = (ts, direction = 'in', sessionId, zone = 'B') => ({ ts, direction, sessionId, zone });
test('overnight and explicit stays count on their closing date without guessing unmatched exits', () => {
  const result = summarize(
    [
      event(start - hourMs, 'in', 'first'),
      event(start + hourMs, 'out', 'first'),
      { ...event(start + 2 * hourMs, 'out'), entryTimestamp: start + hourMs },
      event(start + 3 * hourMs, 'out'),
      event(start + 4 * hourMs, 'in', 'active'),
      event(start + 7 * hourMs),
    ],
    start + 5 * hourMs,
  );
  assert.equal(result.entries, 1);
  assert.equal(result.exits, 3);
  assert.equal(result.closed, 2);
  assert.equal(duration(result.average), '1h 30m');
  assert.equal(result.longest.session, 'first');
  assert.equal(result.inside, 1);
  assert.equal(result.latest.get('B').sessionId, 'active');
});
test('weekly peaks combine Mon–Thu by hour and reset at midnight Monday', () => {
  const mon = monday(start);
  assert.equal(mon, start - 5 * DAY);
  const records = [
    event(mon - 1),
    event(mon + hourMs),
    event(mon + DAY + hourMs, 'out'),
    event(mon + DAY * 4),
    event(start),
    event(start + DAY + 23 * hourMs),
  ];
  const report = summarize(records, mon + 7 * DAY - 1);
  assert.deepEqual(
    report.weekly.map((w) => w.entries + w.exits),
    [2, 1, 1, 1],
  );
  assert.equal(windowLabel(report.peak.hour), '23:00–00:00');
  assert.deepEqual(summarize(records, mon + 7 * DAY).weekly, [
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
test('unlinked events never produce dwell and unmatched exits cannot give negative occupancy', () => {
  const report = summarize(
    [event(start), event(start + 1, 'out'), event(start + 2, 'out')],
    start + 10,
  );
  assert.equal(report.inside, 0);
  assert.equal(duration(report.average), '—');
  assert.equal(report.longest, undefined);
  assert.equal(summarize([], start).peak, undefined);
});
test('live zone totals take priority over mismatched lot summaries', () => {
  const zones = ['A', 'B', 'C', 'D'].map((id) => ({ id, capacity: 5, occupied: 2 }));
  const data = readLot({ zones, capacity: 99, occupied: 42, updatedAt: start }, start);
  assert.equal(data.lot.free, 12);
  assert.equal(data.stamps.get('C'), start);
});

import { range, trafficRows, diagnostics, csv, counter } from '../src/api/operations.ts';
test('MYT reporting boundaries include leap days and Monday through Sunday', () => {
  const first = Date.parse('2024-02-01T00:00:00+08:00');
  assert.deepEqual(range(first + 20 * DAY, 'Monthly'), [first, first + 29 * DAY]);
  assert.deepEqual(range(start, 'Weekly'), [start - 5 * DAY, start + 2 * DAY]);
  const [a, b] = range(start, 'Daily');
  const rows = trafficRows(
    [event(a - 1), event(a), event(a + 3600000, 'out'), event(b)],
    a,
    b,
    a + 7200000,
    'Daily',
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => [r.entries, r.exits]),
    [
      [1, 0],
      [0, 1],
      [0, 0],
    ],
  );
});
test('main gate does not count movements at the zone counter twice', () => {
  assert.equal(counter({ gate: 'Main Gate', zone: 'A' }), 'main');
  assert.equal(counter({ gateId: 'A', gate: 'GATE-IN-01' }), 'A');
  assert.equal(counter({ gate: 'Zone B' }), 'B');
});
test('unknown status, quiet gates, explicit offline and expired heartbeats stay distinct', () => {
  const lot = {
    updatedAt: start,
    source: 'esp32',
    gates: { main: { entry: { online: true } }, A: { exit: { online: false } } },
  };
  assert.equal(diagnostics({ updatedAt: start }, start, true).board, 'No telemetry');
  const live = diagnostics(lot, start, true);
  assert.equal(live.board, 'Online');
  assert.deepEqual(live.alerts, ['Zone A exit · Offline']);
  assert.equal(live.readings[0].exit, 'No telemetry');
  assert.equal(diagnostics(lot, start + 20000, true).board, 'Heartbeat overdue');
  assert.equal(diagnostics(lot, start + 20000, false).board, 'Unknown');
  assert.equal(diagnostics(lot, start, false, { online: true, lastSeen: start }).board, 'Online');
});
test('CSV quotes multiline values and prevents spreadsheet formula execution', () => {
  const output = csv([['a,b', 'a"b', 'x\ny', '=1+1', -3]]);
  assert.ok(output.includes('"a,b","a""b","x\ny"'));
  assert.ok(output.includes("'=1+1"));
  assert.ok(output.endsWith(',-3\r\n'));
});
