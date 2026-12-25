export type Model = { rates: number[][]; flags: number[][]; bounds: number[][] };
type Observation = { source:string; targetAt:number; observedAt:number; occupied:number; bootAt?:number };
type History = Record<number,Observation>;
const hour=3600000;

export function predictHour(occupied:number, targetAt:number, model:Model, history:History){
  const stamp=targetAt-hour;
  const local=new Date(stamp+8*hour);
  const h=local.getUTCHours();
  const i=((local.getUTCDay()+6)%7)*15+h-8;
  // Learn from measured changes at the same MYT hour, never previous predictions.
  const samples=[];
  for(let day=1;day<=28;day++){
    const key=targetAt-day*24*hour;
    const a=history[key], b=history[key+hour];
    const valid=(r:Observation,t:number)=>r?.source==='esp32-bridge' && r.targetAt===t &&
      r.observedAt>=t-hour && r.observedAt<t && Number.isInteger(r.occupied) &&
      r.occupied>=0 && r.occupied<=120;
    if(!valid(a,key) || !valid(b,key+hour) ||
      Math.abs(b.observedAt-a.observedAt-hour)>hour/4 ||
      (a.bootAt!=null && b.bootAt!=null && Math.abs(a.bootAt-b.bootAt)>60000))continue;
    samples.push({distance:Math.abs(a.occupied-occupied),change:b.occupied-a.occupied});
  }
  const nearest=samples.sort((a,b)=>a.distance-b.distance).slice(0,5);
  const learned=nearest.length>=3;
  const limits=h>=8 && h<=22 ? model.bounds[i] : undefined;
  if(learned || !limits || occupied<limits[0] || occupied>limits[1]){
    const delta=learned ? nearest.reduce((sum,x)=>sum+x.change,0)/nearest.length : 0;
    const next=Math.max(0,Math.min(120,Math.round(occupied+delta)));
    return {targetAt,status:'forecast',model:learned?'esp32-knn-v1':'persistence-v1',
      sampleCount:nearest.length,predictedFree:120-next,full:next===120,occupancyPercent:next*100/120};
  }
  const rate=model.rates[i][occupied];
  return {targetAt,status:'forecast',model:'mall-hgb-v1',predictedFree:120-Math.round(120*rate/10000),
    occupancyPercent:rate/100,full:model.flags[i][occupied]===1};
}


export function nextDay(occupied:number,now:number,model:Model,history:History){
  const first=(Math.floor(now/hour)+1)*hour;
  // Feed the estimated count forward without adding synthetic observations to history.
  return Array.from({length:24},(_,i)=>{
    const result=predictHour(occupied,first+i*hour,model,history);
    occupied=120-result.predictedFree;
    return result;
  });
}
