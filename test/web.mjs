import {spawn} from 'node:child_process';
import {copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import net from 'node:net';

const server=net.createServer().listen(0,'127.0.0.1');
await once(server,'listening');
const port=server.address().port;
await new Promise(r=>server.close(r));
const root=resolve(process.argv[2]);
const env={...process.env,PI_CODING_AGENT_DIR:resolve('.work/web-agent'),
  NEXT_TELEMETRY_DISABLED:'1',PI_OFFLINE:'1',DEEPSEEK_API_KEY:'local-test-no-network'};
const base='http://127.0.0.1:'+port;
// The test build accepts synthetic PCM only and cannot operate another window.
copyFileSync(resolve('.work/PiVoiceTest.exe'),resolve('.work/web-agent/extensions/pi-voice/PiVoice.exe'));
const child=spawn(process.execPath,[join(root,'bin','pi-web.js'),'--no-open','-H','127.0.0.1','-p',String(port)],
  {env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let ready=false;
for(const stream of [child.stdout,child.stderr]) stream.on('data',b=>{
  const s=b.toString();
  if (/ready|listening/i.test(s)) ready=true;
  if (/extension.*(error|failed)|error:|failed to load/i.test(s)) console.error(s.slice(-500));
});
async function send(id,body) {
  const response=await fetch(base+'/api/agent/'+id,{method:'POST',headers:{'Content-Type':'application/json',origin:base},
    body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});
  const obj=await response.json();
  if(!response.ok || obj.error) throw new Error(response.status+' '+obj.error);
  return obj;
}
try {
  for(let i=0;i<80 && !ready;i++){
    if(child.exitCode!==null) throw new Error('Pi Web exited '+child.exitCode);
    await wait(200);
    try {if((await fetch(base,{signal:AbortSignal.timeout(350)})).ok) break;} catch {}
  }
  const {sessionId}=await send('new',{type:'ensure_session',cwd:process.cwd(),provider:'deepseek',modelId:'deepseek-flash'});
  const post=async b=>(await send(sessionId,b)).data;
  const {commands:cmds}=await post({type:'get_commands'});
  assert.ok(cmds.some(c=>c.name==='voice' && c.source==='extension'),'missing /voice');
  console.log('Pi Web session loaded /voice');
  const getState=()=>post({type:'get_state'});
  const model=(await getState()).model;
  for(const [message,on] of [['/voice',true],['/voice off',false]]) {
    await post({type:'prompt',message});
    let active;
    for(let i=0;i<165;i++) {
      await wait(200);
      const state=await getState();
      active=state.extensionStatuses?.find(s=>s.key==='pi-voice');
      assert.deepEqual(state.model,model);
      if(on ? active?.text.includes('连续监听') : !active) break;
    }
    console.log(message,active?.text??'disabled');
    assert.equal(Boolean(active),on);
    if(on) assert.match(active.text,/连续监听/);
  }
} finally {
  if(child.exitCode===null) {
    child.kill();
    await Promise.race([once(child,'exit'),wait(1500)]);
  }
  child.stdout.destroy();child.stderr.destroy();
}
