import {createServer} from 'node:http';
import {createServer as createHttpsServer} from 'node:https';
import {isIPv4,BlockList} from 'node:net';
import {readFile} from 'node:fs/promises';
import {createVerify, createHash, timingSafeEqual} from 'node:crypto';
import {isValidTimeZone} from './src/upstream/timezone.js';
import {workspace,workspaceExpired} from './src/google.js';
import {writeApprovalFlow} from './src/approval.js';
import {DEFAULT_LOCAL_MODEL,makeLocalBrain,readPcm} from './src/local-brain.js';
import {localSpeech} from './src/local-speech.js';
import {clientDisconnect} from './src/client-disconnect.js';
import {voiceTimingHeader} from './src/voice-timing.js';
import {checkLanCertificate} from './src/lan-certificate.js';
import {randomBytes} from 'node:crypto';
import release from './package.json' with {type:'json'};
const e=process.env;
const args=process.argv.slice(2), checkConfig=args.length===1&&args[0]==='--check-config';
if(args.length&&!checkConfig)throw Error('Usage: node serve.js [--check-config]');
const project=e.FIREBASE_PROJECT_ID?.trim()||'';
let origin;
try{origin=new URL(e.APP_ORIGIN||'http://localhost:8196');}
catch{throw Error('Set APP_ORIGIN to a valid HTTPS origin or HTTP localhost.');}
const requestedDomain=e.FIREBASE_AUTH_DOMAIN?.trim()||`${project}.firebaseapp.com`;
const firebaseAppId=e.FIREBASE_APP_ID?.trim(),firebaseApiKey=e.FIREBASE_WEB_API_KEY?.trim();
const firebaseConfigured=/^[a-z0-9][a-z0-9-]{2,60}$/.test(project)&&/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/i.test(requestedDomain)&&!!firebaseAppId&&!!firebaseApiKey;
const firebaseSettingsPresent=!!(project||e.FIREBASE_AUTH_DOMAIN?.trim()||firebaseAppId||firebaseApiKey||e.ALLOWED_FIREBASE_UID?.trim());
const authDomain=firebaseConfigured?requestedDomain:'accounts.google.com';
if(origin.origin!==(e.APP_ORIGIN||'http://localhost:8196') || (!['localhost','127.0.0.1'].includes(origin.hostname) && origin.protocol!=='https:')) throw Error('Set APP_ORIGIN to an HTTPS origin or localhost.');
const paths=new Map([['/','index.html'],['/index.html','index.html'],['/app.js','app.js'],['/app.js.LEGAL.txt','app.js.LEGAL.txt'],['/styles.css','styles.css'],['/icon.svg','icon.svg'],['/icon-192.png','icon-192.png'],['/icon-512.png','icon-512.png'],['/manifest.webmanifest','manifest.webmanifest']]);
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',txt:'text/plain; charset=utf-8',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
const configuredPort=e.PORT||'8196';
if(!/^[1-9][0-9]{0,4}$/.test(configuredPort)||Number(configuredPort)>65535)throw Error('Set PORT to a valid TCP port.');
const port=Number(configuredPort);
if(port===11435)throw Error('PORT 11435 is reserved for local Ollama.');
if(Number(origin.port||(origin.protocol==='https:'?443:80))!==port)throw Error('APP_ORIGIN must use the same port as PORT.');
const demo=e.JARVIS_DEMO==='1';
const digest = x => createHash('sha256').update(x).digest();
const lan = e.JARVIS_LAN==='1';
if(e.LAN_HOUSEHOLD_GUEST&&!['0','1'].includes(e.LAN_HOUSEHOLD_GUEST))throw Error('Set LAN_HOUSEHOLD_GUEST to 0 (login on) or 1 (trusted household LAN only).');
const guest=e.LAN_HOUSEHOLD_GUEST==='1';
if(guest&&(!lan||demo||firebaseSettingsPresent))throw Error('Household guest access requires LAN HTTPS, no Firebase settings, and sample mode off.');
const host=e.HOST||'127.0.0.1';
const privateRanges=new BlockList();
for (const [base,prefix] of [['10.0.0.0',8],['172.16.0.0',12],['192.168.0.0',16]]) privateRanges.addSubnet(base,prefix,'ipv4');
let lanRange, lanHash, tls;
if (lan) {
 if(origin.protocol!=='https:'||!isIPv4(host)||!privateRanges.check(host,'ipv4')||!e.LAN_CIDR||(!guest&&(!e.LAN_USER||e.LAN_USER.includes(':')||!(e.LAN_PASSWORD?.length>=20)))) throw Error('LAN profile requires HTTPS, a private IPv4 bind address, trusted LAN CIDR, username, and long password.');
 const [base,prefix,...rest]=e.LAN_CIDR.split('/');
 if(!isIPv4(base)||!/^\d{1,2}$/.test(prefix||'')||Number(prefix)<16||Number(prefix)>30||rest.length||!privateRanges.check(base,'ipv4')) throw Error('Set LAN_CIDR to your trusted private subnet, for example a /24.');
 if(guest&&Number(prefix)<24)throw Error('Household guest access requires a trusted LAN subnet from /24 to /30.');
 lanRange=new BlockList();lanRange.addSubnet(base,Number(prefix),'ipv4');
 if(!lanRange.check(host,'ipv4'))throw Error('The bind address must be in LAN_CIDR.');
 if(!guest)lanHash=digest(`${e.LAN_USER}:${e.LAN_PASSWORD}`);
 let cert,key;
 try{[cert,key]=await Promise.all([readFile(e.TLS_CERT_PATH||'/tls/fullchain.pem'),readFile(e.TLS_KEY_PATH||'/tls/privkey.pem')]);}
 catch{throw Error('Could not read both LAN TLS files. Check the mount and file permissions.');}
 checkLanCertificate({origin:origin.origin,certificate:cert,key});
 tls={cert,key,minVersion:'TLSv1.2'};
}
if(!lan&&!['localhost','127.0.0.1'].includes(origin.hostname))throw Error('Network access requires the authenticated LAN profile.');
if(!lan&&origin.protocol!=='http:')throw Error('The loopback profile uses HTTP. Use the LAN profile for HTTPS.');
if(!lan&&host!=='127.0.0.1')throw Error('The loopback profile must bind only to 127.0.0.1.');
const provider='ollama';
const voiceModel=e.LOCAL_LLM_MODEL||DEFAULT_LOCAL_MODEL;
const speech=localSpeech({python:e.LOCAL_SPEECH_PYTHON,modelDir:e.LOCAL_SPEECH_MODELS,piperScale:e.PIPER_LENGTH_SCALE,piperVoice:e.PIPER_VOICE});
const voiceApi=makeLocalBrain({model:voiceModel,speech});
const config={version:release.version,localMode:true,voiceAvailable:!demo,voiceModel,speechModel:'Piper (local)',speechVoice:speech.voiceLabel,speechLengthScale:speech.lengthScale,lanGuest:guest,firebase:firebaseConfigured&&!demo?{projectId:project,apiKey:firebaseApiKey,appId:firebaseAppId,authDomain}:null,firebaseStatus:!firebaseSettingsPresent?'not-configured':firebaseConfigured?'configured':'incomplete',provider,model:voiceModel,demo};
let cached={}, until=0, verifyPending=null, active=false, lastStart=0,lastTranscribeStart=0;
const speechSlots=new Map();
const parsePart = s=>JSON.parse(Buffer.from(s,'base64url').toString('utf8'));
async function authorize(h) {
 if (!firebaseConfigured||!e.ALLOWED_FIREBASE_UID||typeof h!=='string'||!/^Bearer [\w.-]{100,8192}$/.test(h)) return false;
 try {
  const parts=h.slice(7).split('.');if(parts.length!==3)return false;
  const [a,b,sig]=parts;
  const header=parsePart(a), p=parsePart(b), now=Math.floor(Date.now()/1000);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||p.aud!==project||p.iss!==`https://securetoken.google.com/${project}`||p.sub!==e.ALLOWED_FIREBASE_UID||!Number.isInteger(p.exp)||p.exp<=now||!Number.isInteger(p.iat)||p.iat>now+30||!Number.isInteger(p.auth_time)||p.auth_time>now+30||p.firebase?.sign_in_provider!=='google.com') return false;
  if(Date.now()>=until){
   verifyPending??=(async()=>{const r=await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',{redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error(); cached=await r.json();until=Date.now()+Math.min(21600,Number(/max-age=(\d+)/.exec(r.headers.get('cache-control')||'')?.[1]||60))*1000;})().finally(()=>{verifyPending=null;});
   await verifyPending;
  }
  if(!Object.hasOwn(cached,header.kid))return false;
  if(!createVerify('RSA-SHA256').update(`${a}.${b}`).verify(cached[header.kid],Buffer.from(sig,'base64url')))return false;
  const subject=p.firebase?.identities?.['google.com']?.[0];
  return typeof subject==='string'&&subject.length>0?{uid:p.sub,subject}:false;
 } catch {return false;}
}
const approvals=writeApprovalFlow({makeWorkspace:workspace,googleSubject:async token=>{
 const r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(r.status===401)throw workspaceExpired();
 if(!r.ok)return null;
 return (await r.json()).sub;
}});
async function body(req,max=32768){let size=0, data=[];for await(const c of req){size+=c.length;if(size>max)throw Error('Request too large.');data.push(c);}return JSON.parse(Buffer.concat(data).toString('utf8'));}
const voiceComponent=err=>['speech','model','recording','conversation'].includes(err.component)?{component:err.component}:{};
function headers(res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 const allowGoogle=firebaseConfigured&&!demo;
 const scripts=allowGoogle?' https://apis.google.com':'';
 const frames=allowGoogle?`https://${authDomain} https://accounts.google.com`:"'none'";
 const connections=allowGoogle?` https://*.googleapis.com https://docs.googleapis.com https://accounts.google.com https://${authDomain}`:'';
 res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self'${scripts}; style-src 'self'; media-src 'self' blob:; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; frame-src ${frames}; connect-src 'self'${connections}`);
 res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');res.setHeader('Permissions-Policy','microphone=(self), camera=(), geolocation=()');
 if(origin.protocol==='https:')res.setHeader('Strict-Transport-Security','max-age=86400');
}
async function handler(req,res){
 headers(res); const send=(code,val)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(val));};
 if(lan){
  const peer=req.socket.remoteAddress;
  if(!isIPv4(peer)||!lanRange.check(peer,'ipv4'))return send(403,{error:'This service is restricted to its home LAN.'});
 }
 if(guest&&['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto','x-real-ip'].some(name=>Object.hasOwn(req.headers,name)))return send(403,{error:'Household guest access is for direct LAN connections only.'});
 if(req.headers.host!==origin.host) return send(421,{error:'Open the configured app URL.'});
 if(lan&&!guest){
  const basic=/^Basic ([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization||'');
  if(!basic||!timingSafeEqual(digest(Buffer.from(basic[1],'base64')),lanHash)){
   res.setHeader('WWW-Authenticate','Basic realm="OpenJarvis home", charset="UTF-8"');
   return send(401,{error:'Sign in to the home app.'});
  }
 }
 try{
  if(req.method==='GET'&&req.url==='/healthz')return send(200,{status:'ok'});
  if(req.method==='GET'&&req.url==='/config.json'){
   const localTranscriptionAvailable=speech.canTranscribe(),localSynthesisAvailable=speech.canSpeak();
   return send(200,{...config,localSpeechAvailable:localTranscriptionAvailable&&localSynthesisAvailable,localTranscriptionAvailable,localSynthesisAvailable,...(demo?{localModelStatus:'demo',localModelDigest:null}:await voiceApi.inventory())});
  }
  if(req.method==='POST'&&['/api/converse','/api/speak','/api/transcribe'].includes(req.url)){
   if(demo)return send(503,{error:'Local conversation is disabled in sample mode.'});
   if(req.headers.origin!==origin.origin||req.headers['content-type']!=='application/json')return send(403,{error:'Open the local app to request a reply.'});
   const uid=guest?`household-peer:${req.socket.remoteAddress}`:'host-authorized-local-chat';
   let input;try{input=await body(req,req.url==='/api/speak'?4096:2_800_000);if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}catch{return send(400,{error:'Invalid voice request or recording too large.'});}
   const signal=clientDisconnect(res);if(signal.aborted)return;
   for(const [id,x] of speechSlots)if(x.until<=Date.now())speechSlots.delete(id);
   if(req.url==='/api/speak'){
    const slot=speechSlots.get(input.id);
    if(!slot||slot.uid!==uid)return send(403,{error:'That spoken reply expired. Its text is still in the transcript.'});
    if(active)return send(429,{error:'The local voice engine is busy. The reply text is in the transcript.'});
    active=true;speechSlots.delete(input.id);
    try{const started=performance.now();const wav=await voiceApi.speak({text:slot.text,uid,signal});if(signal.aborted)return;
     res.setHeader('Server-Timing',voiceTimingHeader({synthesis:performance.now()-started}));res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.byteLength});return res.end(wav);}catch(err){if(signal.aborted)return;return send(err.status||502,{error:err.status?err.message:'Could not generate spoken audio.',...voiceComponent(err)});}
    finally{active=false;}
   }
   if(req.url==='/api/transcribe'){
    if(Object.keys(input).length!==1||!Object.hasOwn(input,'clip'))return send(400,{error:'Only a recording can be transcribed here.',component:'recording'});
    if(active)return send(429,{error:'The previous local turn is still finishing. Try again shortly.',recordingNotProcessed:true});
    if(Date.now()-lastTranscribeStart<1200)return send(429,{error:'Wait a moment before transcribing another recording.',recordingNotProcessed:true});
    active=true;lastTranscribeStart=Date.now();
    try{
     const started=performance.now();
     const transcript=await speech.transcribe(readPcm(input.clip),{signal});
     if(signal.aborted)return;
     res.setHeader('Server-Timing',voiceTimingHeader({transcription:performance.now()-started}));
     return send(200,{transcript});
    }catch(err){if(signal.aborted)return;return send(err.status||502,{error:err.status?err.message:'Local transcription did not finish.',...voiceComponent(err)});}
    finally{active=false;}
   }
   const {clip=null,message='',memory=[],history=[],timeZone='UTC',spokenReply=true}=input;
   if(typeof spokenReply!=='boolean'||(!clip&&(typeof message!=='string'||!message.trim()))||(clip&&(typeof clip!=='object'||Array.isArray(clip)))||typeof timeZone!=='string'||timeZone.length>80||!isValidTimeZone(timeZone)||!Array.isArray(memory)||memory.length>8||memory.some(v=>typeof v!=='string'||v.length>1500)||!Array.isArray(history)||history.length>8||history.some(h=>!h||!['user','assistant'].includes(h.role)||typeof h.text!=='string'||h.text.length>2000))return send(400,{error:'Invalid conversation data.'});
   const rejectedRecording=clip?{recordingNotProcessed:true}:{};
   if(active)return send(429,{error:'The previous local turn is still finishing. Try again shortly.',...rejectedRecording});
   if(Date.now()-lastStart<1200)return send(429,{error:'Wait a moment before starting another local turn.',...rejectedRecording});
   active=true;lastStart=Date.now();
   try{
    const timings={};const plan=await voiceApi.converse({clip,message,memory,history,timeZone,uid,signal,timings});
    if(signal.aborted)return;
    let speechId=null;
    if(spokenReply&&!plan.noSpeech&&speech.canSpeak()){
     speechId=randomBytes(24).toString('base64url');
     if(speechSlots.size>=20)speechSlots.delete(speechSlots.keys().next().value);
     speechSlots.set(speechId,{text:plan.reply.slice(0,1600),uid,until:Date.now()+90000});
    }
    const timing=voiceTimingHeader(timings);if(timing)res.setHeader('Server-Timing',timing);
    return send(200,{...plan,speechId});
   }catch(err){
    if(signal.aborted)return;
    const recoverable=(err.component==='conversation'&&err.status===413)||(err.component==='model'&&err.status===504);
    const draft=clip&&recoverable&&typeof err.transcript==='string'?{transcript:err.transcript}:{};
    return send(err.status||502,{error:err.status?err.message:'The local speech engine or API model did not complete this turn.',...voiceComponent(err),...draft});
   }finally{active=false;}
  }
  if(req.method==='POST'&&['/api/review','/api/decide'].includes(req.url)){
   if(demo)return send(503,{error:'Live Workspace writes are disabled in sample mode.',notApplied:true});
   const user=req.headers.origin===origin.origin&&req.headers['content-type']==='application/json'&&await authorize(`Bearer ${req.headers['x-firebase-token']||''}`);
   if(!user)return send(403,{error:'Sign in with the allowed Google account.',notApplied:true});
   const token=req.headers['x-workspace-token'];
   if(typeof token!=='string'||token.length>4096||!/^[-_.~+/=\w]{8,4096}$/.test(token))return send(403,{error:'Connect Workspace first.',notApplied:true});
   let input;try {input=await body(req);if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}catch{return send(400,{error:'Invalid request.',notApplied:true});}
   const payload={action:input.action,id:input.id,decision:input.decision,token,...user};
   try {return send(200,await (req.url==='/api/review'?approvals.prepare(payload):approvals.decide(payload)));}
   catch(err){return send(err.status||400,{error:err.message||'The Workspace request did not finish.',notApplied:err.notApplied===true,...(err.workspaceExpired?{workspaceExpired:true}:{})});}
  }
  if(req.method==='POST'&&req.url==='/api/plan')return send(503,{error:'Use the local chat endpoint.'});
  if(req.method==='GET'&&paths.has(req.url)){
   const file=paths.get(req.url), bytes=await readFile(new URL(`./public/${file}`,import.meta.url));
   res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)]});return res.end(bytes);
  }
  return send(404,{error:'Not found.'});
 }catch{return send(500,{error:'Server could not complete this request.'});}
}
const limits={requestTimeout:30000,headersTimeout:10000};
if(checkConfig){
 console.log(`OpenJarvis ${release.version}: ${lan?(guest?'household guest LAN HTTPS':'authenticated LAN HTTPS'):'desktop loopback HTTP'} settings valid${demo?' (sample mode)':''}.`);
 if(lan)console.log('LAN certificate and key match the configured origin.');
 console.log(`Selected Ollama model: ${voiceModel}. Ollama was not contacted.`);
 console.log(`Speech files: Whisper ${speech.canTranscribe()?'readable':'not ready'}; Piper ${speech.canSpeak()?'readable':'not ready'}.`);
 console.log(`Piper pace: ${speech.lengthScale===1?'normal':`${speech.lengthScale.toFixed(2)}× duration`}.`);
 console.log('No server started. This does not test port availability, phone trust, network access or a real reply.');
}else{
 const server=lan?createHttpsServer({...limits,...tls},handler):createServer(limits,handler);
 server.listen(port,host,()=>console.log(`OpenJarvis API Edition: ${origin.origin}${demo?' (sample workspace)':''}`));
}
