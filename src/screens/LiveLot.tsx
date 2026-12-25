import { ParkingForecast } from './ParkingForecast';
import { counter } from '../api/operations';
import { useMemo } from 'react';
import { useStore, useTraffic } from '../api/store';
import { DAY, hourlyTraffic, midnight, zoneIds, zoneNames } from '../api/parking';
import { duration, groups, monday, summarize, windowLabel } from '../api/turnover';
import { Card, Empty, SectionTitle, cx } from '../ui/primitives';

const stamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function Metric({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value?: number | string;
  hint: string;
  accent: string;
}) {
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-caption text-textMuted">
        <span className={cx('h-2 w-2 rounded-full', accent)} />
        {label}
      </div>
      <strong className="tabular text-xl font-semibold xl:text-2xl">{value ?? '—'}</strong>
      <div className="text-caption text-textMuted">{hint}</div>
    </Card>
  );
}

export function LiveLot() {
  const { now, lot, zones, stamps, status, report } = useStore();
  const today = midnight(now);
  const { events, message, partial, ready, summary } = useTraffic(
    monday(now) - 7 * DAY,
    today + DAY,
  );
  const computed = useMemo(() => {
    const result = summarize(
      events.filter((e) => counter(e) === 'main'),
      now,
    );
    // A vehicle may cross multiple counters during a single visit.
    for (const e of events) {
      const location = counter(e);
      const id = location === 'main' ? e.zone : location;
      if (id && e.ts <= now && e.ts > (result.latest.get(id)?.ts ?? 0)) result.latest.set(id, e);
    }
    return result;
  }, [events, now]);
  const stats = summary ? { ...computed, weekly: summary.weekly } : computed;
  const available = ready || partial;
  const count = (n: number) => (available ? n : undefined);
  const { peak, longest } = stats;
  const breakdown = zoneIds.map((id) => id + ' ' + (zones?.get(id)?.free ?? '—')).join('  ·  ');
  const coverage = partial ? 'Recent events only' : ready ? 'Since 00:00 MYT' : 'Awaiting records';
  const inside =
    lot?.occupied ??
    (ready && !partial && (stats.entries + stats.exits || stats.open) ? stats.inside : undefined);
  const maximum = Math.max(1, ...stats.weekly.map((w) => (w ? w.entries + w.exits : 0)));
  const rows = [
    ['Total entries', count(stats.entries), coverage],
    ['Total exits', count(stats.exits), coverage],
    [
      'Average dwell',
      duration(stats.average),
      stats.closed
        ? stats.closed + ' matched stays'
        : available
          ? 'No matched stays'
          : 'Awaiting records',
    ],
    [
      'Longest closed session',
      duration(longest?.ms),
      longest
        ? [longest.zone && 'Zone ' + longest.zone, longest.session].filter(Boolean).join(' · ') ||
          'Closed today'
        : available
          ? 'No matched stays'
          : 'Awaiting records',
    ],
    [
      'Total cars currently inside',
      inside,
      lot
        ? report
          ? 'Zone snapshot'
          : 'Live sensor total'
        : inside !== undefined
          ? 'Gate estimate · ' + stats.open + ' linked open'
          : 'Awaiting readings',
    ],
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-textMuted">
        <span>KKTTF / PFI 2 · Malaysia time</span>
        <span role="status">{status}</span>
      </div>
      {(message || partial) && (
        <p
          className="rounded-lg border border-border bg-surfaceRaised px-4 py-3 text-caption"
          role="status"
        >
          {partial
            ? 'Partial traffic history · only recent ESP32 events are available for today.'
            : ready
              ? 'No gate records in the selected period.'
              : message}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Free right now" value={lot?.free} hint={breakdown} accent="bg-success" />
        <Metric
          label="Entries today"
          value={count(stats.entries)}
          hint={coverage}
          accent="bg-info"
        />
        <Metric label="Exits today" value={count(stats.exits)} hint={coverage} accent="bg-danger" />
        <Metric
          label="Busiest hour"
          value={peak && windowLabel(peak.hour)}
          hint={
            peak
              ? peak.entries + ' in · ' + peak.exits + ' out'
              : available
                ? 'No traffic today'
                : 'Awaiting records'
          }
          accent="bg-warn"
        />
      </div>
      <ParkingForecast />
      <Card>
        <SectionTitle>Latest parking activity by zone</SectionTitle>
        {zoneIds.map((id, i) => {
          const event = stats.latest.get(id),
            z = zones?.get(id),
            reading = stamps?.get(id);
          const gate = event && (!reading || event.ts >= reading);
          const ts = gate ? event.ts : reading;
          return (
            <div
              key={id}
              className="grid items-center gap-2 border-t border-border py-4 sm:grid-cols-3"
            >
              <div className="flex items-center gap-3">
                <span
                  className={cx(
                    'h-7 w-1 rounded-full',
                    ['bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-teal-500'][i],
                  )}
                />
                <span className="font-semibold">
                  Zone {id} · {zoneNames[id]}
                </span>
              </div>
              <div>
                <div>
                  {gate
                    ? event.direction === 'in'
                      ? 'Entry'
                      : 'Exit'
                    : reading
                      ? 'Occupancy update'
                      : available
                        ? 'No recent activity'
                        : 'Activity unavailable'}
                </div>
                {gate && event.bayId && (
                  <p className="text-caption">
                    {event.bayId} · {event.status}
                  </p>
                )}
                {ts && (
                  <time
                    className="tabular text-caption text-textMuted"
                    dateTime={new Date(ts).toISOString()}
                  >
                    {stamp.format(ts)} MYT
                  </time>
                )}
              </div>
              <div className="sm:text-right">
                <span className={cx('text-caption', z ? 'text-success' : 'text-textMuted')}>
                  {z
                    ? (report ? 'Snapshot · ' : 'Online · ') + z.free + ' free'
                    : 'No live sensor reading'}
                </span>
                {z && (
                  <div className="text-caption text-textMuted">
                    {z.occupied} of {z.capacity} occupied
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle>Turnover today</SectionTitle>
          <dl>
            {rows.map(([label, value, note]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-3 border-t border-border py-3"
              >
                <dt className="text-body">{label}</dt>
                <dd className="min-w-0 text-right">
                  <strong className="tabular">{value ?? '—'}</strong>
                  <div className="break-all text-caption text-textMuted">{note}</div>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <SectionTitle>Peak windows this week</SectionTitle>
          <p className="mb-4 text-caption text-textMuted">
            {summary
              ? 'Supplied weekly averages · entries and exits'
              : 'Entries and exits combined by hour since Monday.'}
          </p>
          {groups.map((group, i) => {
            const p = stats.weekly[i];
            const volume = p ? p.entries + p.exits : 0;

            return (
              <div key={group} className="border-t border-border py-4">
                <div className="flex flex-wrap justify-between gap-2 text-caption">
                  <strong>{group}</strong>
                  {p ? (
                    <span className="tabular">
                      {windowLabel(p.hour)} ·{' '}
                      {summary ? p.entries + ' in · ' + p.exits + ' out' : volume + ' movements'}
                    </span>
                  ) : (
                    <span className="text-textMuted">
                      {available ? 'Insufficient data' : 'Awaiting records'}
                    </span>
                  )}
                </div>
                {p && (
                  <div className="mt-3 h-1.5 rounded-full bg-surfaceRaised">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: (volume / maximum) * 100 + '%' }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      </div>
    </div>
  );
}

export function Peaks() {
  const { now } = useStore();
  const { events, message, partial } = useTraffic(undefined, undefined, true);
  const ranked = hourlyTraffic(events, midnight(now))
    .filter((b) => b.entries + b.exits > 0)
    .sort((a, b) => b.entries + b.exits - a.entries - a.exits);
  return (
    <Card>
      <SectionTitle>Today's busiest hours · Malaysia time</SectionTitle>
      {partial && <p className="text-warn">Recent ESP32 events only</p>}
      {message ? (
        <Empty>{message}</Empty>
      ) : (
        ranked.map((b) => (
          <div key={b.hour} className="flex justify-between border-b border-border py-3 tabular">
            <span>{String(b.hour).padStart(2, '0')}:00</span>
            <span>
              {b.entries} entries · {b.exits} exits
            </span>
          </div>
        ))
      )}
    </Card>
  );
}
