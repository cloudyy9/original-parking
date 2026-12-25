import {predictHour} from '../src/api/forecast.ts';
import {readFileSync} from 'node:fs';
import {databaseURL,siteKey} from '../src/api/site.ts';

const model=JSON.parse(readFileSync(new URL('../public/campus-model.json',import.meta.url),'utf8'));
const hour=3600000;
export function forecast(state,now,history={}){
  const stamp=state?.lastSeen;
  if (!state?.online || state.lot!==siteKey || !Number.isSafeInteger(stamp) ||
    now<stamp || now-stamp>=20000 || Math.floor(now/hour)!==Math.floor(stamp/hour) ||
    !Array.isArray(state.zones) || state.zones.length!==4) return;
  const counts={};
  let occupied=0;
  for (const id of 'ABCD'){
    const z=state.zones.find(zone=>zone?.id===id);
    if(z?.capacity!==30 || !Number.isInteger(z.occupied) || z.occupied<0 || z.occupied>30)return;
    counts[id]=z.occupied;
    occupied+=z.occupied;
  }
  const targetAt=(Math.floor(stamp/hour)+1)*hour;
  const record={source:'esp32-bridge',observedAt:stamp,targetAt,counts,occupied,capacity:120};
  if(Number.isFinite(state.uptimeMs))record.bootAt=stamp-state.uptimeMs;
  return {...record,...predictHour(occupied,targetAt,model,history)};
}

const base=databaseURL+'/ai_forecast/hostel_24h/'+siteKey;
async function readHistory(){
  const res=await fetch(base+'.json?orderBy=%22%24key%22&limitToLast=673',{signal:AbortSignal.timeout(5000)});
  if(!res.ok)throw Error('History HTTP '+res.status);
  return (await res.json())??{};
}
export function hourlyWriter(send=fetch,load=readHistory){
  let done=0, busy=false, retry=0;
  return async function save(state,now=Date.now()){
    if(busy || now<retry)return;
    const initial=forecast(state,now);
    if(!initial || initial.targetAt===done)return;
    busy=true;
    try{
      const row=forecast(state,now,await load());
      const url=base+'/'+row.targetAt+'.json';
      const result=await send(url,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'null_etag'},
        body:JSON.stringify(row),redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!result.ok && result.status!==412)throw Error('Firebase HTTP '+result.status);
      done=row.targetAt;
      console.log('[Hourly]',result.status===412?'Already saved':row.status,'target',new Date(done).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur'}),'MYT');
    }catch(e){
      retry=now+15000;
      console.warn('[Hourly] Retrying in 15 seconds:',e.message);
    }finally{busy=false;}
  };
}
