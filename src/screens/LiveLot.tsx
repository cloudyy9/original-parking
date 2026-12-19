import { useStore, useTraffic } from '../api/store';
import { hourlyTraffic, midnight } from '../api/parking';
import { Card, Empty, SectionTitle } from '../ui/primitives';

export function LiveLot() {
  const { lot, status, updatedAt } = useStore();
  return (
    <Card>
      <SectionTitle>Lot overview</SectionTitle>
      <p role="status" className="text-textMuted">
        {status}
      </p>
      {lot ? (
        <dl className="my-5 grid grid-cols-3 gap-2">
          {Object.entries({
            Available: lot.free,
            Occupied: lot.occupied,
            Capacity: lot.capacity,
          }).map(([label, count]) => (
            <div key={label} className="rounded-lg bg-surfaceRaised p-3">
              <dt className="text-caption text-textMuted">{label}</dt>
              <dd className="text-2xl font-semibold tabular">{count}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Empty>Lot totals unavailable</Empty>
      )}
      {updatedAt && (
        <p className="text-caption text-textMuted">
          Last reading ·{' '}
          {new Date(updatedAt).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })} MYT
        </p>
      )}
    </Card>
  );
}

export function Peaks() {
  const { now } = useStore();
  const { events, message, partial } = useTraffic();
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
