import type { ParkingEvent } from './types';

export const DAY = 86_400_000;
const offset = 8 * 3600_000; // Malaysia has no daylight saving changes.
export const midnight = (ts: number) => Math.floor((ts + offset) / DAY) * DAY - offset;
export const hour = (ts: number) => Math.floor((ts - midnight(ts)) / 3600_000);
export const zoneNames = { A: 'Front Lot', B: 'West Lot', C: 'Rear Lot', D: 'East Lot' };
export const zoneIds = Object.keys(zoneNames) as (keyof typeof zoneNames)[];

function counts(row: Record<string, unknown>) {
  const { capacity, occupied } = row;
  if (
    typeof capacity !== 'number' ||
    typeof occupied !== 'number' ||
    !Number.isSafeInteger(capacity) ||
    !Number.isSafeInteger(occupied) ||
    capacity <= 0 ||
    occupied < 0 ||
    occupied > capacity
  )
    return;
  return { capacity, occupied, free: capacity - occupied };
}

function measured(row: Record<string, unknown>) {
  return row.source == null || row.source === 'sensor' || row.source === 'esp32';
}

export function readLot(raw: unknown, now: number) {
  if (!raw || typeof raw !== 'object') return;
  const row = raw as Record<string, unknown>;
  if (!measured(row)) return;
  const ts = row.updatedAt;
  if (typeof ts !== 'number' || !Number.isSafeInteger(ts) || ts <= 0 || ts > now + 5000) return;
  const stamps = new Map<string, number>();
  const zones = new Map<string, NonNullable<ReturnType<typeof counts>>>();
  if (row.zones && typeof row.zones === 'object') {
    for (const [key, value] of Object.entries(row.zones)) {
      if (!value || typeof value !== 'object' || !measured(value)) continue;
      const id = value.id ?? key;
      const reading = counts(value);
      const stamp = value.updatedAt ?? ts;
      if (
        reading &&
        typeof stamp === 'number' &&
        stamp <= now + 5000 &&
        now - stamp < 20000 &&
        value.online !== false &&
        zoneIds.includes(id)
      ) {
        zones.set(id, reading);
        stamps.set(id, stamp);
      }
    }
  }
  let lot = counts(row);
  if (zones.size === zoneIds.length) {
    const all = [...zones.values()];
    lot = counts({
      capacity: all.reduce((a, z) => a + z.capacity, 0),
      occupied: all.reduce((a, z) => a + z.occupied, 0),
    });
  }
  if (!lot && !zones.size && !row.zones) return;
  return { lot, zones, stamps, ts, stale: now - ts >= 20000 || row.online === false };
}

export function readEvents(raw: unknown, start: number, end = start + DAY): ParkingEvent[] {
  if (!raw || typeof raw !== 'object') return [];
  const events: ParkingEvent[] = [];
  for (const [id, row] of Object.entries(raw)) {
    if (
      !row ||
      !measured(row) ||
      !Number.isSafeInteger(row.timestamp) ||
      row.timestamp < start ||
      row.timestamp >= end ||
      !['entry', 'exit'].includes(row.type)
    )
      continue;
    events.push({
      id,
      ts: row.timestamp,
      direction: row.type === 'entry' ? 'in' : 'out',
      gate: typeof row.gate === 'string' ? row.gate : '—',
      gateId: typeof row.gateId === 'string' ? row.gateId : undefined,
      zone: zoneIds.includes(row.zone ?? row.zoneId) ? (row.zone ?? row.zoneId) : undefined,
      sessionId: typeof row.sessionId === 'string' ? row.sessionId.trim() : undefined,
      entryTimestamp: Number.isSafeInteger(row.entryTimestamp) ? row.entryTimestamp : undefined,
      bayId: typeof row.bayId === 'string' ? row.bayId : undefined,
      status: typeof row.status === 'string' ? row.status : undefined,
      source: 'sensor',
    });
  }
  return events.sort((a, b) => b.ts - a.ts);
}

export function hourlyTraffic(events: ParkingEvent[], start: number) {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, entries: 0, exits: 0 }));
  for (const event of events) {
    if (event.ts < start || event.ts >= start + DAY) continue;
    buckets[hour(event.ts)][event.direction === 'in' ? 'entries' : 'exits']++;
  }
  return buckets;
}
