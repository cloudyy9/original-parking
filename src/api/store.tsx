import { audited } from './activity';
import { useAuth } from '../auth/roles';
import { diagnostics, counter } from './operations';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { endBefore, onValue, orderByChild, query, ref, startAt } from 'firebase/database';
import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';
import { databaseURL, projectId, dayPath, dayKey } from './site';

// Keep account management on its existing project. Parking uses an independent read-only client.
const db = getDatabase(initializeApp({ projectId, databaseURL }, 'parking'));
import {
  subscribeCalendarEvents,
  syncAddCalendarEvents,
  syncRemoveCalendarEvent,
  type CalendarEvent,
} from './calendar';
import { fetchBridgeState, isBoardOnline, type BridgeState } from './livegate';
import { DAY, midnight, readEvents, readLot } from './parking';

type Feed = { receivedAt?: number; key: string; value?: unknown; error?: boolean };
export function useFeed(path: string, start?: number, end?: number) {
  const key = path + ':' + start + ':' + end;
  const [feed, set] = useState<Feed>();
  useEffect(() => {
    const root = ref(db, path);
    const target =
      start === undefined
        ? root
        : query(root, orderByChild('timestamp'), startAt(start), endBefore(end ?? start + DAY));
    return onValue(
      target,
      (snap) => set({ key, value: snap.val(), receivedAt: Date.now() }),
      () =>
        set((old) => ({
          key,
          error: true,
          receivedAt: old?.key === key ? old.receivedAt : undefined,
        })),
    );
  }, [path, key, start, end]);
  return feed?.key === key ? feed : undefined;
}

type WindowSummary = { hour: number; entries: number; exits: number };
type Report = {
  updatedAt: number;
  provenance: string;
  gate_events: unknown;
  weekly: WindowSummary[];
};
function dailyReport(raw: unknown, now: number) {
  const report = raw as Report | null;
  if (
    !report ||
    typeof report.provenance !== 'string' ||
    !Number.isSafeInteger(report.updatedAt) ||
    report.updatedAt > now ||
    report.updatedAt < midnight(now) ||
    !Array.isArray(report.weekly) ||
    report.weekly.length !== 4 ||
    !report.weekly.every(
      (w) =>
        w &&
        [w.hour, w.entries, w.exits].every((n) => Number.isSafeInteger(n) && n >= 0) &&
        w.hour < 24,
    )
  )
    return;
  return report;
}

