import { mkdir, appendFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function sample(s, now) {
  if (!s?.online || s.lot !== 'kkttf-pfi2' || !Number.isSafeInteger(s.lastSeen) ||
    s.lastSeen > now || now - s.lastSeen >= 20000 || !Number.isSafeInteger(s.uptimeMs) ||
    !Array.isArray(s.zones) || s.zones.length !== 4) return;
  const counts = [...'ABCD'].map(id => {
    const z = s.zones.find(z => z?.id === id);
    return z?.capacity === 30 ? z.occupied : null;
  });
  if (!counts.every(n => Number.isInteger(n) && n >= 0 && n <= 30)) return;
  const occupied = counts.reduce((a,b) => a+b,0);
  const myt = new Date(s.lastSeen + 28800000).toISOString().slice(0,19) + '+08:00';
  return [myt, 'hardware_test', s.uptimeMs, ...counts, occupied, 120-occupied].join(',');
}

async function run(){
  const dir = join(homedir(),'LiveLot-recordings');
  await mkdir(dir,{recursive:true});
  console.log('One fresh snapshot per minute in',dir);
  let last = -1;
  for (;;) {
    try {
      const res = await fetch('http://127.0.0.1:8090/api/state',{signal:AbortSignal.timeout(3000)});
      if (!res.ok) throw Error('Bridge HTTP '+res.status);
      const state = await res.json();
      const row = sample(state,Date.now());
      const minute = Math.floor(state.lastSeen/60000);
      if (row && minute !== last) {
        const file = join(dir,row.slice(0,10)+'.csv');
        const info = await stat(file).catch(e=>{if(e.code!=='ENOENT')throw e});
        const header = 'timestamp_myt,source,uptime_ms,A_occupied,B_occupied,C_occupied,D_occupied,occupied,available_spaces\n';
        await appendFile(file,(info?.size ? '' : header)+row+'\n');
        last = minute;
        console.log(row);
      } else if (!row) console.log('Waiting for fresh ESP32 data');
    } catch(e) { console.warn(e.message); }
    await new Promise(resolve=>setTimeout(resolve,10000));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();

