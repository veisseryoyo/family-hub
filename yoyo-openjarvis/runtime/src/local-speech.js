import {LOCAL_SPEECH_DEADLINE_MS} from './voice-deadline.js';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {accessSync,constants,statSync} from 'node:fs';
import {join} from 'node:path';
const script=fileURLToPath(new URL('../speech/local.py',import.meta.url));
const transcribeFiles=['ggml-tiny.en.bin'];
const speakFiles=['en_US-ljspeech-medium.onnx','en_US-ljspeech-medium.onnx.json'];
function speechError(message){return Object.assign(Error(message),{status:503,component:'speech'});}
export function localSpeech({python='python3',modelDir='/models'}={}){
 const filesReady=names=>names.every(name=>{
  const path=join(modelDir,name);
  try{const info=statSync(path);if(!info.isFile()||!info.size)return false;accessSync(path,constants.R_OK);return true;}
  catch{return false;}
 });
 const canTranscribe=()=>filesReady(transcribeFiles),canSpeak=()=>filesReady(speakFiles);
 const available=()=>canTranscribe()&&canSpeak();
 function invoke(mode,input,signal){
  if(signal?.aborted)return Promise.reject(signal.reason);
  if(mode==='transcribe'?!canTranscribe():!canSpeak())return Promise.reject(speechError(`The local ${mode==='transcribe'?'Whisper':'Piper'} model files are missing, empty, or unreadable.`));
  return new Promise((resolve,reject)=>{
   const p=spawn(python,[script,mode],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH,LOCAL_SPEECH_MODELS:modelDir,OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2',PYTHONDONTWRITEBYTECODE:'1'}});
   let chunks=[],n=0,done=false;
   const stop=()=>p.kill('SIGKILL');
   function finish(err,val){if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',stop);if(err)reject(err);else resolve(val);}
   const timer=setTimeout(()=>{stop();finish(signal?.aborted?signal.reason:speechError('Local speech timed out. Check Umbrel CPU and memory.'));},LOCAL_SPEECH_DEADLINE_MS);
   signal?.addEventListener('abort',stop,{once:true});
   p.stdin.on('error',()=>{});p.stdin.end(input);
   p.stdout.on('data',c=>{n+=c.length;if(n>8_000_000){p.kill('SIGKILL');finish(speechError('Local speech output was too large.'));}else chunks.push(c);});
   p.on('error',()=>finish(signal?.aborted?signal.reason:speechError('Could not start the local speech engine.')));
   p.on('close',code=>{if(signal?.aborted)finish(signal.reason);else if(code===0)finish(null,Buffer.concat(chunks));else finish(speechError('Local speech did not finish. Check the installed model files and runtime.'));});
  });
 }
 return {available, canTranscribe, canSpeak, async transcribe(pcm,{signal}={}){let data;try{data=JSON.parse((await invoke('transcribe',pcm,signal)).toString('utf8'));}catch(err){if(signal?.aborted)throw signal.reason;throw err.status?err:speechError('Local Whisper could not read the recording.');}return typeof data.transcript==='string'?data.transcript.slice(0,6000):'';},async speak(text,{signal}={}){const wav=await invoke('speak',text,signal);if(wav.length<45||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw speechError('Local Piper did not return valid audio.');return wav;}};
}
