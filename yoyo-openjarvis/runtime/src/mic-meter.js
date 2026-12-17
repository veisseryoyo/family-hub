// Optional, same-stream visual feedback. Never connect mic audio to speakers.
export function watchMic(stream, paint) {
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx)return ()=>{};
  let context,source,analyser,tick,stopped=false;
  const stop=()=>{
    if(stopped)return;
    stopped=true;
    clearTimeout(tick);
    try{source?.disconnect();}catch{}
    if(context&&context.state!=='closed')void context.close().catch(()=>{});
  };
  try{
    context=new AudioCtx();analyser=context.createAnalyser();analyser.fftSize=512;
    source=context.createMediaStreamSource(stream);source.connect(analyser);
    const samples=new Uint8Array(analyser.fftSize);
    if(context.state!=='running')void context.resume().catch(stop);
    const next=()=>{
      if(stopped)return;
      if(context.state==='running'){analyser.getByteTimeDomainData(samples);paint(samples);}
      tick=setTimeout(next,55);
    };
    next();
  }catch{stop();}
  return stop;
}

export function micTrace(samples){
  const cells=52,step=Math.floor(samples.length/cells);
  if(step<1)return '';
  return Array.from({length:cells},(_,i)=>{
    let peak=0;
    for(let j=0;j<step;j++)peak=Math.max(peak,Math.abs(samples[i*step+j]-128)/128);
    const h=Math.max(.6,Math.min(16,peak*26));
    const x=i*4.7+.6;
    return `M${x.toFixed(1)} ${(17-h).toFixed(1)}v${(2*h).toFixed(1)}`;
  }).join(' ');
}
