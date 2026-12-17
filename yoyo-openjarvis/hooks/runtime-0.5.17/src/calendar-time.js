// A datetime-local value is a wall clock reading, not an instant. Compare
// against offsets around that date in the chosen zone before writing.
const hour=3_600_000, minute=60_000;
const pad=n=>String(n).padStart(2,'0');
export function calendarZone(value){
 const zone=typeof value==='string'?value.trim():'';
 if(zone.length>80||!(zone==='UTC'||/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/.test(zone)))throw Error('Enter a time zone such as Europe/London or UTC.');
 try{new Intl.DateTimeFormat('en-US',{timeZone:zone});}catch{throw Error('Time zone not recognized. Use a name such as Europe/London or UTC.');}
 return zone;
}
export function calendarTimeChoices(value,zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'){
 const bad=()=>Error('Enter a valid date and time.');
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)||value.startsWith('0000-'))throw bad();
 const nominal=Date.parse(`${value}:00Z`);
 if(!Number.isFinite(nominal)||new Date(nominal).toISOString().slice(0,16)!==value)throw bad();
 const format=new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{timeZone:calendarZone(zone),year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 function wallAt(timestamp){
  const f=Object.fromEntries(format.formatToParts(timestamp).map(p=>[p.type,p.value]));
  return `${f.year.padStart(4,'0')}-${f.month}-${f.day}T${f.hour}:${f.minute}:${f.second}`;
 }
 const offsets=new Set();
 for(let i=-36;i<=36;i+=6){
  const instant=nominal+i*hour;
  const offset=(Date.parse(`${wallAt(instant)}Z`)-instant)/minute;
  if(Number.isInteger(offset))offsets.add(offset);
 }
 const matching=[...offsets].filter(offset=>wallAt(nominal-offset*minute)===`${value}:00`);
 if(!matching.length)throw Error('This local time does not exist or cannot be represented. Choose another time in the selected time zone.');
 return matching.sort((a,b)=>b-a).map(offset=>{
  const abs=Math.abs(offset);
  return `${value}:00${offset<0?'-':'+'}${pad(Math.floor(abs/60))}:${pad(abs%60)}`;
 });
}
export function localCalendarTime(value,zone){
 const choices=calendarTimeChoices(value,zone);
 if(choices.length!==1)throw Error('This local time occurs twice. Choose which occurrence you mean.');
 return choices[0];
}


// All-day dates are calendar labels, not midnight UTC instants. Timed
// results include the actual offset so repeated local times stay distinct.
export function calendarStartLabel(start, zone, locale){
 if(typeof start?.dateTime==='string'){
  const instant=new Date(start.dateTime);
  if(!Number.isFinite(instant.getTime())||!/(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(start.dateTime))return 'Start time unavailable';
  try{return new Intl.DateTimeFormat(locale,{timeZone:zone,year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'shortOffset'}).format(instant);}
  catch{return `${instant.toISOString().slice(0,16).replace('T',' ')} UTC`;}
 }
 if(typeof start?.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(start.date))return `${start.date} (all day)`;
 return 'Start time unavailable';
}
