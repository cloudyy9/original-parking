import test from 'node:test';
import assert from 'node:assert/strict';
import {forecast,hourlyWriter} from '../scripts/hourly.mjs';
const at=Date.parse('2026-12-19T15:00:00+08:00');
const hour=3600000;
const state=(lastSeen=at,values=[18,17,18,18])=>({online:true,lastSeen,lot:'kkttf-pfi2',
  zones:values.map((occupied,i)=>({occupied,capacity:30,id:'ABCD'[i]}))});
test('MYT, full warning, missing, stale and unsupported readings',()=>{
  const r=forecast(state(),at);
  assert.equal(r.predictedFree,48);
  assert.equal(r.full,false);
  assert.equal(r.targetAt,at+hour);
  assert.equal(forecast(state(at-3*hour,[29,29,29,29]),at-3*hour).full,true);
  assert.equal(forecast(state(at,[1,2,3]),at),undefined);
  assert.equal(forecast(state(),at+20000),undefined);
  assert.equal(forecast(state(at-1),at),undefined);
  assert.equal(forecast(state(at,[0,0,0,0]),at).predictedFree,120);
  assert.equal(forecast(state(at+8*hour),at+8*hour).predictedFree,49);
});
test('one conditional Firebase PUT per hour, restart and retry',async()=>{
  const records=new Map();
  let attempts=0;
  const mock=async(url,o)=>{
    attempts++;
    assert.equal(o.headers['If-Match'],'null_etag');
    assert.ok(url.endsWith('/ai_forecast/hostel_24h/kkttf-pfi2/'+JSON.parse(o.body).targetAt+'.json'));
    if(attempts===1)return {status:503};
    if(records.has(url))return {status:412};
    records.set(url,JSON.parse(o.body));return {ok:true,status:200};
  };
  const save=hourlyWriter(mock,async()=>({}));
  for(const delta of [0,5000,16000,21000,hour])await save(state(at+delta),at+delta);
  assert.equal(attempts,3);
  const restart=hourlyWriter(mock,async()=>({}));
  await restart(state(at+hour,[23,24,24,24]),at+hour);
  assert.equal(records.size,2);
  assert.equal([...records.values()][1].occupied,71);
});

test('24 hourly forecasts including the MYT date boundary',()=>{
  for(let h=0;h<24;h++){
    const t=at+(h-15)*hour;
    const r=forecast(state(t),t);
    assert.equal(r.targetAt,t+hour);
    assert.ok(Number.isInteger(r.predictedFree) && r.predictedFree>=0 && r.predictedFree<=120);
    if(h===23)assert.equal(r.targetAt,Date.parse('2026-12-20T00:00:00+08:00'));
  }
});
test('learns midnight change only from consecutive real observations',()=>{
  const t=at+8*hour, history={};
  for(let d=1;d<=3;d++){
    const start=t-d*24*hour;
    history[start+hour]=forecast(state(start),start);
    history[start+2*hour]=forecast(state(start+hour,[20,18,18,18]),start+hour);
  }
  assert.equal(forecast(state(t),t,history).predictedFree,46);
  delete history[t-22*hour];
  assert.equal(forecast(state(t),t,history).model,'persistence-v1');
});

import {nextDay} from '../src/api/forecast.ts';
import {readFileSync} from 'node:fs';
test('rolling 24h crosses midnight, responds to readings and chains predictions',()=>{
  const model=JSON.parse(readFileSync(new URL('../public/campus-model.json',import.meta.url)));
  const now=at+8*hour+120000;
  const rows=nextDay(74,now,model,{});
  assert.equal(rows.length,24);
  assert.equal(rows[0].predictedFree,46);
  assert.equal(nextDay(75,now,model,{})[0].predictedFree,45);
  let occupied=74;
  rows.forEach((row,i)=>{
    const t=at+(8+i)*hour;
    assert.equal(row.targetAt,t+hour);
    const counts=Array.from({length:4},(_,j)=>Math.min(30,Math.max(0,occupied-j*30)));
    assert.equal(row.predictedFree,forecast(state(t,counts),t).predictedFree);
    occupied=120-row.predictedFree;
  });
});
