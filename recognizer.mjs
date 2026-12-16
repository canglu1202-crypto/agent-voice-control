import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import sherpa from 'sherpa-onnx-node';

export function makeDecoder(send) {
  const recognizer=new sherpa.OnlineRecognizer({
    featConfig:{sampleRate:16000,featureDim:80},
    modelConfig:{transducer:{encoder:'models/encoder.int8.onnx',decoder:'models/decoder.onnx',
      joiner:'models/joiner.int8.onnx'},tokens:'models/tokens.txt',numThreads:2,provider:'cpu',debug:0},
    decodingMethod:'greedy_search',enableEndpoint:1,
    rule1MinTrailingSilence:2.4,rule2MinTrailingSilence:0.48,rule3MinUtteranceLength:32
  });
  let stream,epoch=-1,partial='',stamp,frames=0;
  return ({kind,session,pcm,target})=>{
    if(kind==='reset' || session!==epoch) {
      stream=recognizer.createStream();
      partial=''; stamp=undefined; frames=0; epoch=session;
    }
    if(!pcm) return;
    const bytes=Buffer.from(pcm,'base64');
    if(!bytes.length || bytes.length%2 || bytes.length>6400) throw Error('Invalid PCM');
    const samples=new Float32Array(bytes.length/2);
    for(let i=0;i<samples.length;i++) samples[i]=bytes.readInt16LE(i*2)/32768;
    stream.acceptWaveform({samples,sampleRate:16000});
    frames+=samples.length;
    while(recognizer.isReady(stream)) {
      recognizer.decode(stream);
      const text=recognizer.getResult(stream).text.trim().replace(/\s+/g,'');
      if(text && text!==partial) {
        stamp??=target;
        send({kind:'partial',session,text,target:stamp});
        partial=text;
      }
      if(recognizer.isEndpoint(stream)) {
        if(text || partial) send({kind:frames>=32*16000?'discard':'final',session,text:text||partial,target:stamp});
        recognizer.reset(stream); partial=''; stamp=undefined; frames=0;
      }
    }
  };
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const write=data=>process.stdout.write(JSON.stringify(data)+'\n');
  const decode=makeDecoder(write);
  write({kind:'loaded'});
  for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) decode(JSON.parse(line));
}
