const stop=/^(?:(?:请|先|马上|给我)?(?:停下(?:来)?|停止(?:操作|执行)?|停一停|别动|等一下|取消(?:操作)?|停住|住手|暂停|不要执行|算了)|停)$/;
const pause=/^(?:关闭|结束|暂停|停止)(?:语音|监听|听写|录音)(?:模式|监听)?$/;
const revise=/^(?:不对|错了|说错了|重新来|改成|改为|换成|更正|纠正|等一下改|不要了改)/;
const connector=/(?:然后|接下来|再帮我|下一步)/;
const standalone=/^(?:请|帮我|请帮我)?(?:打开(?:记事本|计算器|画图|资源管理器|浏览器|谷歌浏览器)|向?[上下]滚动(?:一页)?|往[上下]翻(?:一页)?|翻到(?:顶部|底部)|新建标签页)$/;

export function createInterpreter({submit,interrupt,preview,discard}) {
  let committed='',held=false,ignore=false;
  function reset() {committed=''; held=false; ignore=false;}
  function accept({kind,text='',target}) {
    if(kind==='discard') {reset();discard('指令太长，请在句间稍停。');return;}
    const final=kind==='final';
    const full=text.replace(/[，。？！、,.!?\s]/g,'').replace(/^部队(?=改成|换成|改为)/,'不对')
      .replace(/^((?:向|往)?[上下](?:滚动|翻))一夜$/,'$1一页');
    if(!full) {if(final) reset();return;}
    if(!full.startsWith(committed)) {
      if(!ignore) interrupt('识别内容已修正，已清空待执行动作。');
      ignore=true;
    }
    if(!ignore) {
      let piece=full.slice(committed.length);
      if(pause.test(piece)) {
        interrupt('已暂停监听',true);
        ignore=true;
      } else if(stop.test(piece) || revise.test(piece) || /^(?:停下|停止|取消)/.test(piece)) {
        if(!held) {held=true;interrupt('已中断，继续听…');}
      }
      if(!ignore) {
        if(!final) preview(text);
        // Commit only complete, low-risk clauses before a spoken conjunction.
        const match=piece.match(connector);
        if(match && standalone.test(piece.slice(0,match.index)) && !held) {
          submit(piece.slice(0,match.index),target,false);
          committed+=piece.slice(0,match.index+match[0].length);
          piece=full.slice(committed.length);
        }
        if(final && piece && !stop.test(piece)) {
          if(!/^(?:不对|错了|改成|换成|说错了|更正|纠正|重新来)$/.test(piece))
            submit(piece,target,held);
        }
      }
    }
    if(final) reset();
  }
  return {accept,reset};
}
