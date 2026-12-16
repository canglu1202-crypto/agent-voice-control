import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {fileURLToPath} from 'node:url';
import {connect} from './bridge.mjs';
import {credentials} from './engine.mjs';

const owner = Symbol.for('pi-voice.windows.active');
const state = globalThis as typeof globalThis & {[owner]?: ReturnType<typeof connect>};
export default function voice(pi:ExtensionAPI) {
  let mine:typeof state[typeof owner];
  pi.registerCommand('voice', {
    description:'开启连续语音 · 说停下打断 · Ctrl+Alt+空格暂停或恢复 · /voice off 关闭',
    handler: async (args,ctx)=>{
      const arg=args.trim().toLowerCase();
      if(arg==='off') {
        state[owner]?.close();
        ctx.ui.notify('Pi Voice 已关闭。','info');
        return;
      }
      if(arg) {ctx.ui.notify('输入 /voice 启用，/voice off 关闭。','info');return;}
      if(process.platform!=='win32') {ctx.ui.notify('此版本需要 Windows。','error');return;}
      if(process.env.PI_WEB_HOSTNAME && !['127.0.0.1','localhost','::1','[::1]'].includes(process.env.PI_WEB_HOSTNAME)) {
        ctx.ui.notify('请从本机回环地址启动 Pi Web。','error');return;
      }
      try {
        await credentials(ctx.modelRegistry);
        if(state[owner]) {
          if(!state[owner].info().listening) state[owner].resume();
          ctx.ui.notify('连续语音已开启，Esc 暂停。','info');return;
        }
        ctx.ui.notify('正在加载本地中文识别。开启后持续监听，指令文字及需要的前台窗口截图会交给 DeepSeek。','info');
        const exe=fileURLToPath(new URL('./PiVoice.exe',import.meta.url));
        mine=connect(exe,ctx.modelRegistry,ctx.ui,()=>{
          if(state[owner]===mine) delete state[owner];
          mine=undefined;
        },{listen:true});
        state[owner]=mine;
        await mine.ready;
      } catch(e) {ctx.ui.notify((e as Error).message,'error');}
    }
  });
  pi.on('session_shutdown',()=>{mine?.close();});
}
