import test from 'node:test';
import assert from 'node:assert/strict';
import {checkAction,confirmation,credentials,executeCommand,MODEL} from '../engine.mjs';

const model={id:MODEL, input:['text','image'],baseUrl:'https://api.deepseek.com'};
const registry={
  find:(p,m)=>p==='deepseek' && m===MODEL ? model : undefined,
  getApiKeyAndHeaders:async()=>({ok:true,apiKey:'unit-test'}),
  complete:async()=>{throw new Error('Unexpected API call')}
};
test('只向官方地址提交语音，拒绝不支持视觉的模型',async()=>{
  await assert.rejects(credentials({...registry,find:()=>({...model,baseUrl:'https://api.deepseek.com.invalid'})}));
  await assert.rejects(credentials({...registry,find:()=>({...model,input:['text']})}));
  await assert.rejects(credentials({...registry,getApiKeyAndHeaders:async()=>({ok:false})}));
});
test('动作必须是已知类型，输入和鼠标动作必须来自可用截图',()=>{
  for(const a of [{action:'shell'},{action:'open',app:'powershell'},{action:'key',key:'win+r'},
    {action:'type',text:'hello\n'},{action:'type',text:'javascript:alert(1)'},
    {action:'click',target:'OK',x:1001,y:0},{action:'click',target:'立即付款',x:500,y:200}])
    assert.throws(()=>checkAction(JSON.stringify(a),true));
  assert.throws(()=>checkAction('{"action":"type","text":"内容"}',false));
  assert.deepEqual(checkAction('{"action":"open","app":"calc","only":true,"args":"ignored"}',false),
    {action:'open',app:'calc',only:true});
});
test('点击、回车、全选后的覆盖和非原话输入需要确认',()=>{
  for (const a of [{action:'click',target:'下一页'},{action:'key',key:'enter'},{action:'type',text:'额外内容'}])
    assert.ok(confirmation(a,'输入你好','notepad'));
  const type={action:'type',text:'你好'};
  assert.equal(confirmation(type,'输入你好','notepad'),undefined);
  assert.ok(confirmation(type,'输入你好','notepad',{key:'ctrl+a'}));
  assert.ok(confirmation(type,'输入你好','chrome'));
});

async function simulate(t,command,plan,{cancelOn,app='notepad'}={}) {
  const abort=new AbortController();
  let frame=false;
  const requests=[];
  const ops=[];
  const local={...registry,complete:async(m,ctx,params)=>{
    assert.equal(m.id,MODEL);
    assert.equal(params.onPayload({}).thinking.type,'disabled');
    const content=ctx.messages[0].content;
    requests.push(content.filter(x=>x.type==='image').length);
    assert.equal(requests.at(-1),Number(frame));
    assert.ok(plan.length,'unexpected model request');
    return {content:[{type:'text',text:JSON.stringify(plan.shift())}],stopReason:'stop'};
  }};
  const promise=executeCommand({registry:local,app,command,signal:abort.signal,show(){},
    call:async a=>{
      ops.push(a.action);
      if(a.action===cancelOn) abort.abort();
      frame=!a.only;
      return {app:a.app??app,image:frame?'jpeg':undefined};
    }});
  return {ops,requests,promise};
}

test('只打开计算器时无截图',async t=>{
  const {promise,requests,ops}=await simulate(t,'打开计算器',[{action:'open',app:'calc',only:true}]);
  await promise;
  assert.deepEqual(ops,['open']);
  assert.deepEqual(requests,[0]);
});
test('单句原文输入只执行一次，不再发送第二张图',async t=>{
  const {promise,requests,ops}=await simulate(t,'输入你好',[{action:'type',text:'你好'},{action:'done',message:'已输入'}]);
  assert.match(await promise,/已执行输入/);
  assert.deepEqual(ops,['look','type']);
  assert.deepEqual(requests,[1]);
});
test('在确认期间停止，不下发回车动作',async t=>{
  const {promise,ops}=await simulate(t,'回车',[{action:'look'},{action:'key',key:'enter'}],{cancelOn:'confirm'});
  await assert.rejects(promise,{name:'AbortError'});
  assert.deepEqual(ops,['look','confirm']);
});
test('不重复输入同一内容',async t=>{
  const type={action:'type',text:'你好'};
  const {promise,ops}=await simulate(t,'输入你好然后向下滚动',[type,type]);
  await assert.rejects(promise,/重复/);
  assert.deepEqual(ops,['look','type']);
});
