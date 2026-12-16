import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {connect} from '../bridge.mjs';
import {credentials} from '../engine.mjs';
import assert from 'node:assert/strict';

const {ModelRuntime,ModelRegistry}=await import(pathToFileURL(resolve(process.argv[2],'dist/index.js')));
const registry=new ModelRegistry(await ModelRuntime.create({modelsPath:null}));
const {model}=await credentials(registry);
const start=Date.now();
const log=(...s)=>console.log(Date.now()-start,...s);
log(model.id,model.input);
const ui={notify:log,setStatus:(_,s)=>log(s)};
const exe=fileURLToPath(new URL('../.work/PiVoiceTest.exe',import.meta.url));
let running=false,success=false,auto=false;
const events=[],results=[];
let observedQueued=false;
function observe(e) {
  if(e.kind==='startTest'&&!running) {
    running=true;
    void scenario().catch(err=>{console.error(err.message);control.close();});
  }
  if(e.kind==='partial'||e.kind==='final') {
    log(e.kind,e.text);
    if(e.kind==='final' && control.info().queued>0) observedQueued=true;
  }
  if(e.kind==='step') {
    log(e.job,e.action);
    if(e.action==='confirm' && auto) control.test({action:'testConfirm',job:e.job});
  }
  if(e.kind==='fixture') {log('window',e.value,e.cancelled);results.push(e);}
  if(e.kind!=='result') events.push(e);
}
const control=connect(exe,registry,ui,()=>{
  if(!success) process.exitCode=1;
  clearTimeout(timer);
},{listen:true,observe});
const timer=setTimeout(()=>{log('timeout');control.close()},180000);
await control.ready;
control.test({action:'test'});
log('Click inside the isolated test field to start.');
async function feed(id,tail=32000) {
  const bytes=Buffer.concat([id===null?Buffer.alloc(0):readFileSync('.work/phrase'+id+'.pcm'),Buffer.alloc(tail)]);
  const begin=Date.now();
  for(let i=0;i<bytes.length;i+=1280) {
    control.test({action:'feed',pcm:bytes.subarray(i,i+1280).toString('base64')});
    await wait(Math.max(0,begin+(i+1280)/32-Date.now()));
  }
}
async function until(predicate,msg,limit=18000) {
  const end=Date.now()+limit;
  while(!predicate() && Date.now()<end) await wait(50);
  assert.ok(predicate(),msg);
}
async function scenario() {
  await feed(null,32000*7);
  assert.equal(control.info().listening,true);
  assert.equal(events.some(e=>e.kind==='step'),false);
  log('Silent for 7s, still listening');
  await feed(0);
  await feed(1);
  await until(()=>control.info().confirming && control.info().queued===1,'expected pending confirmation and queued command');
  auto=true;
  control.test({action:'testConfirm',job:events.findLast(e=>e.kind==='step').job});
  await until(()=>results.length>=2,'two tasks did not finish');
  assert.equal(observedQueued,true);
  assert.equal(results[1].value,'春天来了天气很好');
  auto=false;
  await feed(0);
  await until(()=>control.info().confirming,'missing stop target');
  await feed(2);
  await until(()=>results.length>=3,'not stopped');
  assert.equal(results[2].cancelled,true);
  assert.equal(results[2].value,'春天来了天气很好');
  await feed(1);
  await until(()=>control.info().confirming,'missing correction target');
  auto=true;
  await feed(3);
  await until(()=>results.length>=5,'correction did not finish');
  assert.equal(results[3].cancelled,true);
  assert.equal(results[4].value,'春天来了天气很好夏天来了');
  await feed(6);
  assert.equal(control.info().listening,false);
  assert.equal(events.filter(e=>e.kind==='listening').length,1);
  log('PASS silence, queue, stop, correction, pause in one session');
  success=true;
  await wait(5500);
  control.close();
}
