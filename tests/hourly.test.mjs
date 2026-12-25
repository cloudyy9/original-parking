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
  assert.equal(forecast(state(at,[0,0,0,0]),at).status,'outside-range');
  assert.equal(forecast(state(at+8*hour),at+8*hour).status,'overnight');
});
test('one conditional Firebase PUT per hour, restart and retry',async()=>{
  const records=new Map();
  let attempts=0;
  const mock=async(url,o)=>{
    attempts++;
    assert.equal(o.headers['If-Match'],'null_etag');
    assert.ok(url.endsWith('/ai_forecast/hardware_test/kkttf-pfi2/'+JSON.parse(o.body).targetAt+'.json'));
    if(attempts===1)return {status:503};
    if(records.has(url))return {status:412};
    records.set(url,JSON.parse(o.body));return {ok:true,status:200};
  };
  const save=hourlyWriter(mock);
  for(const delta of [0,5000,16000,21000,hour])await save(state(at+delta),at+delta);
  assert.equal(attempts,3);
  const restart=hourlyWriter(mock);
  await restart(state(at+hour,[23,24,24,24]),at+hour);
  assert.equal(records.size,2);
  assert.equal([...records.values()][1].occupied,71);
});
