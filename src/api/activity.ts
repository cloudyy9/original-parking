import { useSyncExternalStore } from 'react';

type Item = {
  at: number;
  actor: string;
  action: string;
  result: string;
  category: 'System' | 'Admin';
};
const key = 'parking.activity.v1';
const listeners = new Set<() => void>();
function read(): Item[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(value))
      return value
        .filter(
          (r) =>
            r &&
            Number.isFinite(r.at) &&
            ['System', 'Admin'].includes(r.category) &&
            [r.actor, r.action, r.result].every((s) => typeof s === 'string'),
        )
        .slice(0, 500);
  } catch {
    /* Storage may be blocked. */
  }
  return [];
}
let items = read();
export let volatile = false;
function update() {
  listeners.forEach((fn) => fn());
}
window.addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) {
    items = read();
    update();
  }
});
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useActivity() {
  return useSyncExternalStore(subscribe, () => items);
}
export function log(
  actor: string,
  action: string,
  result: string,
  category: Item['category'] = 'Admin',
) {
  items = [{ at: Date.now(), actor, action, result, category }, ...items].slice(0, 500);
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    volatile = true;
  }
  update();
}

export function audited(actor: string, action: string, request: Promise<void>) {
  log(actor, action, 'Requested');
  return request.then(
    () => log(actor, action, 'Saved'),
    () => log(actor, action, 'Failed'),
  );
}
