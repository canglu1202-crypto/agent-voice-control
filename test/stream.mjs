import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {makeDecoder} from '../recognizer.mjs';
import {createInterpreter} from '../speech.mjs';

const events=[],commands=[],stops=[];
let now=0;
const interpreter=createInterpreter({
  submit:(text,_,correction)=>commands.push({text,correction,at:now}),
  interrupt:(text,pause)=>stops.push({text,pause,at:now}),preview(){},discard(){throw Error('Unexpected cutoff');}
});
const decode=makeDecoder(e=>{events.push({...e,at:now});interpreter.accept(e);});
function feed(block) {
  for(let i=0;i<block.length;i+=1280) {
    const frame=block.subarray(i,i+1280);
    now+=frame.length/32;
    decode({session:1,target:'fixture',pcm:frame.toString('base64')});
  }
}
const play=id=>{feed(readFileSync('.work/phrase'+id+'.pcm'));feed(Buffer.alloc(40000));};
feed(Buffer.alloc(32000*12));
assert.equal(commands.length,0);
play(4);
assert.equal(commands[0]?.text,'打开记事本');
assert.equal(commands[1]?.text,'输入春天来了');
assert.ok(commands[0].at<events.find(e=>e.kind==='final').at);
play(2);
assert.equal(stops.length,1);
play(3);
assert.equal(commands.at(-1).correction,true);
assert.equal(commands.at(-1).text,'改成输入夏天来了');
play(6);
assert.equal(stops.at(-1).pause,true);
console.log({simulatedAudioMs:now,commands,stops});
