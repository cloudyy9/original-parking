import { useEffect, useRef, useState } from 'react';
import { useStore, useFeed } from '../api/store';
import { Card, SectionTitle } from '../ui/primitives';

import {nextDay, type Model} from '../api/forecast';
const days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const ids = ['A','B','C','D'];
const clock = (h:number) => String(h).padStart(2,'0') + ':00';
const control = 'rounded-lg border border-border bg-surfaceRaised px-3 py-2 text-sm';

export function ParkingForecast() {
  const { zones, now, report, bench } = useStore();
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
  if (bench && !manual) {
    return <SavedForecast model={model} failed={failed} explore={()=>setManual(true)} />;
  }
  const readings = ids.map(id=>zones?.get(id));
  const ready = readings.every(z=>z?.capacity===30 && Number.isInteger(z.occupied));
  const scenario = manual || !ready;
  const values = scenario ? counts : readings.map(z=>z!.occupied);
  const n = values.reduce((a,b)=>a+b,0);
  const d = scenario ? day : (local.getUTCDay()+6)%7;
  const h = scenario ? hour : local.getUTCHours();
  const i = d*15+h-8;
  const limits = h>=8 && h<=22 ? model?.bounds[i] : undefined;
  const supported = limits && n>=limits[0] && n<=limits[1];
  const message = failed ? 'Forecast unavailable. Reload to retry.' : !model ? 'Loading model…' : '';
  const rate = supported && model ? model.rates[i][n]/100 : 100*n/120;
  const warning = supported && model ? model.flags[i][n]===1 : n===120;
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
          {Array.from({length:24},(_,j)=><option key={j} value={j}>{clock(j)}</option>)}
        </select>
      </> : <span>{days[d]} · {clock(h)} MYT hour</span>}
      {(ready || (bench && manual)) && <button className={control} onClick={()=>{
        if(!manual){setCounts(values);setDay(d);setHour(h);}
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
        <strong className="my-1 block text-xl">{clock((h+1)%24)} · {warning?'Full predicted':'Not full predicted'}</strong>
        <p>Estimated occupancy {rate.toFixed(1)}% · About {120-Math.round(120*rate/100)} bays free</p>
        <p className="mt-1 text-caption text-textMuted">{supported?'External model · Separate full alert and count estimates.':'Baseline · Assumes availability stays unchanged.'}</p>
      </>}
    </div>
    {model && <HourlyChart scenario points={Array.from({length:24},(_,start)=>{
      const idx=d*15+start-8;
      const bounds=start>=8 && start<=22 ? model.bounds[idx] : undefined;
      const useModel=bounds && n>=bounds[0] && n<=bounds[1];
      const time=clock((start+1)%24);
      return {label:time.slice(0,2),time:days[(d+Number(start===23))%7]+' '+time,
        predicted:useModel ? 120-Math.round(model.rates[idx][n]*120/10000) : 120-n,
        note:useModel?'External model':'Unchanged baseline'};
    })}/>}
  </Card>;
}


function SavedForecast({model,failed,explore}:{model?:Model;failed:boolean;explore:()=>void}) {
  const {now,board}=useStore();
  const target=(Math.floor(now/HOUR)+1)*HOUR;
  const feed=useFeed('ai_forecast/hostel_24h/kkttf-pfi2');
  const records=(feed?.value??{}) as Record<string,Reading>;
  const fmt=(t:number)=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit'});
  const zones=ids.map(id=>board?.zones.find(z=>z.id===id));
  const ready=board && board.zones.length===4 && now-board.lastSeen<20000 &&
    zones.every(z=>z?.capacity===30 && Number.isInteger(z.occupied) && z.occupied>=0 && z.occupied<=30);
  const occupied=ready ? zones.reduce((sum,z)=>sum+z!.occupied,0) : 0;
  const points=model && ready ? nextDay(occupied,now,model,records).map(r=>{
    const local=new Date(r.targetAt+8*HOUR).toISOString();
    return {label:local.slice(11,13),time:local.slice(0,10)+' '+local.slice(11,16),
      predicted:r.predictedFree,note:method(r),baseline:r.model==='persistence-v1'};
  }) : [];
  return <Card>
    <SectionTitle>Parking availability · Next 24 hours</SectionTitle>
    {ready && points.length ? <>
      <p className="my-2 text-caption text-textMuted">KKTTF · ESP32 at {fmt(board.lastSeen)} MYT · Occupied {zones.map(z=>z!.id+' '+z!.occupied+'/30').join(' · ')}</p>
      <div className="flex flex-wrap gap-6 rounded-lg bg-surfaceRaised p-4">
        <div>Free now<strong className="block text-xl">{120-occupied} / 120</strong></div>
        <div>Forecast at {fmt(target)}<strong className="block text-xl">{points[0].predicted} free</strong></div>
      </div>
      <HourlyChart future points={points}/>
      <p className="mb-3 text-caption text-textMuted">Each hour starts from the previous estimate. Later hours are less certain. Grey bars hold availability steady where data is limited.</p>
    </> : <p role="status">{failed?'Model unavailable. Reload to retry.':!model?'Loading model…':'Waiting for fresh ESP32 readings from all four zones.'}</p>}
    {feed?.error ? <p>Firebase history unavailable. Local patterns are excluded.</p> :
      feed && <details className="mb-3"><summary className="cursor-pointer">Compare past forecasts with ESP32 readings</summary>
        <HourlyChart points={historyPoints(records,target)}/></details>}
    <button className={control} onClick={explore}>Explore a separate scenario</button>
  </Card>;
}
type Point = { baseline?:boolean; label:string; time:string; predicted?:number; observed?:number; note?:string };
const HOUR=3600000;
function HourlyChart({points,scenario=false,future=false}:{future?:boolean;points:Point[];scenario?:boolean}){
  const scroll=useRef<HTMLDivElement>(null);
  const latest=points[points.length-1].time;
  useEffect(()=>{
    if(!future && !scenario && scroll.current)scroll.current.scrollLeft=scroll.current.scrollWidth;
  },[future,scenario,latest]);
  const [selected,select]=useState<string>();
  const point=points.find(p=>p.time===selected) ?? (future?points[0]:undefined) ?? [...points].reverse().find(p=>p.predicted!=null || p.observed!=null) ?? points[points.length-1];
  const description=(p:Point)=>[p.time+' MYT',p.predicted!=null?'Predicted '+p.predicted+' free':'No forecast',p.note,
    p.observed!=null?'Measured '+p.observed+' free':''].filter(Boolean).join(' · ');
  return <section className="my-4 border-t border-border pt-4" aria-label="Hourly parking availability">
    <h3 className="font-semibold">{future?'Hourly forecast · MYT':scenario?'Hourly scenario comparison':'Hourly availability history'}</h3>
    <p className="mt-1 text-caption text-textMuted">{future?'Free bays out of 120 · Select a bar for its date and method.':scenario?'Each hour uses the same starting occupancy. Independent one-hour estimates for the selected day.':'Last 24 hours and next hour · Free bays out of 120 · Malaysia time'}</p>
    <div className="my-3 flex flex-wrap gap-4 text-caption">
      <span><span className="inline-block h-3 w-3 rounded-sm bg-primary"/> Predicted</span>
      {future && <span><span className="inline-block h-3 w-3 rounded-sm bg-textMuted"/> Unchanged baseline</span>}
      {!future && !scenario && <span><span className="inline-block h-3 w-3 rounded-sm bg-success"/> Measured by ESP32</span>}
    </div>
    <div ref={scroll} className="overflow-x-auto pb-1">
      <div style={{minWidth:660}} className="flex">
        <div className="flex h-36 w-9 flex-col justify-between text-right text-xs text-textMuted pr-2">{[120,90,60,30,0].map(n=><span key={n}>{n}</span>)}</div>
        <div className="relative flex flex-1">
          {[0,1,2,3,4].map(i=><div key={i} className="absolute w-full border-t border-border" style={{top:8+i*32}}/>)}
          {points.map(p=><button key={p.time} type="button" aria-label={description(p)} title={description(p)}
            onClick={()=>select(p.time)} onFocus={()=>select(p.time)} onMouseEnter={()=>select(p.time)}
            className={'relative flex-1 rounded text-xs hover:bg-surfaceRaised '+(p===point?'bg-surfaceRaised font-semibold':'')}>
            <span className="mx-1 mt-2 flex h-32 items-end justify-center gap-px">
              {p.predicted!=null && <span className={(future?'w-4/5':'w-1/2')+' rounded-t '+(p.baseline?'bg-textMuted':'bg-primary')} style={{height:Math.max(2,p.predicted/120*128)}}/>}
              {p.observed!=null && <span className="w-1/2 rounded-t bg-success" style={{height:Math.max(2,p.observed/120*128)}}/>}
            </span><span className="mt-2 block">{p.label}</span>
          </button>)}
        </div>
      </div>
    </div>
    <p aria-live="polite" className="mt-2 text-caption">{description(point)}</p>
    {!points.some(p=>p.predicted!=null) && <p className="mt-1 text-caption text-textMuted">{scenario?'No supported hours at this occupancy. Adjust the zone counts.':'No eligible forecasts saved in this window. Open a scenario below to try the trained model.'}</p>}
  </section>;
}
function method(r:{model:string;sampleCount?:number}){
  if(r.model==='esp32-knn-v1')return 'ESP32 pattern · '+r.sampleCount+' similar days';
  if(r.model==='persistence-v1')return 'Baseline · Assumes no change until 3 matching hourly pairs are available ('+(r.sampleCount??0)+'/3).';
  return 'External gradient boosting model';
}
type Reading={occupied:number;model:string;sampleCount?:number;targetAt:number;observedAt:number;counts:Record<string,number>;status:string;full:boolean;predictedFree:number;source:string};
function validRow(r:Reading|undefined,target:number){
  return r && r.source==='esp32-bridge' && r.targetAt===target && Number.isSafeInteger(r.observedAt) &&
    r.observedAt>=target-HOUR && r.observedAt<target &&
    ids.every(id=>Number.isInteger(r.counts?.[id]) && r.counts[id]>=0 && r.counts[id]<=30) ? r : undefined;
}
function historyPoints(records:Record<string,Reading>,target:number):Point[]{
  return Array.from({length:25},(_,i)=>{
    const t=target-(24-i)*HOUR;
    const local=new Date(t+8*HOUR).toISOString();
    const r=validRow(records[t],t);
    const actual=validRow(records[t+HOUR],t+HOUR);
    return {label:local.slice(11,13),time:local.slice(0,10)+' '+local.slice(11,16),
      predicted:r?.status==='forecast' && Number.isInteger(r.predictedFree) && r.predictedFree>=0 && r.predictedFree<=120?r.predictedFree:undefined,
      observed:actual && t<target?120-ids.reduce((sum,id)=>sum+actual.counts[id],0):undefined,
      note:r?method(r):undefined};
  });
}
