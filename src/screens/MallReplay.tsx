import { useEffect, useState } from 'react';
import { Card, SectionTitle } from '../ui/primitives';

type Forecast = {
  capacity: number;
  metrics: { model: string; test: { mae: number; rmse: number } };
  rows: [string, number, number, number][];
};

export function MallReplay() {
  const [data, setData] = useState<Forecast>();
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/parking-forecast.json', { signal: abort.signal, cache: 'no-cache' })
      .then(res => res.json())
      .then((m: Forecast) => {
        if (!m.rows?.length || !m.metrics?.test || m.capacity !== 2000 ||
          !m.rows.every(([time,...values]) => typeof time === 'string' && values.length === 3 &&
            values.every(v => Number.isInteger(v) && v >= 0 && v <= m.capacity)))
          throw Error('Invalid forecast');
        setIndex(Math.max(0,m.rows.findIndex(r => r[0].endsWith('15:00'))));
        setData(m);
      }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, []);
  const row = data?.rows[index];
  const change = (i:number) => {setIndex(i); setReveal(false);};
  const day = row?.[0].slice(0,10);
  const next = row && new Date(Date.parse(row[0].replace(' ','T')+':00Z')+3600000).toISOString().slice(0,16).replace('T',' ');
  const control = 'rounded-lg border border-border bg-surfaceRaised px-3 py-2 text-sm disabled:opacity-40';
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>Historical model evaluation</SectionTitle>
        <span className="rounded-full bg-surfaceRaised px-3 py-1 text-caption font-semibold">Historical replay · Mall dataset</span>
      </div>
      <p className="mt-2 text-caption text-textMuted">Explore 2,000 mall bays using recorded hourly data. This forecast is independent of KKTTF sensors and zone counts.</p>
      {data && row && next ? <>
        <div className="my-4 flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-caption">Recorded date
            <select className={control} value={day} onChange={e=>{
              const date = e.target.value;
              const exact = data.rows.findIndex(r=>r[0]===date+row[0].slice(10));
              change(exact>=0 ? exact : data.rows.findIndex(r=>r[0].startsWith(date)));
            }}>{Array.from(new Set(data.rows.map(r=>r[0].slice(0,10)))).map(d=><option key={d}>{d}</option>)}</select>
          </label>
          <label className="grid gap-1 text-caption">Start hour
            <select className={control} value={index} onChange={e=>change(Number(e.target.value))}>
              {data.rows.map(([time],i)=>time.slice(0,10)===day && <option key={time} value={i}>{time.slice(11)}</option>)}
            </select>
          </label>
          <button className={control} disabled={!index} onClick={()=>change(index-1)}>Previous hour</button>
          <button className={control} disabled={index===data.rows.length-1} onClick={()=>change(index+1)}>Next hour</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3" aria-live="polite">
          {['Recorded · '+row[0].slice(11),'Predicted · '+next.slice(11),'Actual · '+next.slice(11)].map((label,i)=>
            <div key={label} className="rounded-lg border border-border p-3">
              <div className="text-caption text-textMuted">{label}</div>
              {i===2 && !reveal ? <button className="mt-2 font-semibold text-primary" onClick={()=>setReveal(true)}>Show actual</button> :
                <strong className="mt-1 block tabular text-xl">{(data.capacity-Number(row[i+1])).toLocaleString('en')} free</strong>}
            </div>)}
        </div>
        <p className="mt-3 text-caption">Forecast for {next}{reveal && ' · Absolute error: '+Math.abs(row[2]-row[3])+' bays'}</p>
        <p className="mt-2 text-caption text-textMuted">{data.metrics.model} · {data.rows.length.toLocaleString('en')} test hours · Oct–Dec 2025 · Mean absolute error {data.metrics.test.mae.toFixed(2)} bays</p>
      </> : <p role="status">{failed ? 'Forecast unavailable. Reload to retry.' : 'Loading forecast…'}</p>}
    </Card>
  );
}
