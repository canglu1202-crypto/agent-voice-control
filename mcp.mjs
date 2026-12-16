import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {connect} from './bridge.mjs';
import {deepseekRegistry} from './deepseek.mjs';

const tools=[
  ['voice_start','Prepare local Mandarin voice control. The user must press Ctrl+Alt+Space on the Windows desktop to enable the microphone.'],
  ['voice_status','Check local listening, execution, pending confirmations and queue length. No audio or screen content returned.'],
  ['voice_stop','Immediately stop voice control and desktop actions, clear the queue and release the microphone.'],
  ['desktop_command','Ask DeepSeek Flash to perform one user-authorized Windows foreground task. Requires local keyboard confirmation before screen access.',true]
].map(([name,description,task])=>({name,description,inputSchema:{
  type:'object',properties:task?{command:{type:'string',minLength:1,maxLength:160}}:{},
  required:task?['command']:[],additionalProperties:false
}}));
const send=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
const requests=new Map();
let service,initialized=false;
async function open() {
  if(!process.env.DEEPSEEK_API_KEY) throw Error('请为 MCP 服务配置 DEEPSEEK_API_KEY。');
  if(process.platform!=='win32') throw Error('需要 Windows x64。');
  if(!service) {
    const exe=fileURLToPath(new URL('./PiVoice.exe',import.meta.url));
    const instance=connect(exe,deepseekRegistry(process.env.DEEPSEEK_API_KEY),
      {setStatus(){},notify(){}},()=>{if(service===instance) service=undefined;});
    service=instance;
  }
  const live=service;
  await live.ready;
  if(live!==service) throw Error('已停止。');
  return live;
}
function shutdown() {service?.close();service=undefined;}
export async function invoke(name,args,signal) {
  if(!tools.some(t=>t.name===name)) throw Error('Unknown tool');
  if(!args || typeof args!=='object' || Array.isArray(args) ||
     Object.keys(args).some(k=>k!=='command'||name!=='desktop_command')) throw Error('参数不正确。');
  if(name==='voice_status') return service?.info()??{listening:false,busy:false,confirming:false,queued:0};
  if(name==='voice_stop') {shutdown();return '已停止并释放麦克风。';}
  if(name==='desktop_command' && typeof args.command!=='string') throw Error('command 必须是文字。');
  const live=await open();
  signal.throwIfAborted();
  if(name==='voice_start') return live.info().listening?'正在连续监听。':'已准备就绪，请在 Windows 按 Ctrl + Alt + 空格开启连续语音。';
  return live.desktop(args.command,signal);
}
async function handle(r) {
  if(!r || r.jsonrpc!=='2.0'||typeof r.method!=='string')
    return send({id:r?.id??null,error:{code:-32600,message:'Invalid Request'}});
  const {id,method,params={}}=r;
  if(id===undefined) {
    if(method==='notifications/cancelled') requests.get(params?.requestId)?.abort();
    return;
  }
  const result=value=>send({id,result:value});
  if(method==='initialize') {
    initialized=true;
    const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
    return result({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
      capabilities:{tools:{}},serverInfo:{name:'agent-voice-control',version:'0.2.0'}});
  }
  if(method==='ping') return result({});
  if(!initialized) return send({id,error:{code:-32002,message:'Initialize first'}});
  if(method==='tools/list') return result({tools});
  if(method!=='tools/call') return send({id,error:{code:-32601,message:'Method not found'}});
  if(!tools.some(t=>t.name===params?.name) || requests.has(id))
    return send({id,error:{code:-32602,message:'Invalid params'}});
  const abort=new AbortController();
  requests.set(id,abort);
  try {
    const data=await invoke(params.name,params.arguments??{},abort.signal);
    result({content:[{type:'text',text:typeof data==='string'?data:JSON.stringify(data)}]});
  } catch(error) {
    result({isError:true,content:[{type:'text',text:String(error.message).slice(0,180)}]});
  } finally {requests.delete(id);}
}

const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{
  try {void handle(JSON.parse(line));} catch {send({id:null,error:{code:-32700,message:'Parse error'}});}
});
input.on('close',shutdown);
process.once('SIGINT',()=>{input.close();shutdown();});
process.once('SIGTERM',()=>{input.close();shutdown();});
