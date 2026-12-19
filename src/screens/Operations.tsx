import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/roles';
import { useFeed, useStore } from '../api/store';
import { dayKey, dayPath } from '../api/site';
import { DAY, readEvents } from '../api/parking';
import { counter, download, range, timeMY, trafficRows, type Period } from '../api/operations';
import { log, useActivity, volatile } from '../api/activity';
import { Button, Card, Empty, SectionTitle, cx, inputClass } from '../ui/primitives';

function Tabs<T extends string>({
  options,
  value,
  select,
  label,
}: {
  options: readonly T[];
  value: T;
  select: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-1 rounded-md border border-border bg-surfaceRaised p-1"
    >
      {options.map((item) => (
        <button
          type="button"
          key={item}
          onClick={() => select(item)}
          aria-pressed={value === item}
          className={cx(
            'min-h-10 flex-1 whitespace-nowrap rounded-sm px-3 text-caption font-medium',
            value === item ? 'bg-surface text-primary shadow-sm' : 'text-textMuted hover:text-text',
          )}
        >
          {item}
        </button>
      ))}
    </div>
  );
}

function connectionLabel(connected: boolean, waiting: boolean, error?: boolean) {
  return error ? 'Read failed' : connected ? 'Connected' : waiting ? 'Connecting…' : 'Offline';
}

export function SystemActivity() {
  const { connected, waiting, readError, health } = useStore();
  const previous = useRef<Record<string, string>>({});
  const states: Record<string, string> = {
    Firebase: connectionLabel(connected, waiting, readError),
    ESP32: health.board,
  };
  for (const r of health.readings) {
    states[r.label + ' entry'] = r.entry;
    states[r.label + ' exit'] = r.exit;
  }
  useEffect(() => {
    for (const [name, value] of Object.entries(states)) {
      const old = previous.current[name];
      if (old !== value && (old || !['Unknown', 'No telemetry', 'Connecting…'].includes(value))) {
        log('Monitor', name, old ? old + ' → ' + value : value, 'System');
      }
    }
    previous.current = states;
  });
  return null;
}

export function Alerts({ open }: { open?: () => void }) {
  const { health, connected, waiting, readError } = useStore();
  const alerts = [...health.alerts];
  if (readError) alerts.unshift('Firebase parking read failed');
  else if (!connected && !waiting) alerts.unshift('Firebase disconnected');
  if (!alerts.length) return null;
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/40 bg-warn/10 px-4 py-3 text-caption text-warn"
    >
      <div>
        <strong>Connection alert</strong> · {alerts.join(' · ')}
      </div>
      {open && (
        <button className="font-semibold underline" onClick={open}>
          Check status
        </button>
      )}
    </div>
  );
}

function Status() {
  const { health, connected, waiting, readError, lastSync } = useStore();
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-3">
        {[
          ['ESP32 controller', health.board, 'Last heartbeat · ' + timeMY(health.heartbeat)],
          [
            'Firebase',
            connectionLabel(connected, waiting, readError),
            'Last lot update · ' + timeMY(health.lotStamp),
          ],
          ['Last successful sync', timeMY(lastSync), 'Parking data received by this browser'],
        ].map(([title, value, note]) => (
          <Card key={title}>
            <p className="text-caption text-textMuted">{title}</p>
            <p className="my-2 text-h3 tabular">{value}</p>
            <p className="text-caption text-textMuted">{note}</p>
          </Card>
        ))}
      </div>
      <Card>
        <SectionTitle>Gate connections</SectionTitle>
        <div className="grid grid-cols-3 gap-2 pb-2 text-label text-textMuted">
          <span>Location</span>
          <span>Entrance</span>
          <span>Exit</span>
        </div>
        {health.readings.map((r) => (
          <div
            className="grid grid-cols-3 items-center gap-2 border-t border-border py-4 text-caption"
            key={r.id}
          >
            <strong>{r.label}</strong>
            {(['entry', 'exit'] as const).map((key) => (
              <span
                key={key}
                className={cx(
                  'flex items-center gap-2',
                  r[key] === 'Online'
                    ? 'text-success'
                    : r[key] === 'Offline'
                      ? 'text-danger'
                      : r[key] === 'Heartbeat overdue'
                        ? 'text-warn'
                        : 'text-textMuted',
                )}
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-current" />
                {r[key]}
              </span>
            ))}
          </div>
        ))}
        <p className="mt-3 text-caption text-textMuted">
          No telemetry means the controller has not supplied a status. Heartbeats expire after 20
          seconds. A quiet gate alone never triggers an alert.
        </p>
      </Card>
    </>
  );
}

