import test from 'node:test';
import assert from 'node:assert/strict';
import {createInterpreter} from '../speech.mjs';
import {createController} from '../controller.mjs';

test('说到连接词时提前执行已完成的命令，不执行未说完的内容',()=>{
  const tasks=[],stops=[];
  const s=createInterpreter({submit:(...a)=>tasks.push(a),preview(){},discard(){},interrupt:text=>stops.push(text)});
  const partial=text=>s.accept({kind:'partial',text,target:'w'});
  partial('打开记事本'); assert.equal(tasks.length,0);
  partial('打开记事本然后');assert.deepEqual(tasks,[['打开记事本','w',false]]);
  partial('打开记事本然后输入你好');assert.equal(tasks.length,1);
  s.accept({kind:'final',text:'打开记事本然后输入你好',target:'w'});
  assert.deepEqual(tasks[1],['输入你好','w',false]);assert.equal(stops.length,0);
  partial('停');partial('停下');s.accept({kind:'final',text:'停下'});
  assert.equal(tasks.length,2);assert.equal(stops.length,1);
  partial('部队改成');s.accept({kind:'final',text:'部队改成输入明天见',target:'w'});
  assert.deepEqual(tasks[2],['不对改成输入明天见','w',true]);
});

test('取消正在处理的模型调用，旧响应和过期音频不得继续操作',async()=>{
  const writes=[];let finish,signal;
  const c=createController({write:a=>writes.push(a),ui:{notify(){},setStatus(){}},registry:{
    find:()=>({id:'deepseek-flash',input:['image']}),getApiKeyAndHeaders:async()=>({ok:true,apiKey:'fake'}),
    complete:async(_,ctx,opts)=>{signal=opts.signal;return new Promise(resolve=>{finish=resolve;});}
  }});
  const receive=(kind,text)=>c.receive({kind,text,session:1,target:'w'});
  receive('listening');receive('final','打开记事本');
  const begin=writes[0];
  c.receive({kind:'result',id:begin.id,job:begin.job,app:'notepad',target:'w'});
  await new Promise(resolve=>setImmediate(resolve));
  receive('final','输入你好');assert.equal(c.info().queued,1);
  receive('partial','停止');assert.equal(signal.aborted,true);assert.equal(c.info().queued,0);
  finish({stopReason:'stop',content:[{type:'text',text:'{"action":"open","app":"calc","only":true}'}]});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes.some(a=>a.action==='open'),false);
  c.receive({kind:'paused',session:2});receive('final','打开计算器');
  assert.equal(writes.filter(a=>a.action==='begin').length,1);
  c.dispose();
});
