let audio, url;
export function halt(){if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio=null;}if(url){URL.revokeObjectURL(url);url=null;}}
export function makeSound(blob,onEnd=()=>{}){halt();url=URL.createObjectURL(blob);audio=new Audio(url);audio.addEventListener('ended',onEnd);return audio;}
export function asBase64(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error('Could not read the recording.'));r.onload=()=>resolve(String(r.result).split(',')[1]);r.readAsDataURL(blob);});}
export async function toProviderClip(blob){
 const C=window.AudioContext||window.webkitAudioContext, Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
 if(!C||!Offline)throw Error('This browser cannot prepare microphone audio. Try Chrome or Safari.');
 const context=new C();let decoded;
 try{decoded=await context.decodeAudioData(await blob.arrayBuffer());}catch{throw Error('The recording could not be decoded. Try a longer recording.');}finally{await context.close().catch(()=>{});}
 if(decoded.duration<.15)throw Error('Record a little longer, then send.');
 const offline=new Offline(1,Math.max(1,Math.floor(Math.min(decoded.duration,20)*24000)),24000);
 const src=offline.createBufferSource();src.buffer=decoded;src.connect(offline.destination);src.start();
 const samples=(await offline.startRendering()).getChannelData(0), raw=new ArrayBuffer(samples.length*2), writer=new DataView(raw);
 for(let i=0;i<samples.length;i++){const x=Math.max(-1,Math.min(1,samples[i]));writer.setInt16(i*2,x<0?x*32768:x*32767,true);}
 return {mimeType:'audio/pcm',audio:await asBase64(new Blob([raw]))};
}