function Reports() {
  const { account } = useAuth();
  const { now, connected, bench, board } = useStore();
  const [period, setPeriod] = useState<Period>('Daily');
  const [gate, setGate] = useState('main');
  const [date, setDate] = useState('');
  const [snapshot, setSnapshot] = useState(false);
  const selected = date || dayKey(now);
  const [start, end] = range(Date.parse(selected + 'T00:00:00+08:00'), period);
  const feed = useFeed('gate_events', start, end);
  const saved = useFeed(dayPath(selected));
  const report = saved?.value as {
    gate_events?: unknown;
    updatedAt?: number;
    provenance?: string;
  } | null;
  const hasReport =
    period === 'Daily' && typeof report?.provenance === 'string' && !!report.gate_events;
  const archived = !bench && snapshot && hasReport;
  const raw = archived ? report.gate_events : feed?.value;
  const source = bench ? 'ESP32 bench buffer' : archived ? 'Daily snapshot' : 'Gate records';
  const records = useMemo(() => readEvents(raw, start, end), [raw, start, end]);
  const rows = trafficRows(
    (bench ? (board?.events ?? []) : records).filter((e) => counter(e) === gate),
    start,
    end,
    archived ? (report.updatedAt ?? now) : now,
    period,
  );
  const totals = rows.reduce((a, r) => ({ ins: a.ins + r.entries, outs: a.outs + r.exits }), {
    ins: 0,
    outs: 0,
  });
  const peak = rows.reduce<(typeof rows)[number] | undefined>(
    (a, b) => (!a || a.entries + a.exits < b.entries + b.exits ? b : a),
    undefined,
  );
  const message = bench
    ? !board
      ? 'Waiting for ESP32.'
      : !totals.ins && !totals.outs
        ? 'No buffered events for this counter and period.'
        : ''
    : !connected
      ? 'Offline · reconnect to load a report.'
      : feed?.error && !archived
        ? 'Unable to read gate records.'
        : !feed && !archived
          ? 'Loading report…'
          : start > now
            ? 'This period has not started.'
            : !totals.ins && !totals.outs
              ? 'No gate movements recorded for this period.'
              : '';
  const location = gate === 'main' ? 'Main gate' : 'Zone ' + gate;
  const label = dayKey(start) + (period === 'Daily' ? '' : ' – ' + dayKey(end - DAY));
  function exportCsv() {
    download('KKTTF-' + gate + '-' + period + '-' + dayKey(start) + (archived ? '-snapshot' : ''), [
      [
        'Site',
        'Location',
        'Source',
        'From MYT',
        'To MYT',
        period === 'Daily' ? 'Hour MYT' : 'Date MYT',
        'Entries',
        'Exits',
        'Net movement',
      ],
      ...rows.map((r) => [
        'KKTTF (PFI 2)',
        location,
        source,
        dayKey(start),
        dayKey(end - DAY),
        r.label,
        r.entries,
        r.exits,
        r.entries - r.exits,
      ]),
    ]);
    log(
      account.id,
      period + ' CSV · ' + location + ' · ' + label + ' · ' + source,
      'Download requested',
    );
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Report period"
          options={['Daily', 'Weekly', 'Monthly'] as const}
          value={period}
          select={(v) => {
            setPeriod(v);
            setSnapshot(false);
          }}
        />
        <label className="flex min-w-0 items-center gap-2 text-caption">
          Date
          <input
            className={inputClass}
            type="date"
            max={dayKey(now)}
            value={selected}
            onChange={(e) => {
              setDate(e.target.value);
              setSnapshot(false);
            }}
          />
        </label>
        <label className="flex min-w-0 items-center gap-2 text-caption">
          Counter
          <select className={inputClass} value={gate} onChange={(e) => setGate(e.target.value)}>
            <option value="main">Main gate</option>
            {['A', 'B', 'C', 'D'].map((id) => (
              <option value={id} key={id}>
                Zone {id}
              </option>
            ))}
          </select>
        </label>
        <Button variant="primary" onClick={exportCsv} disabled={!!message}>
          Export CSV
        </Button>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {location} · {label}
        </h3>
        {!bench && hasReport && (
          <Button size="sm" onClick={() => setSnapshot(!snapshot)}>
            {archived ? 'Show gate records' : 'View daily snapshot'}
          </Button>
        )}
      </div>
      <p className="my-3 text-caption text-textMuted">
        {bench
          ? 'Partial · ESP32 bench buffer only'
          : archived
            ? 'Saved daily snapshot · excluded from live totals'
            : 'Firebase gate events · excludes saved snapshots'}{' '}
        · {end > now && !archived ? 'Period in progress' : 'Malaysia time'}
      </p>
      {message ? (
        <Empty>{message}</Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[
              ['Entries', totals.ins],
              ['Exits', totals.outs],
              ['Net movement', totals.ins - totals.outs],
              ['Busiest ' + (period === 'Daily' ? 'hour' : 'day'), peak?.label],
            ].map(([key, value]) => (
              <div key={key} className="rounded-md bg-surfaceRaised p-3">
                <p className="text-caption text-textMuted">{key}</p>
                <strong className="tabular">{value}</strong>
              </div>
            ))}
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-caption tabular">
              <thead className="text-textMuted">
                <tr>
                  {[period === 'Daily' ? 'Hour' : 'Date', 'Entries', 'Exits', 'Total'].map((h) => (
                    <th key={h} className="py-3 pr-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.ts}
                    className={cx(
                      'border-t border-border',
                      peak === r && 'bg-primary/10 text-primary',
                    )}
                  >
                    <td className="whitespace-nowrap py-2 pr-2">{r.label}</td>
                    <td>{r.entries}</td>
                    <td>{r.exits}</td>
                    <td>{r.entries + r.exits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-caption text-textMuted">
            Records without a counter identifier default to the main gate. Zero records cannot
            confirm uninterrupted sensor coverage.
          </p>
        </>
      )}
    </Card>
  );
}

function Activity() {
  const items = useActivity();
  const { account } = useAuth();
  const [filter, setFilter] = useState<'All' | 'Admin' | 'System'>('All');
  const [search, setSearch] = useState('');
  const rows = items.filter(
    (r) =>
      (filter === 'All' || r.category === filter) &&
      [r.action, r.actor, r.result].join(' ').toLowerCase().includes(search.toLowerCase().trim()),
  );
  function exportLog() {
    download('KKTTF-activity-' + dayKey(Date.now()), [
      ['Time MYT', 'Category', 'Account ID', 'Action', 'Result'],
      ...rows.map((r) => [timeMY(r.at), r.category, r.actor, r.action, r.result]),
    ]);
    log(account.id, 'Activity CSV · ' + filter, 'Download requested');
  }
  return (
    <Card>
      <SectionTitle>System activity and admin audit</SectionTitle>
      <p className="mb-4 text-caption text-textMuted">
        {volatile
          ? 'Storage unavailable · current session only.'
          : 'Last 500 records on this browser.'}{' '}
        System changes are recorded while the app is open. Times are in MYT.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          options={['All', 'Admin', 'System'] as const}
          value={filter}
          select={setFilter}
          label="Activity category"
        />
        <input
          aria-label="Search activity"
          placeholder="Search activity"
          className={cx(inputClass, 'min-w-0 flex-1 basis-40')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button disabled={!rows.length} onClick={exportLog}>
          Export CSV
        </Button>
      </div>
      {rows.length ? (
        <ul className="mt-4">
          {rows.map((r, i) => (
            <li
              key={i}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3 text-caption"
            >
              <div className="min-w-0 break-words">
                <strong>{r.action}</strong>
                <p className="text-textMuted">
                  {timeMY(r.at)} · {r.category} · {r.actor}
                </p>
              </div>
              <span className={r.result === 'Failed' ? 'text-danger' : 'text-textMuted'}>
                {r.result}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No matching activity.</Empty>
      )}
    </Card>
  );
}

export function Operations() {
  const [view, setView] = useState<'Status' | 'Reports' | 'Audit log'>('Status');
  return (
    <div className="space-y-4">
      <Alerts />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-h2">KKTTF · PFI 2</h2>
        <Tabs
          options={['Status', 'Reports', 'Audit log'] as const}
          value={view}
          select={setView}
          label="Admin tools"
        />
      </div>
      {view === 'Status' ? <Status /> : view === 'Reports' ? <Reports /> : <Activity />}
    </div>
  );
}
