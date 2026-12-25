import {createServer} from 'vite';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';

// Reuse only the local scenario builder and assertions. Exclude database operations.
const seed = readFileSync('scripts/seed-day.ts','utf8');
const end = seed.indexOf('const url = databaseURL');
if (end < 0 || seed.slice(0,end).includes('fetch(')) throw Error('Review seed script first');
const local = stripTypeScriptTypes(seed.slice(0,end) + '\nprocess.stdout.write(JSON.stringify(payload));');
const output = execFileSync(process.execPath,['--input-type=module','-'],{cwd:'scripts',input:local,encoding:'utf8'});
const snapshot = JSON.parse(output.slice(output.lastIndexOf('{"date":')));
snapshot.provenance = 'Demo · 19 Dec 2026';
const server = await createServer({
  mode:'snapshot',cacheDir:'node_modules/.vite-snapshot',
  server:{host:'127.0.0.1',port:4174,strictPort:true},
  plugins:[{
    name:'local-snapshot',enforce:'pre',
    transformIndexHtml(html){
      return html.replace('<body>', '<body><div style="position:fixed;top:0;left:50%;transform:translateX(-50%);background:#ffd56a;color:#171717;font:bold 11px sans-serif;padding:3px 10px;border-radius:0 0 8px 8px;z-index:99999;pointer-events:none;white-space:nowrap">DEMO · 19 DEC 2026 · 15:59 MYT</div>');
    },
    transform(code,id){
      if(!id.endsWith('/src/api/store.tsx'))return;
      const start = code.indexOf('  const key = path');
      const end = code.indexOf('type WindowSummary');
      if(start<0 || end<start)throw Error('Unexpected store layout');
      return 'const demoDay = '+JSON.stringify(snapshot)+';\n'+
        (code.slice(0,start)+
        `  return useMemo(() => ({key:path, receivedAt:demoDay.updatedAt, error:false,
          value:path==='.info/connected'?true:path===dayPath(demoDay.date)?demoDay:null
        }),[path]);
        }\n`+code.slice(end))
        .replace('useState(Date.now)', 'useState(demoDay.updatedAt)')
        .replace('setNow(Date.now())','setNow(demoDay.updatedAt)');
    }
  }]
});
await server.listen();
server.printUrls();
