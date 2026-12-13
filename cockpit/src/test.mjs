import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {encode,decode,phases,inputEvent,outputEvent,publisher} from './desktop.mjs';
const file='modules/vfss-cockpit.wasm',dir='Community/vfss-cockpit/';
const bytes=fs.readFileSync(dir+file);
test('layout and embedded preview match module',()=>{
 const asset=JSON.parse(fs.readFileSync(dir+'layout.json')).content[0];
 assert.equal(asset.path,file);assert.equal(asset.size,bytes.length);
 assert.ok(fs.readFileSync('Open cockpit.html','utf8').includes(bytes.toString('base64')));
});
test('snapshot excludes identifiers and suppresses stale state',()=>{
 const phone={isConnected:true,state:{phase:'connected',held:true,callId:'private'},voice:{isMuted:true}};
 assert.equal(encode(phone),'811'); assert.equal(encode({...phone,isConnected:false}),'000');
 assert.equal(decode('101'),null);assert.equal(decode('8000'),null);
 const events=[];const pub=publisher((name,data)=>events.push([name,data]));
 pub.update(phone);pub.stop();pub.update(phone);
 assert.deepEqual(events,[[inputEvent,'811'],[inputEvent,'000']]);
});
test('WASM accepts all states, drops malformed data and stops after deinit',async()=>{
 let w,cb;const out=[];let registrations=0;
 const str=p=>{const m=new Uint8Array(w.memory.buffer);return Buffer.from(m.slice(p,m.indexOf(0,p))).toString()};
 const {instance}=await WebAssembly.instantiate(bytes,{env:{
  fsCommBusRegister(p,i){assert.equal(str(p),inputEvent);cb=w.__indirect_function_table.get(i);registrations++;return 1},
  fsCommBusUnregisterAll(){return 1},
  fsCommBusCall(p,d,n,f){assert.equal(str(p),outputEvent);assert.equal(n,4);assert.equal(f,1);out.push(str(d));return 1}
 }});
 w=instance.exports;w.module_init();w.module_init();assert.equal(registrations,1);
 const send=s=>{const p=w.malloc(s.length);new Uint8Array(w.memory.buffer,p,s.length).set(Buffer.from(s));cb(p,s.length,0);w.free(p)};
 for(const phase of phases){const frame=encode({state:{phase},isConnected:true});send(frame);assert.equal(decode(out.at(-1)).phase,phase)}
 for(const f of ['801','810','811']){send(f+'\0');assert.equal(out.at(-1),f)}
 const count=out.length;
 for(const f of ['801X','911','020','803','80000','abc','01',''])send(f);
 cb(-1,3,0);w.module_deinit();send('800');assert.equal(out.length,count)
});
import {connectPilot,watchPanel} from '../integration/pilot.mjs';
test('desktop sends only status and the panel clears stale data', t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const events=[], frames=[];
 const panel=watchPanel(s=>events.push(s.phase));
 const link=connectPilot(async (command,args)=>{
   assert.equal(command,'publish_pilot_status');
   frames.push(args);
   panel.receive(args.frame+'\0');
 },assert.fail);
 link.update({isConnected:true,state:{phase:'connected',callId:'private'},voice:{isMuted:true}});
 t.mock.timers.tick(1000);
 assert.deepEqual(frames,[{frame:'810'},{frame:'810'}]);
 link.stop();
 assert.equal(events.at(-1),'offline');
 panel.receive('800');panel.receive('999');
 assert.equal(events.at(-1),'connected');
 t.mock.timers.tick(3501);
 assert.equal(events.at(-1),'offline');
 panel.stop();
});
