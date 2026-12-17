// Only these local stage durations are exposed. No contents, IDs or network logging.
const stages=Object.freeze({transcription:'Transcription',model:'Model',synthesis:'Speech'});
const isDuration=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=120000;
export function voiceTimingHeader(values){
 return Object.keys(stages).filter(k=>isDuration(values[k])).map(k=>`${k};dur=${Math.round(values[k])}`).join(', ');
}
export function voiceTimingValues(header){
 const values={};
 if(typeof header!=='string')return values;
 for(const part of header.split(',')){
  const m=/^\s*(transcription|model|synthesis);dur=([0-9]{1,6})\s*$/.exec(part);
  if(m&&isDuration(Number(m[2])))values[m[1]]=Number(m[2]);
 }
 return values;
}
export function describeVoiceTiming(values){
 return Object.keys(stages).filter(k=>isDuration(values[k])).map(k=>`${stages[k]} ${(values[k]/1000).toFixed(1)} s`).join(' · ');
}