// A bench run must never merge table-top traffic with historical Firebase movements.
const bench = import.meta.env.MODE === 'bridge';
function useParking() {
  const [now, setNow] = useState(Date.now);
  const { account } = useAuth();
  const [boot] = useState(now);
  const [bridge, setBridge] = useState<BridgeState | null>(null);
  const connection = useFeed('.info/connected');
  const feed = useFeed('lot');
  const daily = useFeed(dayPath(dayKey(now)));
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  useEffect(() => subscribeCalendarEvents(setCalendar), []);
  function addCalendarEvents(incoming: Omit<CalendarEvent, 'id'>[]) {
    void audited(
      account.id,
      'Add calendar events · ' + incoming.length,
      syncAddCalendarEvents(incoming.map((e) => ({ ...e, id: crypto.randomUUID() }))),
    );
  }
  function removeCalendarEvent(id: string) {
    void audited(account.id, 'Remove calendar event · ' + id, syncRemoveCalendarEvent(id));
  }

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const state = await fetchBridgeState();
      if (stopped) return;
      setBridge((previous) => state ?? previous);
      timer = setTimeout(poll, 2000);
    }
    // Static hosting has no bridge route. Only poll when a proxy exists.
    if (bench || import.meta.env.VITE_BRIDGE_ENABLED === 'true') void poll();
    return () => {
      stopped = true;
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, []);

  const board = isBoardOnline(bridge) ? bridge : null;
  const connected = connection?.value === true;
  const health = diagnostics(bench ? undefined : feed?.value, now, connected, bridge);
  const lastSync = feed?.receivedAt;
  const waiting = !connected && now - boot < 5000;
  const data = readLot(
    board ? { zones: board.zones, updatedAt: board.lastSeen } : feed?.value,
    now,
  );
  const sensorStatus =
    !board && feed?.error
      ? 'Parking read failed'
      : !board && !connected
        ? waiting
          ? 'Connecting…'
          : 'Offline'
        : !board && !feed
          ? 'Loading parking…'
          : !data
            ? feed?.value == null
              ? 'No parking readings'
              : 'Invalid parking reading'
            : data.stale
              ? 'Stale sensor data'
              : !data.lot && !data.zones.size
                ? 'No current readings'
                : board
                  ? 'ESP32 · Live'
                  : 'Firebase · Live';
  const live = (board || connected) && data && !data.stale ? data : undefined;
  const report = !bench && connected && !live ? dailyReport(daily?.value, now) : undefined;
  const current =
    bench && !board ? undefined : (live ?? (report && readLot(report, report.updatedAt)));
  const status = bench
    ? board
      ? 'ESP32 · Bench'
      : 'Bench · Waiting for ESP32'
    : report
      ? report.provenance +
        ' · ' +
        new Date(report.updatedAt).toLocaleTimeString('en-GB', {
          timeZone: 'Asia/Kuala_Lumpur',
          hour: '2-digit',
          minute: '2-digit',
        }) +
        ' MYT'
      : sensorStatus;
  return {
    now,
    health,
    lastSync,
    readError: feed?.error,
    board,
    connected,
    waiting,
    status,
    bench,
    report,
    lot: current?.lot,
    zones: current?.zones,
    stamps: live?.stamps,
    updatedAt: current?.ts ?? data?.ts,
    calendar,
    addCalendarEvents,
    removeCalendarEvent,
  };
}

const Store = createContext<ReturnType<typeof useParking> | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const value = useParking();
  return <Store.Provider value={value}>{children}</Store.Provider>;
}
export function useStore() {
  const value = useContext(Store);
  if (!value) throw new Error('Missing StoreProvider');
  return value;
}

export function useTraffic(selected?: number, end?: number, mainOnly = false) {
  const { now, connected, waiting, board, report } = useStore();
  const start = selected ?? midnight(now);
  const feed = useFeed('gate_events', start, end);
  const records = useMemo(() => readEvents(feed?.value, start, end), [feed, start, end]);
  // Never add the bridge buffer to Firebase totals. A sensor can publish to both.
  const partial =
    board &&
    (end ?? start + DAY) > midnight(now) &&
    (bench || !connected || !records.some((e) => e.ts >= midnight(now)))
      ? board.events.filter((e) => e.ts >= midnight(now) && e.ts <= now && e.source === 'sensor')
      : [];
  const stream = bench
    ? partial
    : partial.length
      ? [...partial, ...(connected ? records.filter((e) => e.ts < midnight(now)) : [])]
      : connected
        ? records
        : [];
  const summary =
    connected &&
    feed &&
    !feed.error &&
    report &&
    start <= midnight(now) &&
    (end ?? start + DAY) > midnight(now) &&
    !stream.some((e) => e.ts >= midnight(now))
      ? report
      : undefined;
  const allEvents = summary
    ? readEvents(summary.gate_events, midnight(now)).map((e) => ({
        ...e,
        source: 'snapshot' as const,
      }))
    : stream;
  const events = mainOnly ? allEvents.filter((e) => counter(e) === 'main') : allEvents;
  const message = events.length
    ? ''
    : bench
      ? board
        ? 'No bench events for this day.'
        : 'Waiting for ESP32.'
      : feed?.error
        ? 'Unable to read gate records.'
        : !connected
          ? waiting
            ? 'Connecting…'
            : 'Offline · gate history unavailable.'
          : !feed
            ? 'Loading gate records…'
            : 'No sensor events recorded for this day.';
  return {
    events,
    summary,
    message,
    ready: bench ? !!board : Boolean(connected && feed && !feed.error),
    partial: bench ? !!board : partial.length > 0,
  };
}
