// Run from the repo root on a trusted test LAN. Ctrl+C stops both services.
import { networkInterfaces } from 'node:os';
import { createServer } from 'vite';
import '../server/bridge.mjs';

const server = await createServer({mode:'bridge',server:{host:'127.0.0.1'}});
await server.listen();
console.log('KKTTF bench dashboard · open in a browser on this PC');
server.printUrls();
console.log('For PARKING_HOST use the IPv4 address of the adapter on the ESP32 network.');
for(const [name,addresses] of Object.entries(networkInterfaces())){
  for(const addr of addresses??[]){
    if(addr.family==='IPv4' && !addr.internal)console.log('  '+name+'  '+addr.address);
  }
}
