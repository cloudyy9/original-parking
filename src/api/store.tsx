import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { endBefore, onValue, orderByChild, query, ref, startAt } from 'firebase/database';
import { db } from './firebase';
import {
  subscribeCalendarEvents,
  syncAddCalendarEvents,
  syncRemoveCalendarEvent,
  type CalendarEvent,
} from './calendar';
import { fetchBridgeState, isBoardOnline, type BridgeState } from './livegate';
import { DAY, midnight, readEvents, readLot } from './parking';

type Feed = { key: string; value?: unknown; error?: boolean };
function useFeed(path: string, start?: number, end?: number) {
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
      (snap) => set({ key, value: snap.val() }),
      () => set({ key, error: true }),
    );
  }, [path, key, start, end]);
  return feed?.key === key ? feed : undefined;
}

function useParking() {
  const [now, setNow] = useState(Date.now);
  const [boot] = useState(now);
  const [bridge, setBridge] = useState<BridgeState | null>(null);
  const connection = useFeed('.info/connected');
  const feed = useFeed('lot');
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  useEffect(() => subscribeCalendarEvents(setCalendar), []);
  function addCalendarEvents(incoming: Omit<CalendarEvent, 'id'>[]) {
    void syncAddCalendarEvents(incoming.map((e) => ({ ...e, id: crypto.randomUUID() })));
  }
  function removeCalendarEvent(id: string) {
    void syncRemoveCalendarEvent(id);
  }

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const state = await fetchBridgeState();
      if (stopped) return;
      setBridge(state);
      timer = setTimeout(poll, 2000);
    }
    // Static hosting has no bridge route. Only poll when a proxy exists.
    if (import.meta.env.MODE === 'bridge' || import.meta.env.VITE_BRIDGE_ENABLED === 'true')
      void poll();
    return () => {
      stopped = true;
      clearInterval(tick);
      clearTimeout(timer);
    };
  }, []);

  const board = isBoardOnline(bridge) ? bridge : null;
  const connected = connection?.value === true;
  const waiting = !connected && now - boot < 5000;
  const data = readLot(
    board ? { zones: board.zones, updatedAt: board.lastSeen } : feed?.value,
    now,
  );
  const status =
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
  const current = (board || connected) && data && !data.stale ? data : undefined;
  return {
    now,
    board,
    connected,
    waiting,
    status,
    lot: current?.lot,
    zones: current?.zones,
    stamps: current?.stamps,
    updatedAt: data?.ts,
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

export function useTraffic(selected?: number, end?: number) {
  const { now, connected, waiting, board } = useStore();
  const start = selected ?? midnight(now);
  const feed = useFeed('gate_events', start, end);
  const records = useMemo(() => readEvents(feed?.value, start, end), [feed, start, end]);
  // Never add the bridge buffer to Firebase totals. A sensor can publish to both.
  const partial =
    board &&
    (end ?? start + DAY) > midnight(now) &&
    (!connected || !records.some((e) => e.ts >= midnight(now)))
      ? board.events.filter((e) => e.ts >= midnight(now) && e.ts <= now && e.source === 'sensor')
      : [];
  const events = partial.length
    ? [...partial, ...(connected ? records.filter((e) => e.ts < midnight(now)) : [])]
    : connected
      ? records
      : [];
  const message = events.length
    ? ''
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
    message,
    ready: Boolean(connected && feed && !feed.error),
    partial: partial.length > 0,
  };
}
