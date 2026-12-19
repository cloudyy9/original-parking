import type { ParkingEvent } from './types';
import { DAY, hour, midnight } from './parking.ts';

export const groups = ['Mon–Thu', 'Friday', 'Saturday', 'Sunday'];
export function monday(now: number) {
  const day = midnight(now);
  return day - ((new Date(day + DAY / 2).getUTCDay() + 6) % 7) * DAY;
}

type Window = { hour: number; entries: number; exits: number };
function record(hours: Map<number, Window>, event: ParkingEvent) {
  const h = hour(event.ts);
  const bucket = hours.get(h) ?? { hour: h, entries: 0, exits: 0 };
  bucket[event.direction === 'in' ? 'entries' : 'exits']++;
  hours.set(h, bucket);
}
function peak(hours: Map<number, Window>) {
  return [...hours.values()].sort(
    (a, b) => b.entries + b.exits - a.entries - a.exits || a.hour - b.hour,
  )[0] as Window | undefined;
}
export function windowLabel(h: number) {
  const label = (n: number) => String(n % 24).padStart(2, '0') + ':00';
  return label(h) + '–' + label(h + 1);
}
export function duration(ms?: number) {
  if (ms === undefined) return '—';
  if (ms < 60000) return '<1m';
  const mins = Math.round(ms / 60000);
  return mins < 60 ? mins + 'm' : Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
}

export function summarize(events: ParkingEvent[], now: number) {
  const today = midnight(now),
    week = monday(now);
  const weekly = groups.map(() => new Map<number, Window>());
  const hours = new Map<number, Window>();
  const latest = new Map<string, ParkingEvent>();
  const open = new Map<string, ParkingEvent>();
  const completed = new Set<string>();
  let entries = 0,
    exits = 0,
    total = 0,
    closed = 0;
  let longest: { ms: number; zone?: string; session?: string } | undefined;
  for (const e of [...events].sort((a, b) => a.ts - b.ts)) {
    if (e.ts > now) break;
    if (e.zone) latest.set(e.zone, e);
    if (e.ts >= week) {
      const day = Math.floor((e.ts - week) / DAY);
      record(weekly[Math.max(0, day - 3)], e);
    }
    if (e.ts >= today) {
      record(hours, e);
      if (e.direction === 'in') entries++;
      else exits++;
    }
    const key = e.sessionId;
    if (key && completed.has(key)) continue;
    if (e.direction === 'in') {
      if (key && !open.has(key)) open.set(key, e);
      continue;
    }
    const entry = key ? open.get(key) : undefined;
    if (key) {
      open.delete(key);
      completed.add(key);
    }
    const start = entry?.ts ?? e.entryTimestamp;
    if (e.ts < today || !start || start <= 0 || start >= e.ts) continue;
    const ms = e.ts - start;
    closed++;
    total += ms;
    if (!longest || ms > longest.ms) longest = { ms, zone: e.zone ?? entry?.zone, session: key };
  }
  return {
    entries,
    exits,
    latest,
    peak: peak(hours),
    weekly: weekly.map(peak),
    closed,
    average: closed ? total / closed : undefined,
    longest,
    inside: Math.max(0, entries - exits, open.size),
    open: open.size,
  };
}
