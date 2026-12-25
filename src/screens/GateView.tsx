import { ParkingForecast } from './ParkingForecast';
import { useState } from 'react';
import plan from '../assets/kkttf-plan.jpeg';
import { useStore, useTraffic } from '../api/store';
import { DAY, hour, hourlyTraffic, midnight, zoneIds, zoneNames } from '../api/parking';
import { TrafficHistogram } from '../ui/Histogram';
import { Card, Empty, SectionTitle, cx } from '../ui/primitives';

const dateLabel = new Intl.DateTimeFormat('en-MY', {
  timeZone: 'Asia/Kuala_Lumpur',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function ZoneMap() {
  const { zones, status } = useStore();
  const [failed, setFailed] = useState(false);
  return (
    <Card>
      <SectionTitle>Campus Parking Zone Map — KKTTF (PFI 2)</SectionTitle>
      <p className="mb-4 text-caption text-textMuted" role="status">
        {status}
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-lg bg-surfaceRaised lg:col-span-2">
          {failed ? (
            <div className="p-5 text-center">
              <p role="status">Parking plan unavailable. Check your connection.</p>
              <button className="mt-3 text-primary" onClick={() => setFailed(false)}>
                Retry plan
              </button>
            </div>
          ) : (
            <a href={plan} target="_blank" rel="noreferrer" title="Open full parking plan">
              <img
                className="max-h-[65vh] w-full object-contain"
                src={plan}
                alt="Kolej Kediaman Tuanku Fauziah Parking Zone Allocation Plan"
                onError={() => setFailed(true)}
              />
            </a>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {zoneIds.map((id) => {
            const z = zones?.get(id);
            return (
              <section
                key={id}
                className="flex flex-col justify-center rounded-lg border border-border p-4"
              >
                <h3 className="font-semibold">
                  Zone {id} · {zoneNames[id]}
                </h3>
                {z ? (
                  <>
                    <p className={cx('mt-2 tabular', z.free ? 'text-success' : 'text-danger')}>
                      {z.free} of {z.capacity} available
                    </p>
                    <p className="text-caption text-textMuted">{z.occupied} occupied</p>
                    <div className="mt-2 h-1.5 rounded-full bg-surfaceRaised">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: (z.occupied / z.capacity) * 100 + '%' }}
                      />
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-caption text-textMuted">Availability unknown</p>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

function Traffic() {
  const { now } = useStore();
  const today = midnight(now);
  const [selected, select] = useState<number>();
  const start = selected ?? today;
  const { events, message, partial } = useTraffic(start,undefined,true);
  return (
    <Card>
      <SectionTitle>Entries and exits — {dateLabel.format(start)}</SectionTitle>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-2" aria-label="Gate history dates">
        {Array.from({ length: 14 }, (_, i) => {
          const day = today - DAY * i;
          return (
            <button
              key={day}
              aria-pressed={day === start}
              className={cx(
                'shrink-0 rounded-md px-3 py-2 text-caption',
                day === start ? 'bg-primary/15 text-primary' : 'bg-surfaceRaised text-textMuted',
              )}
              onClick={() => select(i ? day : undefined)}
            >
              {i ? dateLabel.format(day) : 'Today'}
            </button>
          );
        })}
      </div>
      {partial && <p className="text-warn">Partial totals · recent ESP32 events only</p>}
      {message ? (
        <div role="status">
          <Empty>{message}</Empty>
        </div>
      ) : (
        <TrafficHistogram
          key={start}
          buckets={hourlyTraffic(events, start)}
          height={240}
          nowHour={start === today ? hour(now) : undefined}
        />
      )}
      <p className="mt-3 text-caption text-textMuted">
        Malaysia time (UTC+8)
        {start === today && !message ? ' · The line marks the current hour.' : ''}
      </p>
    </Card>
  );
}

export function GateView() {
  return (
    <div className="space-y-5">
      <ZoneMap />
      <ParkingForecast />
      <Traffic />
    </div>
  );
}
