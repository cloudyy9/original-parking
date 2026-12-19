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
