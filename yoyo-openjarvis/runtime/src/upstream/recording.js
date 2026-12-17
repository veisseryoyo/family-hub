// SPDX-License-Identifier: Apache-2.0
// Adapted from OpenJarvis frontend/src/hooks/useSpeech.ts, revision
// 17e9a265e9d64273fcb1f17873fc70e032347472. React refs/state replaced with
// an explicit recorder session; added supported format choice, bounds and cancel.
const formats=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus','audio/ogg'];
function captureFormat(env){
 const recorder=env.MediaRecorder;
 if(typeof env.navigator?.mediaDevices?.getUserMedia!=='function'||typeof recorder!=='function'||typeof recorder.isTypeSupported!=='function')return '';
 return formats.find(type=>recorder.isTypeSupported(type))||'';
}
export function microphoneSetupProblem(env=globalThis){
 if(env.isSecureContext===false)return 'Open your private HTTPS or desktop localhost address to use the microphone. You can still type.';
 if(!captureFormat(env))return 'Recording is not supported in this browser. Try Chrome or Safari, or type here.';
 return '';
}
const micError=(message,captureIssue='MIC UNAVAILABLE')=>Object.assign(Error(message),{captureIssue});
export function microphoneFailure(error){
 switch(error?.name){
  case 'NotAllowedError':
  case 'PermissionDeniedError':return micError('Microphone access was blocked. Check this site’s microphone permission and your device’s privacy settings, then try again.','MIC BLOCKED');
  case 'NotFoundError':
  case 'DevicesNotFoundError':return micError('No microphone was found. Connect or select a microphone, then try again.');
  case 'NotReadableError':
  case 'TrackStartError':return micError('The microphone could not start. Check whether another app is using it, then try again.');
  case 'SecurityError':return micError('This browser blocked recording. Open the private HTTPS or desktop localhost address and check its permissions.','MIC BLOCKED');
  default:return micError('Could not start the microphone. Check your microphone and try again.');
 }
}
export const RECORDING_LIMIT_MS=20000;
export async function startRecording({maxMs=RECORDING_LIMIT_MS,onAutoStop=()=>{},onFault=()=>{},signal}={}) {
 const problem=microphoneSetupProblem();
 if(problem)throw micError(problem);
 const chosen=captureFormat(globalThis);
 let stream;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});}catch(error){throw microphoneFailure(error);}
 let recorder;
 const release=()=>stream.getTracks().forEach(track=>track.stop());
 if(signal?.aborted){release();throw new DOMException('Microphone request canceled.','AbortError');}
 try{recorder=new MediaRecorder(stream,{mimeType:chosen,audioBitsPerSecond:48000});}catch(e){release();throw microphoneFailure(e);}
 let resolve, reject, drop=false, settled=false, timer, bytes=0;
 const tracks=stream.getAudioTracks();
 const chunks=[], result=new Promise((ok,fail)=>{resolve=ok;reject=fail;});
 result.catch(()=>{});
 const stop=(cancel=false)=>{
  drop||=cancel;
  if(!settled&&recorder.state==='recording')recorder.stop();
  return result;
 };
 recorder.ondataavailable=e=>{if(!drop&&e.data.size>0){bytes+=e.data.size;if(bytes>2_000_000){stop(true);onAutoStop();}else chunks.push(e.data);}};
 const clean=()=>{
  clearTimeout(timer);
  for(const track of tracks){track.removeEventListener('mute',fault);track.removeEventListener('ended',fault);}
  recorder.onerror=null;
  release();
 };
 const fault=()=>{
  if(settled)return;
  settled=true;drop=true;chunks.length=0;
  if(recorder.state!=='inactive'){try{recorder.stop();}catch{}}
  clean();reject(Error('The microphone stopped unexpectedly.'));onFault();
 };
 recorder.onerror=fault;
 for(const track of tracks){track.addEventListener('mute',fault,{once:true});track.addEventListener('ended',fault,{once:true});}
 recorder.onstop=()=>{
  if(settled)return;
  settled=true;clean();resolve(drop||!chunks.length?null:new Blob(chunks,{type:(recorder.mimeType||chosen).split(';')[0]}));chunks.length=0;
 };
 let endsAt;
 try{recorder.start(250);endsAt=performance.now()+maxMs;timer=setTimeout(()=>{stop();onAutoStop();},maxMs);}catch(e){settled=true;clean();throw microphoneFailure(e);}
 return {stop,stream,endsAt};
}
