import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createController} from './controller.mjs';

export function connect(exe,registry,ui,onClose,{listen=false,observe,root=dirname(fileURLToPath(import.meta.url))}={}) {
  const options={cwd:root,stdio:['pipe','pipe','ignore'],
    env:Object.fromEntries(['SystemRoot','WINDIR','USERPROFILE','LOCALAPPDATA','APPDATA','TMP','TEMP','PATH']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))};
  const decoder=spawn(process.execPath,[join(root,'recognizer.mjs')],{...options,windowsHide:true});
  const host=spawn(exe,[],{...options,windowsHide:false});
  let closing=false,loaded=false,hardware,booted=false,exits=0;
  let resolveReady,rejectReady;
  const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
  const send=(p,e)=>{if(!closing && p.stdin.writable) p.stdin.write(JSON.stringify(e)+'\n');};
  const write=e=>send(host,e);
  const ctl=createController({write,registry,ui,observe});
  const timer=setTimeout(()=>fail('启动超时，请检查本地模型和运行库。'),30000);
  function close() {
    if(closing) return;
    clearTimeout(timer);
    ctl.dispose();
    write({action:'quit'});
    closing=true;
    rejectReady(new Error('组件已退出'));
    for(const p of [host,decoder]) {
      p.stdin.end();
      setTimeout(()=>{if(p.exitCode===null && p.signalCode===null) p.kill();},1500).unref();
    }
  }
  function fail(reason) {
    if(closing) return;
    rejectReady(new Error(reason));
    if(booted) ui.notify(reason,'error');
    close();
  }
  function route(e) {
    if(e.kind==='pcm') {
      if(decoder.stdin.writableLength>150000) {write({action:'pause'});ui.notify('识别延迟过大，已暂停。','warning');return;}
      send(decoder,e);return;
    }
    if(e.kind==='error') {fail(e.text);return;}
    if(e.kind==='ready') hardware=e;
    if(e.kind==='loaded') loaded=true;
    if(hardware && loaded && !booted) {
      booted=true;clearTimeout(timer);
      ctl.idle();
      write({action:'boot',listen});
      if(!hardware.formatOK) ui.notify('请检查默认麦克风及 16 kHz 音频支持。','warning');
      resolveReady();
    }
    if(e.kind==='paused'||e.kind==='listening') send(decoder,{kind:'reset',session:e.session});
    ctl.receive(e);
    observe?.(e);
  }
  for(const p of [host,decoder]) {
    const issue=p===host?'桌面组件退出，请检查安装与快捷键占用。':'本地识别器退出，请检查模型和 Node.js 依赖。';
    p.on('error',()=>fail(issue));
    p.stdin.on('error',()=>fail(issue));
    p.once('close',()=>{
      fail(issue);
      if(++exits===2) {onClose();try{ui.setStatus('pi-voice',undefined);}catch{}}
    });
    const lines=createInterface({input:p.stdout,crlfDelay:Infinity});
    lines.on('line',line=>{
      if(closing) return;
      try {route(JSON.parse(line));} catch{fail(issue);}
    });
  }
  return {ready,close,desktop:ctl.desktop,info:ctl.info,resume:()=>write({action:'resume'}),
    ...(observe?{test:write}:{})};
}
