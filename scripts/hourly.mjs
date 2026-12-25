import {readFileSync} from 'node:fs';
import {databaseURL,siteKey} from '../src/api/site.ts';

const model=JSON.parse(readFileSync(new URL('../public/campus-model.json',import.meta.url),'utf8'));
const hour=3600000;
export function forecast(state,now){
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
  const local=new Date(stamp+8*hour);
  const h=local.getUTCHours();
  const i=((local.getUTCDay()+6)%7)*15+h-8;
  const targetAt=(Math.floor(stamp/hour)+1)*hour;
  const record={source:'esp32-bridge',observedAt:stamp,targetAt,counts,occupied,capacity:120};
  if(h<8 || h>22)return {...record,status:'overnight'};
  const [min,max]=model.bounds[i];
  if(occupied<min || occupied>max)return {...record,status:'outside-range'};
  const rate=model.rates[i][occupied];
  return {...record,status:'forecast',model:'mall-hgb-v1',predictedFree:120-Math.round(120*rate/10000),
    occupancyPercent:rate/100,full:model.flags[i][occupied]===1};
}

export function hourlyWriter(send=fetch){
  let done=0, busy=false, retry=0;
  return async function save(state,now=Date.now()){
    if(busy || now<retry)return;
    const row=forecast(state,now);
    if(!row || row.targetAt===done)return;
    busy=true;
    try{
      const url=databaseURL+'/ai_forecast/hardware_test/'+siteKey+'/'+row.targetAt+'.json';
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
