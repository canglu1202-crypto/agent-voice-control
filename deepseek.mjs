import {MODEL} from './engine.mjs';

// Minimal compatible adapter for MCP clients without a Pi model registry.
export function deepseekRegistry(key) {
  const baseUrl='https://api.deepseek.com';
  const model={id:MODEL,baseUrl,input:['text','image']};
  return {
    find:(provider,id)=>provider==='deepseek' && id===MODEL?model:undefined,
    getApiKeyAndHeaders:async()=>({ok:!!key,apiKey:key}),
    async complete(_,context,options) {
      const content=context.messages[0].content.map(c=>c.type==='image'?
        {type:'image_url',image_url:{url:'data:'+c.mimeType+';base64,'+c.data}}:c);
      const body=options.onPayload({model:MODEL,temperature:0,max_tokens:options.maxTokens,
        messages:[{role:'system',content:context.systemPrompt},{role:'user',content}]});
      const response=await fetch(baseUrl+'/chat/completions',{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:options.signal});
      if(!response.ok) return {stopReason:'error',errorMessage:String(response.status)};
      const text=(await response.json()).choices?.[0]?.message?.content;
      if(!text) throw new Error('DeepSeek 没有返回可用动作。');
      return {content:[{type:'text',text}],stopReason:'stop'};
    }
  };
}
