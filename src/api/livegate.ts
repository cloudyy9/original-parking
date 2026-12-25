import { databaseURL, siteKey } from './site';
import type { ParkingEvent } from './types';

export interface BridgeZone {
  id: string;
  occupied: number;
  capacity: number;
}

export interface BridgeState {
  ok: boolean;
  online: boolean;
  lot: string;
  capacity: number;
  occupied: number;
  free: number;
  zones: BridgeZone[];
  gates?: unknown;
  events: ParkingEvent[];
  lastSeen: number;
  ageMs: number | null;
  uptimeMs: number;
  eventCount: number;
}

/** Refuse to hang the UI on a wedged bridge. */
const TIMEOUT_MS = 2500;

export async function fetchBridgeState(): Promise<BridgeState | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const remote = import.meta.env.MODE === 'bridge' && import.meta.env.VITE_BENCH_FIREBASE === 'true';
    const url = remote ? databaseURL + '/gate_events/hardware_test/' + siteKey + '.json' : '/api/state';
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as BridgeState;
    if (!data || data.ok !== true || !Array.isArray(data.zones) || (!remote && !Array.isArray(data.events))) return null;
    if (remote) {
      // Firebase omits empty arrays and empty objects.
      data.events ??= [];
      if (!Array.isArray(data.events) || data.lot !== siteKey) return null;
      data.ageMs = Date.now() - data.lastSeen;
      data.online = isBoardOnline(data);
    }
    return data;
  } catch {
    // Bridge down, port closed, aborted — all the same to the caller.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * True when the board has genuinely reported recently. The bridge computes
 * this, but re-checking here means a stale cached response cannot be mistaken
 * for a live board.
 */
export function isBoardOnline(state: BridgeState | null): boolean {
  if (!state || !state.online || !Number.isSafeInteger(state.lastSeen) || state.lastSeen > Date.now() + 5000) return false;
  return Date.now() - state.lastSeen < 20_000;
}
