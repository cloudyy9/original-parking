import { DAY, hour, midnight } from './parking.ts';
import { dayKey } from './site.ts';
import { monday, windowLabel } from './turnover.ts';
import type { ParkingEvent } from './types';

export type Period = 'Daily' | 'Weekly' | 'Monthly';
export function range(date: number, period: Period) {
  const day = midnight(date);
  if (period === 'Daily') return [day, day + DAY];
  if (period === 'Weekly') return [monday(day), monday(day) + 7 * DAY];
  const month = Date.parse(dayKey(day).slice(0, 7) + '-01T00:00:00+08:00');
  return [month, Date.parse(dayKey(month + 32 * DAY).slice(0, 7) + '-01T00:00:00+08:00')];
}

export function trafficRows(
  events: ParkingEvent[],
  start: number,
  end: number,
  now: number,
  period: Period,
) {
  const step = period === 'Daily' ? 3600000 : DAY;
  const rows = Array.from({ length: (end - start) / step }, (_, i) => {
    const ts = start + i * step;
    return {
      ts,
      label: period === 'Daily' ? windowLabel(hour(ts)) : dayKey(ts),
      entries: 0,
      exits: 0,
    };
  });
  for (const event of events) {
    if (event.ts < start || event.ts >= end || event.ts > now) continue;
    rows[Math.floor((event.ts - start) / step)][event.direction === 'in' ? 'entries' : 'exits']++;
  }
  return rows.filter((row) => row.ts <= now);
}

export function csv(rows: (string | number)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((cell) => {
            if (typeof cell === 'number') return String(cell);
            const safe = /^\s*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}
export function download(name: string, rows: (string | number)[][]) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }));
  link.download = name + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const timeMY = (ms?: number) =>
  ms ? new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false }) : '—';

type Signal = { blocked?: boolean; online?: boolean; updatedAt?: number };
type Telemetry = {
  source?: string;
  updatedAt?: number;
  online?: boolean;
  esp32?: Signal;
  gates?: Record<string, { entry?: Signal; exit?: Signal }>;
};
function timestamp(value: unknown, now: number) {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= now + 5000
    ? value
    : undefined;
}
function signal(row: Signal | undefined, now: number, parent?: number) {
  const ts = timestamp(row?.updatedAt ?? parent, now);
  if (!row) return 'No telemetry';
  if (row.blocked && ts && now - ts < 20000) return 'Beam held';
  if (typeof row.online !== 'boolean' && !timestamp(row.updatedAt, now)) return 'No telemetry';
  if (row.online === false) return 'Offline';
  if (!ts) return 'No telemetry';
  if (now - ts >= 20000) return 'Heartbeat overdue';
  return 'Online';
}
export function diagnostics(
  raw: unknown,
  now: number,
  connected: boolean,
  bridge?: { lastSeen: number; online: boolean; gates?: unknown } | null,
) {
  const lot = raw as Telemetry | null;
  const device = lot?.esp32 ?? (lot?.source === 'esp32' ? lot : undefined);
  const useBridge =
    !!bridge?.lastSeen &&
    ((bridge.online && now - bridge.lastSeen < 20000) ||
      !device ||
      bridge.lastSeen > (device.updatedAt ?? lot?.updatedAt ?? 0));
  const heartbeat = useBridge
    ? bridge?.lastSeen
    : (device?.updatedAt ?? (device ? lot?.updatedAt : undefined));
  const board = useBridge
    ? signal({ updatedAt: heartbeat, online: bridge?.online }, now)
    : connected
      ? signal(device, now, heartbeat)
      : 'Unknown';
  const gates = useBridge
    ? (bridge?.gates as Telemetry['gates'])
    : connected
      ? lot?.gates
      : undefined;
  const readings = ['main', 'A', 'B', 'C', 'D'].map((id) => {
    const gate = gates?.[id];
    const check = (direction: 'entry' | 'exit') =>
      signal(gate?.[direction], now, useBridge ? heartbeat : lot?.updatedAt);
    return {
      id,
      label: id === 'main' ? 'Main gate' : 'Zone ' + id,
      entry: check('entry'),
      exit: check('exit'),
    };
  });
  const alerts: string[] = [];
  if (board === 'Offline' || board === 'Heartbeat overdue') alerts.push('ESP32 · ' + board);
  for (const r of readings)
    for (const dir of ['entry', 'exit'] as const) {
      if (r[dir] === 'Beam held' || r[dir] === 'Offline' || r[dir] === 'Heartbeat overdue')
        alerts.push(r.label + ' ' + dir + ' · ' + r[dir]);
    }
  return {
    board,
    heartbeat: timestamp(heartbeat, now),
    readings,
    alerts,
    lotStamp: timestamp(lot?.updatedAt, now),
  };
}

// zoneId may describe a vehicle destination. Only gateId identifies the physical counter.
export function counter(event: ParkingEvent) {
  const id = (event.gateId ?? event.gate).trim().toUpperCase();
  const zone = /^(?:ZONE[ _-]?)?([ABCD])(?:[ _-](?:IN|OUT|ENTRY|EXIT))?$/.exec(id);
  if (zone) return zone[1];
  if (!event.gateId || /^MAIN(?:[ _-]GATE)?$/.test(id)) return 'main';
  return 'other';
}
