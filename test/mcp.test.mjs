import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import {deepseekRegistry} from '../deepseek.mjs';
import {MODEL,nextAction} from '../engine.mjs';

test('独立适配器使用相同的图文协议',async t=>{
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    const body=JSON.parse(options.body);
    assert.equal(body.model,MODEL);
    assert.equal(body.messages[1].content[1].image_url.url,'data:image/jpeg;base64,example');
    return Response.json({choices:[{message:{content:'{"action":"scroll","direction":"up"}'}}]});
  });
  const reg=deepseekRegistry('test');
  const action=await nextAction(reg,reg.find('deepseek',MODEL),{command:'向上滚动'},'example',new AbortController().signal);
  assert.deepEqual(action,{action:'scroll',direction:'up'});
});

test('MCP stdio 握手、工具发现、状态和释放', {timeout:45000},async t=>{
  const live=process.env.TEST_MCP_HOST==='1';
  const proc=spawn(process.execPath,['mcp.mjs'],{env:{...process.env,DEEPSEEK_API_KEY:live?'offline-test-only':''},
    stdio:['pipe','pipe','inherit'],windowsHide:true});
  t.after(()=>{if(proc.exitCode===null) proc.kill();});
  const lines=createInterface({input:proc.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  let id=0;
  const send=obj=>proc.stdin.write(JSON.stringify({jsonrpc:'2.0',...obj})+'\n');
  async function request(method,params={}) {
    send({method,id:++id,params});
    const msg=JSON.parse((await lines.next()).value);
    assert.equal(msg.id,id);
    assert.ok(msg.result);
    return msg.result;
  }
  const init=await request('initialize',{protocolVersion:'2025-11-25'});
  assert.equal(init.serverInfo.name,'agent-voice-control');
  send({method:'notifications/initialized'});
  const {tools}=await request('tools/list');
  assert.deepEqual(tools.map(t=>t.name),['voice_start','voice_status','voice_stop','desktop_command']);
  const call=name=>request('tools/call',{name,arguments:{}});
  const start=await call('voice_start');
  if(live) {
    console.log(start.content[0].text);
    assert.equal(start.isError,undefined);
  } else assert.equal(start.isError,true);
  assert.equal(JSON.parse((await call('voice_status')).content[0].text).listening,false);
  assert.equal((await call('voice_stop')).isError,undefined);
  const exited=once(proc,'exit');
  proc.stdin.end();
  assert.equal((await exited)[0],0);
});
