import {hourlyWriter} from './hourly.mjs';
const saveHourly=hourlyWriter();
import { databaseURL, siteKey } from '../src/api/site.ts';

process.env.VITE_BENCH_FIREBASE = 'true';
await import('./bench.mjs');
const source = 'http://' + (process.env.BRIDGE_HOST && process.env.BRIDGE_HOST !== '0.0.0.0' ? process.env.BRIDGE_HOST : '127.0.0.1') + ':' + (process.env.BRIDGE_PORT || 8090) + '/api/state';
const target = databaseURL + '/gate_events/hardware_test/' + siteKey + '.json';
console.log('Firebase bench enabled. Waiting for a fresh ESP32 reading.');
let last = 0;
async function publish() {
  try {
    const res = await fetch(source, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw Error('Bridge HTTP ' + res.status);
    const state = await res.json();
    if (!state.online || state.lastSeen <= last || state.lot !== siteKey ||
        state.zones?.length !== 4 || !state.zones.every((z,i) =>
          z.id === 'ABCD'[i] && z.capacity === 30 && Number.isInteger(z.occupied) &&
          z.occupied >= 0 && z.occupied <= z.capacity)) return;
    const result = await fetch(target + '?print=silent', {
      method: 'PUT', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(state), redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw Error('Firebase HTTP ' + result.status);
    last = state.lastSeen;
    void saveHourly(state);
    console.log('[Firebase] synced', new Date(last).toISOString(), state.free, 'free');
  } catch (error) {
    console.warn('[Firebase bench]', error.message);
  } finally {
    setTimeout(publish, 1500);
  }
}
await publish();
