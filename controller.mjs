import {executeCommand,shortcut} from './engine.mjs';
import {createInterpreter} from './speech.mjs';

export function createController({registry,write,ui,observe=()=>{}}) {
  let session=0,listening=false,disposed=false,job=0,seq=0,active,lastCommand='',transition;
  const queue=[];
  const status=text=>ui.setStatus('pi-voice',text);
  const idle=()=>status(listening?'● 连续监听 · Esc 暂停':'语音待机 · '+shortcut);
  const info=()=>({listening,busy:Boolean(active),queued:queue.length,confirming:active?.waiter?.action==='confirm'});
  const preview=text=>{if(listening) write({action:'preview',session,text:text.slice(0,70)});};

  function clear(message,abortHost=true) {
    for (const item of queue.splice(0)) item.reject?.(new Error(message));
    const old=active;
    active=undefined;
    if(old) {
      clearTimeout(old.timer);
      old.abort.abort();
      old.waiter?.reject(new Error(message));
      old.reject?.(new Error(message));
      if(abortHost) write({action:'abort',job:old.job,text:message});
    }
    transition=undefined;
    if(!disposed) idle();
  }
  function enqueue(command,target,correction=false,external) {
    if(disposed || (!external && !listening)) throw new Error('语音会话已关闭');
    if(external && (active || queue.length)) throw new Error('正在处理另一条指令，请稍后重试。');
    if(queue.length>=4) {preview('待执行指令过多，这一句未加入。');return;}
    const previous=correction?lastCommand:'';
    if(!external) lastCommand=command;
    queue.push({command,target,previous,external:!!external,...external,received:Date.now()});
    pump();
  }
  const interpreter=createInterpreter({
    submit:enqueue,preview,discard:preview,
    interrupt(message,pause) {
      clear(message);
      if(pause) {listening=false;write({action:'pause'});}
      else preview(message);
    }
  });
  function pump() {
    if(active || disposed) return;
    let item;
    while((item=queue.shift())) {
      if(Date.now()-item.received<30000) break;
      item.reject?.(new Error('指令已过期'));preview('等待过久，上一句已取消。');item=null;
    }
    if(!item) {idle();return;}
    // Only follow a foreground change that this controller itself verified after opening an app.
    if(transition && item.received<=transition.time && item.target===transition.from) item.target=transition.to;
    transition=undefined;
    const task={...item,job:++job,abort:new AbortController()};
    active=task;
    task.timer=setTimeout(()=>{if(active===task) clear('操作超时，已停止');},85000);
    void execute(task);
  }
  async function execute(task) {
    const {job,command,previous,external,abort}=task;
    const signal=abort.signal;
    const show=text=>{
      if(active!==task) return;
      write({action:'status',job,text});
      status('执行中 · '+text);
    };
    const call=a=>new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      task.waiter={id:++seq,resolve,reject,action:a.action};
      write({...a,job,id:seq});
      observe({kind:'step',action:a.action,job});
    });
    try {
      const first=await call({action:'begin',session,target:task.target||'',external});
      if(external) await call({action:'confirm',label:'允许 Agent 操作「'+first.app+'」？ '+command.slice(0,32)});
      signal.throwIfAborted();
      const result=await executeCommand({registry,command,previous,app:first.app,call,show,signal});
      if(active!==task) return;
      write({action:'finish',job,text:result});
      ui.notify(result,'info');
      task.resolve?.(result);
    } catch(err) {
      if(active!==task) return;
      const text=err.name==='TimeoutError'?'请求超时，已停止。':
        err instanceof TypeError?'请求失败，请检查网络和模型配置。':
        String(err.message).replace(/sk-[\w-]+/g,'[已隐藏]').slice(0,120);
      write({action:'finish',job,text});
      ui.notify(text,'error');
      task.reject?.(new Error(text));
      // A failed prerequisite makes all following instructions ambiguous.
      for(const item of queue.splice(0)) item.reject?.(new Error(text));
      transition=undefined;
    } finally {
      if(active===task) {clearTimeout(task.timer);active=undefined;pump();}
    }
  }
  function receive(e) {
    if(disposed) return;
    if(e.kind==='listening' || e.kind==='paused') {
      session=e.session;
      listening=e.kind==='listening';
      interpreter.reset();lastCommand='';
      clear(e.text||'已重新监听',false);
      if(!listening) ui.notify(e.text,'warning');
    } else if(e.kind==='result' && active && active.job===e.job && active.waiter?.id===e.id) {
      const waiter=active.waiter;
      active.waiter=undefined;
      if(waiter.action==='begin') active.origin=e.target;
      if(waiter.action==='open') transition={from:active.origin,to:e.target,time:Date.now()};
      waiter.resolve(e);
    } else if(e.kind==='cancel' && active && active.job===e.job) {
      clear(e.text,false);
      ui.notify(e.text,'warning');
    } else if(listening && e.session===session && ['partial','final','discard'].includes(e.kind)) {
      interpreter.accept(e);
    }
  }
  return {receive,info,idle,
    desktop(command,signal) {
      if(!command?.trim() || command.length>160 || /[\x00-\x1f]/.test(command)) return Promise.reject(new Error('请给出简短的单行指令。'));
      const cancel=()=>{if(active?.external) clear('Agent 已取消操作');};
      return new Promise((resolve,reject)=>{
        signal?.throwIfAborted();
        enqueue(command,'',false,{resolve,reject});
        signal?.addEventListener('abort',cancel,{once:true});
      }).finally(()=>signal?.removeEventListener('abort',cancel));
    },
    dispose() {disposed=true;listening=false;clear('语音组件已关闭');}
  };
}
