import { useEffect, useState } from 'react';
import { useStore, useFeed } from '../api/store';
import { Card, SectionTitle } from '../ui/primitives';

type Model = { rates: number[][]; flags: number[][]; bounds: number[][] };
const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const ids = ['A','B','C','D'];
const clock = (h:number) => String(h).padStart(2,'0') + ':00';
const control = 'rounded-lg border border-border bg-surfaceRaised px-3 py-2 text-sm';

export function ParkingForecast() {
  const { zones, now, report, bench, board } = useStore();
  const local = new Date(now + 8*3600000);
  const [model,setModel] = useState<Model>();
  const [failed,setFailed] = useState(false);
  const [manual,setManual] = useState(false);
  const [counts,setCounts] = useState([18,17,18,18]);
  const [day,setDay] = useState(5);
  const [hour,setHour] = useState(15);
  useEffect(()=>{
    const abort = new AbortController();
    fetch('/campus-model.json',{signal:abort.signal}).then(r=>r.json()).then((m:Model)=>{
      if ([m.bounds,m.flags,m.rates].some(a=>a.length!==105) ||
        m.rates.some(r=>r.length!==121) || m.flags.some(r=>r.length!==121)) throw Error();
      setModel(m);
    }).catch(()=>{if(!abort.signal.aborted)setFailed(true);});
    return ()=>abort.abort();
  },[]);
  if (bench && import.meta.env.VITE_BENCH_FIREBASE === 'true' && !manual) {
    return <SavedForecast now={now} online={!!board} explore={()=>setManual(true)} />;
  }
  const readings = ids.map(id=>zones?.get(id));
  const ready = readings.every(z=>z?.capacity===30 && Number.isInteger(z.occupied));
  const scenario = manual || !ready;
  const values = scenario ? counts : readings.map(z=>z!.occupied);
  const n = values.reduce((a,b)=>a+b,0);
  const d = scenario ? day : (local.getUTCDay()+6)%7;
  const h = scenario ? hour : local.getUTCHours();
  const i = d*15+h-8;
  const limits = model?.bounds[i];
  const message = failed ? 'Forecast unavailable. Reload to retry.' : !model ? 'Loading model…' :
    h<8 || h>22 ? 'Forecast start hours are 08:00–22:00 MYT.' :
    !limits || n<limits[0] || n>limits[1] ? 'Outside the occupancy range observed for this hour.' : '';
  const rate = !message && model ? model.rates[i][n]/100 : 0;
  const warning = !message && model?.flags[i][n]===1;
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <SectionTitle>Will parking be full next hour?</SectionTitle>
      <span className="rounded-full bg-surfaceRaised px-3 py-1 text-caption font-semibold">KKTTF · 120 bays · Experimental</span>
    </div>
    <p className="my-2 text-caption text-textMuted">Site-wide estimate based on external data. Campus accuracy is unverified.</p>
    <div className="flex flex-wrap items-center gap-2 text-caption">
      <strong>{scenario ? ready ? 'Manual scenario' : 'Example scenario · No dashboard readings' : report ? 'Demo snapshot' : 'Dashboard readings'}</strong>
      {scenario ? <>
        <select className={control} aria-label="Forecast day" value={d} onChange={e=>{setDay(+e.target.value);setManual(true);}}>
          {days.map((label,j)=><option key={label} value={j}>{label}</option>)}
        </select>
        <select className={control} aria-label="Forecast start hour" value={h} onChange={e=>{setHour(+e.target.value);setManual(true);}}>
          {Array.from({length:15},(_,j)=><option key={j} value={8+j}>{clock(8+j)}</option>)}
        </select>
      </> : <span>{days[d]} · {clock(h)} MYT hour</span>}
      {(ready || (bench && manual)) && <button className={control} onClick={()=>{
        if(!manual){setCounts(values);setDay(d);setHour(h>=8&&h<=22?h:15);}
        setManual(!manual);
      }}>{manual?'Use dashboard':'Try a scenario'}</button>}
    </div>
    <div className="my-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
      {values.map((v,j)=><label key={j} className="rounded-lg border border-border p-3 text-caption">
        Zone {ids[j]} · {v}/30 occupied
        {scenario && <input type="range" className="block w-full" min={0} max={30} value={v}
          aria-label={'Zone '+ids[j]+' occupied'} onChange={e=>{setManual(true);setCounts(values.map((x,k)=>j===k?+e.target.value:x));}}/>}
      </label>)}
    </div>
    <div className="rounded-lg bg-surfaceRaised p-4" aria-live="polite">
      <div className="text-caption">{n}/120 occupied · {120-n} free · {(100*n/120).toFixed(1)}% occupied</div>
      {message ? <p>{message}</p> : <>
        <strong className="my-1 block text-xl">{clock(h+1)} · {warning?'Full predicted':'Not full predicted'}</strong>
        <p>Estimated occupancy {rate.toFixed(1)}% · About {120-Math.round(120*rate/100)} bays free</p>
        <p className="mt-1 text-caption text-textMuted">The alert predicts full capacity at the next hourly reading. The count is a separate average estimate.</p>
      </>}
    </div>
  </Card>;
}


function SavedForecast({now,online,explore}:{now:number;online:boolean;explore:()=>void}) {
  const target=(Math.floor(now/3600000)+1)*3600000;
  const feed=useFeed('ai_forecast/hardware_test/kkttf-pfi2/'+target);
  const r=feed?.value as {targetAt:number;observedAt:number;counts:Record<string,number>;status:string;full:boolean;predictedFree:number;source:string}|null;
  const fmt=(t:number)=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit'});
  const valid=r && r.source==='esp32-bridge' && r.targetAt===target && r.observedAt>=target-3600000 &&
    r.observedAt<target && ids.every(id=>Number.isInteger(r.counts?.[id]) && r.counts[id]>=0 && r.counts[id]<=30);
  return <Card>
    <SectionTitle>Hourly forecast · {fmt(target)} MYT</SectionTitle>
    <p className="mb-3 text-caption text-textMuted">KKTTF · 120 bays · Experimental forecast · {online?'ESP32 reporting':'ESP32 offline'}</p>
    <div role="status" className="rounded-lg bg-surfaceRaised p-4">
      {feed?.error ? 'Firebase forecast read failed.' : !feed ? 'Connecting to Firebase…' :
       !r ? 'Waiting for a fresh four-zone reading and hourly sync.' :
       !valid ? 'Invalid hourly record.' : <>
        <p className="text-caption">Captured {fmt(r.observedAt)} MYT · Occupied {ids.map(id=>id+' '+r.counts[id]+'/30').join(' · ')}</p>
        {r.status==='forecast' && Number.isInteger(r.predictedFree) && r.predictedFree>=0 && r.predictedFree<=120 && typeof r.full==='boolean' ?
          <strong className="mt-2 block text-xl">{r.full?'Full predicted':'Not full predicted'} · About {r.predictedFree} free</strong> :
          r.status==='overnight' ? 'Forecast start hours are 08:00–22:00 MYT.' :
          'No estimate for this occupancy range.'}
       </>}
    </div>
    <p className="my-2 text-caption text-textMuted">First fresh reading each hour. The full alert and estimated count come from separate models. Campus accuracy is unknown.</p>
    <button className={control} onClick={explore}>Explore a separate scenario</button>
  </Card>;
}
