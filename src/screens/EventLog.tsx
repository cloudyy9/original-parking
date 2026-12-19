import { useMemo, useState } from 'react';
import { useTraffic } from '../api/store';
import { Card, Empty, cx, inputClass } from '../ui/primitives';

type Filter = 'all' | 'in' | 'out' | 'anomaly';

function formatSensorLocation(raw: string) {
  if (raw.startsWith('GATE')) return 'MAIN-GATE';
  return raw;
}

export function EventLog() {
  const { events, message, partial } = useTraffic();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');

  const anomalies = useMemo(() => {
    const set = new Set<string>();
    // Same-second duplicates = tailgating: two cars, one counted event.
    const bySecond = new Map<number, string[]>();
    for (const e of events) {
      const k = Math.floor(e.ts / 1000);
      bySecond.set(k, [...(bySecond.get(k) ?? []), e.id]);
    }
    for (const ids of bySecond.values()) if (ids.length > 1) ids.forEach((id) => set.add(id));
    return set;
  }, [events]);

  const rows = useMemo(() => {
    return events
      .filter((e) => (filter === 'all' ? true : filter === 'anomaly' ? anomalies.has(e.id) : e.direction === filter))
      .filter((e) => {
        if (!q) return true;
        const term = q.toLowerCase();
        const loc = formatSensorLocation(e.gate).toLowerCase();
        return loc.includes(term) || e.gate.toLowerCase().includes(term) || e.id.toLowerCase().includes(term);
      })
      .slice(0, 120);
  }, [events, filter, q, anomalies]);

  if (message) return <Empty>{message}</Empty>;
  return (
    <div className="space-y-4 lg:space-y-6">
      {partial && <p className="text-warn">Recent ESP32 events only</p>}
      <Card padded={false}>
        <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex gap-1 rounded-md bg-surfaceRaised p-1">
            {(
              [
                ['all', `All ${events.length}`],
                ['in', 'Entry'],
                ['out', 'Exit'],
                ['anomaly', `Anomalies ${anomalies.size}`],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={cx(
                  'rounded px-3 py-1.5 text-caption transition-colors',
                  filter === id ? 'bg-surface text-text' : 'text-textMuted hover:text-text'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            className={cx(inputClass, 'sm:ml-auto sm:max-w-[260px]')}
            placeholder="Filter by zone, gate or event id…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr className="border-b border-border text-left">
                {['Time', 'Dir', 'Location / Gate', 'Source', 'Event id', ''].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 text-label font-medium text-textFaint first:pl-6 last:pr-6">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const anom = anomalies.has(e.id);
                return (
                  <tr
                    key={e.id}
                    className={cx(
                      'border-b border-border/60 last:border-0',
                      anom ? 'bg-dangerDim/40' : 'hover:bg-surfaceRaised/50'
                    )}
                    style={{ height: 48 }}
                  >
                    <td className="tabular whitespace-nowrap px-4 pl-6 text-body text-textMuted">
                      {new Date(e.ts).toLocaleString([], {
                        timeZone: 'Asia/Kuala_Lumpur', day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="px-4">
                      <span
                        className={cx(
                          'rounded px-2 py-0.5 text-caption font-medium',
                          e.direction === 'in' ? 'bg-info/15 text-info' : 'bg-surfaceRaised text-textMuted'
                        )}
                      >
                        {e.direction === 'in' ? 'IN' : 'OUT'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 text-caption text-textMuted">
                      {formatSensorLocation(e.gate)}
                    </td>
                    <td className="px-4 text-caption text-textFaint">{e.source}</td>
                    <td className="tabular whitespace-nowrap px-4 text-caption text-textFaint">{e.id}</td>
                    <td className="whitespace-nowrap px-4 pr-6">
                      {anom && (
                        <span className="text-caption text-danger" title="Duplicate within one second">
                          ⚠ anomaly
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty>No events match this filter.</Empty>}
        <div className="border-t border-border px-6 py-3 text-caption text-textFaint">
          Showing {rows.length} of {events.length} events today. Anomalies are
          flagged automatically — duplicates within one second.
        </div>
      </Card>
    </div>
  );
}
