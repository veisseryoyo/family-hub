import {browserVoiceDeadline} from './voice-deadline.js';
import {MAX_CURRENT_TEXT,CURRENT_TEXT_TOO_LONG} from './turn-limits.js';
import {connectFirebase} from './firebase.js';
import {workspace} from './google.js';
import {submitReviewedWrite,partialWorkspaceReceipt} from './workspace-receipt.js';
import {actionName,isWrite,validateAction} from './actions.js';
import {sampleWorkspace} from './demo.js';
import {startRecording,RECORDING_LIMIT_MS,microphoneSetupProblem} from './upstream/recording.js';
import {makeSound,halt,toProviderClip} from './sound.js';
import {watchMic,micTrace} from './mic-meter.js';
import {turnMemory} from './turn-memory.js';
import {calendarTimeChoices,calendarStartLabel,calendarZone} from './calendar-time.js';
import {deviceTimeZone} from './upstream/timezone.js';
import {voiceTimingValues,describeVoiceTiming} from './voice-timing.js';
const $=s=>document.querySelector(s);
const thread=$('#thread'), hero=$('#hero'), review=$('#review'), msg=$('#message'), freshChat=$('#fresh-chat');
let cfg, fb, account, token, demoReq, playbackBlocked=false, samples=[], busy=false, history=[], recorder=null, state='idle', player=null, modelWorked=false, speechWorked=false, modelIssue=false, speechIssue=false;
let setupVersionChanged=false,setupReadFailed=false,playbackAttempt=null;
let activeReply,lastVoiceTiming={},lastTurnNotes=null,retryAudio,retryAudioTimer;
const transcriptReview=$('#transcript-review'),transcriptDraft=$('#transcript-draft'),reviewTranscriptMode=$('#review-transcript-mode');
reviewTranscriptMode.checked=false;
const quietReplies=$('#quiet-replies');quietReplies.checked=false;
const holdKeyMode=$('#hold-key-mode');holdKeyMode.checked=false;let holdingCaptureKey=false;
let meterStop=()=>{}, captureEpoch=0, pendingCapture, heldRecording, micIssue='', micIssueMessage='';
const trace=$('#mic-trace'), recordingClock=$('#recording-clock');
let recordingClockTimer;
const limitSeconds=RECORDING_LIMIT_MS/1000;
function showRecordingClock(session){
 const update=()=>{recordingClock.textContent=`${Math.max(0,Math.ceil((session.endsAt-performance.now())/1000))}s left`;};
 update();recordingClock.hidden=false;recordingClockTimer=setInterval(update,250);
}
function stopMeter(){meterStop();meterStop=()=>{};trace.replaceChildren();trace.setAttribute('hidden','');clearInterval(recordingClockTimer);recordingClock.hidden=true;recordingClock.textContent='';}
const ready=()=>!!(cfg?.voiceAvailable&&!cfg.demo&&!setupVersionChanged&&!setupReadFailed);
const canChat=()=>ready()&&cfg.localModelStatus==='configured';
const hasWhisper=()=>cfg?.localTranscriptionAvailable??cfg?.localSpeechAvailable??false;
const hasPiper=()=>cfg?.localSynthesisAvailable??cfg?.localSpeechAvailable??false;
const canRecord=()=>canChat()&&hasWhisper()&&!microphoneSetupProblem();
const stateNames={setup:'INITIALIZING',permission:'MIC PERMISSION',recording:'LISTENING',held:'RECORDING READY',working:'PROCESSING',speaking:'SPEAKING'};
const describe={setup:'Checking your home server setup…',idle:'Tap the microphone, speak in English, then tap again to send.',recording:`Listening. Tap the microphone to send, or discard the recording. Recording stops at ${limitSeconds} seconds.`,working:'Thinking…',speaking:'Tap the core to interrupt and talk, or stop playback.',permission:'Waiting for microphone permission…'};
function setState(next,override){state=next;$('#reactor').dataset.state=next;$('#voice-state').textContent=override||(next==='idle'&&micIssueMessage)||describe[next];refresh();}
const feedback=s=>$('#status').textContent=s;
function elt(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
let followThread=true;
const threadAtEnd=()=>thread.scrollHeight-thread.scrollTop-thread.clientHeight<24;
thread.addEventListener('scroll',()=>{followThread=threadAtEnd();},{passive:true});
window.addEventListener('resize',()=>{if(followThread)thread.scrollTop=thread.scrollHeight;},{passive:true});
function bubble(who,text){const e=elt('article',undefined,`bubble ${who==='You'?'user':''}`);e.append(elt('strong',who),elt('div',text));e.lastChild.dir='auto';if(who==='You'||who==='Jarvis'){e.dataset.chat='true';document.body.classList.add('chat-started');}const follow=threadAtEnd();thread.append(e);if(follow)thread.scrollTop=thread.scrollHeight;return e;}
const incompleteGoogleSetup=()=>cfg?.firebaseStatus==='incomplete'&&!cfg.demo;
function refresh(){
 const modelReady=cfg?.localModelStatus==='configured';
 const speechReady=hasWhisper()||hasPiper();
 const browserMicProblem=canChat()&&hasWhisper()?microphoneSetupProblem():'';
 $('#state-title').textContent=stateNames[state]??(setupVersionChanged?'RELOAD REQUIRED':setupReadFailed?'RECHECK SETUP':!cfg?'SETUP UNAVAILABLE':cfg.demo?'SAMPLE MODE':modelIssue?'MODEL ERROR':!modelReady?(cfg.localModelStatus==='model-missing'?'MODEL NOT INSTALLED':'MODEL OFFLINE'):speechIssue?'SPEECH ERROR':browserMicProblem?'MIC UNAVAILABLE':micIssue?micIssue:canRecord()?'STANDING BY':hasPiper()?'TYPE TO JARVIS':'TEXT ONLY');
 $('#mode').textContent=setupReadFailed?'Local setup could not be verified':cfg?.demo?'Sample Workspace only':cfg?.verificationFixture?'Controlled voice test':(modelIssue||ready()&&!modelReady)?'Local model needs attention':speechIssue?(modelReady?'English text available · speech needs attention':'Local speech needs attention'):browserMicProblem?'Browser recording unavailable':micIssue?'English text available · microphone needs attention':canRecord()?(hasPiper()?'English voice ready':'English mic ready · text replies'):canChat()?(hasPiper()?'Type a message · spoken replies':'Text ready · speech offline'):account?'Voice not configured':'Private setup required';
 const fixture=cfg?.verificationFixture===true;
 const proven=!fixture&&modelReady&&modelWorked&&!modelIssue;
 $('#status-summary').textContent=setupReadFailed?'Local setup needs a recheck':proven&&speechWorked&&speechReady&&!speechIssue?'Speech & model local':speechIssue?'Local speech needs attention':proven?'Model ran locally':speechWorked&&speechReady?'Speech ran locally':cfg?.demo?'Sample mode':modelReady?'Local setup':'Local setup needed';
 $('#status-dot').dataset.active=String(proven||(!speechIssue&&speechReady&&speechWorked));
 $('#settings-open').hidden=setupVersionChanged||setupReadFailed||!(fb||cfg?.demo||incompleteGoogleSetup());
 const si=$('#speech-indicator'), mi=$('#model-indicator'), ti=$('#voice-timing');
 const version=$('#app-version');
 version.hidden=typeof cfg?.version!=='string'||!/^\d+\.\d+\.\d+$/.test(cfg.version);
 version.textContent=version.hidden?'':`Home app version: ${cfg.version}`;
 const selectedModel=$('#selected-model');selectedModel.hidden=!ready();
 selectedModel.textContent=selectedModel.hidden?'':`Selected Ollama model: ${cfg.voiceModel}`;
 const pace=$('#speech-pace'), scale=cfg?.speechLengthScale;
 pace.hidden=!ready()||!hasPiper()||typeof scale!=='number'||!Number.isFinite(scale)||scale<1||scale>1.35;
 pace.textContent=pace.hidden?'':`Piper pace: ${scale===1?'normal':`slower (${scale.toFixed(2)}× duration)`}`;
 const voice=$('#speech-voice');voice.hidden=!ready()||!hasPiper()||typeof cfg?.speechVoice!=='string';
 voice.textContent=voice.hidden?'':`Piper voice: ${cfg.speechVoice}`;
 $('#household-mode').hidden=cfg?.lanGuest!==true;
 const fingerprint=$('#model-fingerprint');
 fingerprint.hidden=!canChat()||typeof cfg.localModelDigest!=='string'||!/^[a-f0-9]{64}$/.test(cfg.localModelDigest);
 fingerprint.textContent=fingerprint.hidden?'':`Installed model fingerprint: ${cfg.localModelDigest.slice(0,12)}`;
 const timingCopy=describeVoiceTiming(lastVoiceTiming);
 ti.hidden=!timingCopy||fixture;ti.textContent=timingCopy?`Last turn on server: ${timingCopy}`:'';
 const ni=$('#memory-readout');
 ni.hidden=!account||lastTurnNotes===null;
 ni.textContent=ni.hidden?'':`Saved notes included: ${lastTurnNotes} (last model turn)`;
 si.textContent=speechIssue?'Speech: last request failed':!speechReady?'Local speech: not installed':hasWhisper()!==hasPiper()?(hasWhisper()?'Whisper ready · Piper not installed':'Piper ready · Whisper not installed'):speechWorked?'Speech: ran locally':'Local speech: files installed';
 si.dataset.tested=String(speechWorked&&speechReady&&!speechIssue);
 mi.textContent=fixture?'Text model: test fixture only':modelIssue?'Local model: last turn failed':!ready()?'Local chat: disconnected':modelReady?(modelWorked?'Local model: replied this session':'Local model: installed, not yet verified'):cfg.localModelStatus==='model-missing'?'Local model: not installed':'Local Ollama: not connected';
 mi.dataset.tested=String(proven);
 mi.dataset.fixture=String(fixture);
 $('#voice-disclosure').textContent=ready()&&!modelReady?'Local chat unavailable · Microphone off':canRecord()&&(quietReplies.checked||!hasPiper())?'Text replies only · Microphone available':canChat()&&hasPiper()&&!hasWhisper()?'Spoken replies · Microphone off':canChat()&&!speechReady?(!fixture&&modelWorked?'Text only · AI-generated replies · Microphone off':'Text only · Microphone off'):!fixture&&modelWorked?'Synthetic voice · AI-generated replies · No always-on mic':'English voice · No always-on mic';
 $('#account').textContent=cfg?.demo?'Sample Workspace only, no live voice or model.':account?`${account.email||'Google user'} · ${token?'Workspace connected':'Workspace not connected'}`:fb?'Sign in only for Google and saved memory.':incompleteGoogleSetup()?'Optional Google setup is incomplete. Local chat does not need it.':'Firebase not configured.';
 const recordingLocked=state==='recording'||state==='permission'||!!heldRecording;
 $('#sign-in').hidden=!fb||!!account;
 $('#sign-out').hidden=!account;
 $('#workspace').hidden=!account;
 $('#workspace').textContent=token?'Reconnect Workspace':'Connect Google Workspace';
 $('#model-note').textContent=cfg?.demo?'Use the Workspace buttons for local test data.':cfg?.voiceAvailable?`Local chat only: ${cfg.voiceModel}. Cloud model: not connected. ${cfg.localSpeechAvailable?'Local speech files installed.':'Local speech files missing.'}${account?` Account UID: ${account.uid}`:''}`:'Local chat is off.';
 for(const el of document.querySelectorAll('#sign-in,#sign-out,#workspace,[data-action],#memory-button,#manual-workspace,#send,#memo-form button[type=submit]'))el.disabled=busy||recordingLocked;
 if(incompleteGoogleSetup())for(const el of document.querySelectorAll('[data-action],#memory-button,#manual-workspace'))el.disabled=true;
 if(setupVersionChanged||setupReadFailed)for(const el of document.querySelectorAll('#sign-in,#sign-out,#workspace,[data-action],#memory-button,#manual-workspace,#memo-form button[type=submit]'))el.disabled=true;
 $('#send').disabled ||= !canChat();
 const hasChat=!!thread.querySelector('[data-chat]');
 $('#open-fresh-chat').hidden=!hasChat;
 $('#open-fresh-chat').disabled=busy||recordingLocked;
 $('#copy-chat').hidden=!hasChat;
 $('#copy-chat').disabled=busy||recordingLocked;
 if(!hasChat){$('#copy-chat-status').hidden=true;$('#copy-chat-status').textContent='';}
 $('#mic').disabled=!canRecord()||busy||state==='permission'||!!heldRecording;
 $('#mic').setAttribute('aria-label',state==='recording'?(reviewTranscriptMode.checked?'Stop recording and review':'Stop recording and send'):state==='speaking'?'Interrupt and start recording':'Start recording');
 const cancelVoice=$('#cancel-voice');
 cancelVoice.hidden=state!=='permission'&&state!=='recording'&&!heldRecording;
 cancelVoice.textContent=state==='permission'?'Cancel microphone request':'Discard recording';
 $('#use-held-recording').hidden=state!=='held'||!heldRecording?.blob;
 $('#use-held-recording').textContent=heldRecording?.retryKind==='notes'?'Retry with saved notes':heldRecording?.retryKind==='busy'?'Retry recording':reviewTranscriptMode.checked?'Review recording':'Send recording';
 $('#review-transcript-setting').hidden=!canRecord();
 reviewTranscriptMode.disabled=busy||recordingLocked;
 $('#hold-key-setting').hidden=!canRecord();holdKeyMode.disabled=busy||recordingLocked;
 $('#quiet-replies-setting').hidden=!canChat()||!hasPiper();quietReplies.disabled=busy||recordingLocked;
 $('#cancel-reply').hidden=state!=='working'||!activeReply;
 $('#cancel-reply').textContent=activeReply?.phase==='transcribing'?'Cancel transcription':'Cancel reply';
 $('#play').hidden=!player||!playbackBlocked||!!playbackAttempt||state==='speaking';
 $('#retry-audio').hidden=busy||state!=='idle'||!retryAudio||retryAudio.until<=Date.now();
 $('#stop-play').hidden=!player||state!=='speaking';
 const needsVisibleSetup=setupVersionChanged||setupReadFailed||!cfg||modelIssue||speechIssue||!modelReady||!cfg.localSpeechAvailable;
 $('#retry-voice').hidden=cfg?.demo||state!=='idle'||busy||!needsVisibleSetup;
 $('#retry-voice').textContent=setupVersionChanged?'Reload app':'Check local setup';
 $('#status-check-setup').hidden=!cfg||cfg.demo||needsVisibleSetup;
 $('#status-check-setup').disabled=busy||state!=='idle';
 $('#hero').dataset.phase=state;
 if(state==='idle'&&browserMicProblem)$('#voice-state').textContent=browserMicProblem;
 if(state==='idle'&&$('#voice-state').textContent===describe.idle&&canChat()&&!canRecord())$('#voice-state').textContent=hasPiper()?'Type a message for a spoken reply. Install Whisper to use the microphone.':'Text is ready. Install the home speech files to use the mic.';
 if(state==='idle'&&ready()&&!modelReady)$('#voice-state').textContent=cfg.localModelStatus==='model-missing'?`Ollama does not list ${cfg.voiceModel}. Pull that tag on your home server, then check local setup.`:'Local Ollama is not reachable. Check it on your home server, then check local setup.';
 if(state==='idle'&&!ready())$('#voice-state').textContent=setupVersionChanged?'The home app version changed. Copy any draft or transcript you want to keep before reloading.':setupReadFailed?'The setup check did not finish. Check local setup again before using chat.':cfg?.demo?'Voice is off in sample mode. No recording is sent.':cfg?'Local voice is not ready. Check the home server setup.':'Setup did not load. Check your home server, then try again.';
}
async function run(fn){if(busy)return;busy=true;refresh();feedback('');try{await fn();}catch(e){if(e?.workspaceExpired)token=undefined;feedback(e?.message||'Something went wrong.');}finally{busy=false;refresh();}}
function clearPrivate(){clearHeldRecording();token=undefined;account=undefined;history=[];lastVoiceTiming={};lastTurnNotes=null;clearPlayback();modelWorked=false;speechWorked=false;modelIssue=false;speechIssue=false;micIssue='';micIssueMessage='';setState('idle');thread.replaceChildren();document.body.classList.remove('chat-started');followThread=true;hero.hidden=false;$('#notes').replaceChildren();msg.value='';}
$('#copy-chat').onclick=async()=>{
 const status=$('#copy-chat-status');status.hidden=false;
 const lines=[...thread.querySelectorAll('article[data-chat]')].map(row=>`${row.firstElementChild.textContent}: ${row.lastElementChild.textContent}`);
 if(!lines.length){status.textContent='No chat to copy.';return;}
 try{
  await navigator.clipboard.writeText(lines.join('\n\n'));
  status.textContent='Chat copied to clipboard.';
 }catch{status.textContent='Clipboard access was blocked. You can select and copy the visible text instead.';}
};
$('#open-fresh-chat').onclick=()=>{freshChat.returnValue='cancel';freshChat.showModal();};
freshChat.addEventListener('close',()=>{
 if(freshChat.returnValue!=='reset')return;
 history=[];lastVoiceTiming={};lastTurnNotes=null;clearPlayback();msg.value='';
 for(const node of thread.querySelectorAll('[data-chat]'))node.remove();
 document.body.classList.remove('chat-started');
 followThread=true;thread.scrollTop=thread.scrollHeight;
 setState('idle','Fresh chat started. Saved notes stay available.');feedback('');msg.focus();
});
function askReview(a,target,zone){
 return new Promise(resolve=>{
  $('#review-label').textContent=cfg?.demo?'SAMPLE WORKSPACE · NO GOOGLE CHANGES':'GOOGLE WORKSPACE';
  $('#review-title').textContent=actionName(a.kind);
  const display={...a.args};
  if(target)display.name=target.name;
  if(a.kind==='drive_trash')display.effect='Move to Google Drive Trash. This is not permanent deletion.';
  if(a.kind==='calendar_create'){
   display.start=a.args.start.replace('T',' ');display.end=a.args.end.replace('T',' ');
   if(zone)display['time zone']=zone;
   display.calendar='Primary Google Calendar; no guests.';
  }
  $('#review-details').textContent=Object.entries(display).map(([k,v])=>`${k}: ${v}`).join('\n\n')||'Read the list and show results here. Results are not sent to the model.';
  $('#approve').textContent=a.kind==='drive_trash'?'Move to trash':a.kind.endsWith('_list')||a.kind==='docs_read'?'Show results':'Approve';
  review.returnValue='cancel';review.addEventListener('close',()=>resolve(review.returnValue==='approve'),{once:true});review.showModal();
 });
}
function result(a,r){
 const rows=r.files??r.items;
 if(!rows){bubble('Workspace',partialWorkspaceReceipt(r)||({drive_trash:`Moved to trash: ${r.name||a.args.id}`,docs_read:`${r.title}\n\n${r.text}`,docs_append:'Text appended.'}[a.kind]||`Created ${r.name||r.title||r.summary||a.args.title||'item'}${r.id?`\nID: ${r.id}`:''}.`));return;}
 const follow=threadAtEnd();
 const node=bubble('Workspace',r.nextPageToken?`Showing the first ${rows.length} results.`:rows.length?`${rows.length} result${rows.length===1?'':'s'}.`:'No results.');
 const calendarZone=a.kind==='calendar_list'?deviceTimeZone():null;
 const list=elt('div',undefined,'results');
 if(calendarZone&&rows.length)list.append(elt('p',`Device time zone: ${calendarZone}`,'calendar-result-zone'));
 node.append(list);
 for(const item of rows){
  list.append(elt('div',`${item.name||item.summary||'Untitled'}${calendarZone?` · ${calendarStartLabel(item.start,calendarZone)}`:''}${item.name?`\nID: ${item.id}`:''}`));
  if(item.id&&item.name){
   if(item.mimeType==='application/vnd.google-apps.document'){const open=elt('button','Read document');open.onclick=()=>run(()=>act({kind:'docs_read',args:{id:item.id}}));list.append(open);}
   if(item.mimeType!=='application/vnd.google-apps.folder'){const trash=elt('button','Review move to trash');trash.onclick=()=>run(()=>act({kind:'drive_trash',args:{id:item.id}}));list.append(trash);}
  }
 }
 if(follow)thread.scrollTop=thread.scrollHeight;
}
async function writeRequest(route,payload){
 const r=await fetch(route,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Firebase-Token':await fb.idToken(),'X-Workspace-Token':token},body:JSON.stringify(payload),signal:AbortSignal.timeout(payload.decision==='cancel'?8000:55000)});
 const output=await r.json();
 if(!r.ok){
  if(r.status===401&&output.workspaceExpired===true)token=undefined;
  throw Object.assign(Error(output.error||'Could not complete the Workspace request.'),{notApplied:output.notApplied===true});
 }
 return output;
}
async function act(input,{zone}={}){
 const a=validateAction(input);
 if(!cfg?.demo&&!token)throw Error('Connect Google Workspace first.');
 if(!cfg.demo&&isWrite(a.kind)){
  const prepared=await writeRequest('/api/review',{action:a});
  const reviewed=validateAction(prepared.action);
  const confirmed=await askReview(reviewed,prepared.target,zone);
  const outcome=await submitReviewedWrite(payload=>writeRequest('/api/decide',payload),{id:prepared.id,action:reviewed,confirmed});
  if(outcome.state==='canceled'){feedback('Canceled. No change was approved.');return;}
  if(outcome.state==='unknown'){feedback(outcome.message);return;}
  result(reviewed,outcome.result);return;
 }
 const access=workspace(cfg.demo?'fake-token':token,cfg.demo?demoReq:fetch);
 const r=await access.approve(a,(reviewed,target)=>askReview(reviewed,target,zone));if(!r){feedback('Canceled. Nothing changed.');return;} result(a,r);
}
async function getNotes(){return cfg?.demo?[...samples]:fb&&account?fb.list():[];}
function drawNotes(notes){const container=$('#notes');container.replaceChildren();for(const n of notes){
 const row=elt('div',undefined,'note'), text=elt('span',n.text), del=elt('button','Forget');text.dir='auto';row.append(text,del);container.append(row);
 del.onclick=()=>run(async()=>{
  if(!confirm('Remove this saved memory and stop using earlier chat context? Visible messages stay on the screen.'))return;
  const status=$('#memo-status');status.textContent='';
  try{if(cfg.demo)samples=samples.filter(x=>x.id!==n.id);else await fb.forget(n.id);}
  catch(e){status.textContent=e.message||'Could not confirm memory removal.';return;}
  history=[];lastTurnNotes=null;drawNotes(notes.filter(x=>x.id!==n.id));status.textContent='Memory removed. Earlier chat context will not be sent in new turns.';
 });
}if(!notes.length)container.append(elt('p','No saved memories.'));}
$('#settings-open').onclick=()=>$('#settings').showModal();
$('#sign-in').onclick=()=>run(async()=>{account=await fb.signIn(false);if(ready())setState('idle');});
$('#workspace').onclick=()=>run(async()=>{try{const s=await fb.signIn(true);account=s;token=s.token;if(!token)throw Error('Google did not grant Workspace access.');}catch(e){if(e.message.startsWith('The account changed'))clearPrivate();throw e;}});
$('#sign-out').onclick=()=>run(async()=>{await fb.signOut();clearPrivate();});
for(const b of document.querySelectorAll('[data-action]')) b.onclick=()=>run(()=>{$('#settings').close();return act({kind:b.dataset.action,args:{}});});
for(const b of document.querySelectorAll('[data-example]')) b.onclick=()=>{msg.value=b.dataset.example;msg.focus();};
function clearCalendarOccurrence(field){
 const select=$(`#manual-${field}-occurrence`);
 select.disabled=true;select.replaceChildren();$(`#manual-${field}-occurrence-row`).hidden=true;
}
function chooseCalendarOccurrence(field,choices){
 if(choices.length===1){clearCalendarOccurrence(field);return choices[0];}
 const select=$(`#manual-${field}-occurrence`), last=select.value;
 select.replaceChildren(new Option('Choose an occurrence',''));
 choices.forEach((date,index)=>select.add(new Option(`${index===0?'Earlier':index===choices.length-1?'Later':`Occurrence ${index+1}`} (UTC${date.slice(-6)})`,date)));
 select.value=choices.includes(last)?last:'';
 select.disabled=false;$(`#manual-${field}-occurrence-row`).hidden=false;
 return select.value;
}
for(const field of ['start','end'])$(`#manual-${field}`).oninput=()=>clearCalendarOccurrence(field);
$('#manual-event-zone').oninput=()=>{clearCalendarOccurrence('start');clearCalendarOccurrence('end');};
function manualKind(){
 clearCalendarOccurrence('start');clearCalendarOccurrence('end');
 const kind=$('#manual-kind').value;
 $('#manual-zone').hidden=kind!=='calendar_create';
 $('#manual-zone').textContent=`Device time zone: ${deviceTimeZone()}`;
 $('#manual-status').textContent='';
 for(const [id,show,required] of [['title',kind!=='docs_append',true],['id',kind==='docs_append',true],['text',['docs_append','drive_create','docs_create'].includes(kind),kind!=='docs_create'],['event-zone',kind==='calendar_create',true],['start',kind==='calendar_create',true],['end',kind==='calendar_create',true]]){
  $(`#manual-${id}-row`).hidden=!show;$(`#manual-${id}`).disabled=!show;$(`#manual-${id}`).required=show&&required;
 }
}
$('#manual-kind').onchange=manualKind;
$('#manual-workspace').onclick=()=>run(async()=>{
 if(!cfg.demo&&!token)throw Error('Connect Google Workspace before preparing a change.');
 $('#manual-heading').textContent=cfg.demo?'Prepare a sample change':'Prepare a Google change';
 $('#manual-form').reset();$('#manual-event-zone').value=deviceTimeZone();manualKind();$('#settings').close();$('#manual').showModal();
});
$('#manual-form').onsubmit=e=>{
 e.preventDefault();run(async()=>{
  const kind=$('#manual-kind').value, title=$('#manual-title').value.trim(), id=$('#manual-id').value.trim(), text=$('#manual-text').value;
  try{
   let args, zone;
   if(kind==='docs_append')args={id,text};
   else if(kind==='drive_folder')args={title};
   else if(kind==='calendar_create'){
    try{zone=calendarZone($('#manual-event-zone').value);}catch(error){$('#manual-event-zone').focus();throw error;}
    args={title};let missingOccurrence;
    for(const field of ['start','end']){
     try{
      const choices=calendarTimeChoices($(`#manual-${field}`).value,zone);
      args[field]=chooseCalendarOccurrence(field,choices);
      if(!args[field])missingOccurrence??=field;
     }catch(err){$(`#manual-${field}`).focus();throw Error(`${field==='start'?'Start':'End'}: ${err.message}`);}
    }
    if(missingOccurrence){$(`#manual-${missingOccurrence}-occurrence`).focus();throw Error('This local time occurs twice. Choose the earlier or later occurrence for each repeated time.');}
   }else args={title,text};
   const next=validateAction({kind,args});$('#manual').close();await act(next,{zone});
  }catch(err){$('#manual-status').textContent=err.message;if(!$('#manual').open)feedback(err.message);}
 });
};
$('#memory-button').onclick=()=>run(async()=>{if(!account&&!cfg?.demo)throw Error('Sign in with Google to use saved memory.');drawNotes(await getNotes());$('#memo-status').textContent='';$('#settings').close();$('#memory').showModal();});
$('#memo-form').onsubmit=e=>{
 e.preventDefault();run(async()=>{
  const field=$('#memo-text'),status=$('#memo-status'),draft=field.value,text=draft.trim();if(!text)return;
  status.textContent='Saving memory…';
  try{if(cfg.demo)samples.unshift({id:crypto.randomUUID(),text});else await fb.save(text);}
  catch{status.textContent='Could not confirm the save. Your draft is still here. Reopen Saved memory to check the list before retrying.';return;}
  if(field.value===draft)field.value='';
  status.textContent='Memory saved.';
  try{drawNotes(await getNotes());}
  catch{status.textContent='Memory saved. The list could not refresh. Reopen Saved memory to check it.';}
 });
};
async function voiceRequest(path,payload,signal){
 const deadline=AbortSignal.timeout(browserVoiceDeadline(path,Boolean(payload.clip)));
 let r;
 try{r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:signal?AbortSignal.any([signal,deadline]):deadline});}
 catch{
  signal?.throwIfAborted();
  throw Error(deadline.aborted?'The home app took too long to answer. Check the server and try again.':'The connection to the home app failed. Check that it is reachable and try again.');
 }
 if(!r.ok){const data=await r.json().catch(()=>null);throw Object.assign(Error(data?.error||'The voice connection failed.'),{component:data?.component,httpStatus:r.status,transcript:data?.transcript,recordingNotProcessed:r.status===429&&data?.recordingNotProcessed===true});}
 return r;
}
function rememberTurn(role,text){if(text)history=[...history,{role,text:text.slice(0,2000)}].slice(-8);}
function clearAudioRetry(){clearTimeout(retryAudioTimer);retryAudio=null;}
function clearPlayback(){clearAudioRetry();playbackAttempt=null;player=null;playbackBlocked=false;halt();}
function postponePlayback(){
 if(!player)return;
 playbackAttempt=null;player.pause();playbackBlocked=true;
 setState('idle','Audio is ready. Tap Play audio when you are ready to listen.');
}
async function playReply(){
 const current=player;if(!current||playbackAttempt)return;
 if(document.hidden){postponePlayback();return;}
 const attempt=Symbol();playbackAttempt=attempt;refresh();
 try{
  current.currentTime=0;await current.play();
  if(current!==player||playbackAttempt!==attempt)return;
  if(document.hidden){postponePlayback();return;}
  playbackAttempt=null;playbackBlocked=false;setState('speaking',canRecord()?undefined:'Stop playback, or type your next message.');
 }catch(err){
  if(current!==player||playbackAttempt!==attempt)return;
  playbackAttempt=null;playbackBlocked=err?.name==='NotAllowedError';
  if(!playbackBlocked)clearPlayback();
  setState('idle',playbackBlocked?'Browser blocked autoplay. Tap Play audio to hear this reply.':'Audio could not play. The reply is in the transcript.');
 }
}
$('#play').onclick=()=>{void playReply();};
function stopPlayback(){clearPlayback();setState('idle');}
quietReplies.onchange=()=>{
 if(quietReplies.checked&&state==='speaking')stopPlayback();
 else{if(quietReplies.checked)clearPlayback();refresh();}
};
$('#stop-play').onclick=stopPlayback;
async function waitForReplyStep(promise,signal){
 let stop;
 const canceled=new Promise((_,reject)=>{
  stop=()=>reject(signal.reason);
  if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
 });
 try{return await Promise.race([promise,canceled]);}
 finally{signal.removeEventListener('abort',stop);}
}
function stopSlowReplyCue(reply){clearTimeout(reply.slowCue);}
function waitCue(reply,phase,initial,slow){
 stopSlowReplyCue(reply);reply.phase=phase;
 setState('working',initial);
 reply.slowCue=setTimeout(()=>{
  if(activeReply===reply&&reply.phase===phase&&!reply.controller.signal.aborted&&state==='working')setState('working',slow);
 },6500);
}
async function runReply(fn,{preserveNotes=false}={}){
 const reply={controller:new AbortController(),phase:'prepare'};
 activeReply=reply;if(!preserveNotes)lastTurnNotes=null;
 try{await fn(reply);}
 catch(error){if(!reply.controller.signal.aborted){setState('idle');throw error;}}
 finally{stopSlowReplyCue(reply);if(activeReply===reply){activeReply=null;refresh();}}
}
function cancelReply(){
 const reply=activeReply;
 if(!reply||reply.controller.signal.aborted)return;
 reply.controller.abort();stopSlowReplyCue(reply);clearPlayback();
 setState('idle',reply.phase==='spoken'?'Audio canceled. The reply is in the transcript.':reply.phase==='sent'?'Stopped waiting. No new reply will appear.':reply.phase==='transcribing'?'Stopped waiting for the transcript. Nothing was sent to the model.':'Canceled before sending the chat turn.');
}
$('#cancel-reply').onclick=cancelReply;
async function converse({clip,message},reply){
 const {signal}=reply.controller,spokenReply=!quietReplies.checked;
 signal.throwIfAborted();
 if(!canChat())throw Error('Check local setup before sending a message.');
 if(fb&&account)setState('working','Loading saved notes…');
 const memory=await waitForReplyStep(turnMemory(fb,account),signal);
 signal.throwIfAborted();
 waitCue(reply,'sent',clip?'Transcribing and preparing a local reply…':'Preparing a local reply…','Still waiting for a local reply. You can cancel.');
 let r;try{r=await voiceRequest('/api/converse',{clip,message,memory,history,timeZone:deviceTimeZone(),spokenReply},signal);}catch(e){signal.throwIfAborted();if(e.component==='model')modelIssue=true;if(e.component==='speech')speechIssue=true;throw e;}
 const p=await r.json();
 signal.throwIfAborted();stopSlowReplyCue(reply);
 lastVoiceTiming=voiceTimingValues(r.headers.get('Server-Timing'));
 if(p.modelReplied===true){modelIssue=false;modelWorked=true;if(account)lastTurnNotes=memory.length;}
 if(clip&&p.transcript){speechIssue=false;speechWorked=true;}
 if(message||p.transcript)bubble('You',message||p.transcript);
 bubble('Jarvis',p.reply);reply.received=true;rememberTurn('user',message||p.transcript);rememberTurn('assistant',p.reply);
 if(!spokenReply||!p.speechId||!hasPiper()){setState('idle');return;}
 await synthesizeReply({id:p.speechId,until:Date.now()+90000},reply);
}
async function synthesizeReply(receipt,reply){
 const {signal}=reply.controller;
 waitCue(reply,'spoken','Preparing the spoken reply…','Still waiting for audio. The text reply is below.');
 try{
  const speech=await voiceRequest('/api/speak',{id:receipt.id},signal);
  const bytes=await speech.blob();signal.throwIfAborted();stopSlowReplyCue(reply);
  Object.assign(lastVoiceTiming,voiceTimingValues(speech.headers.get('Server-Timing')));
  const audio=makeSound(bytes,()=>{if(player===audio){clearPlayback();setState('idle');}});
  player=audio;speechWorked=true;speechIssue=false;
  await playReply();
 }catch(e){
  signal.throwIfAborted();
  if(e.httpStatus===429&&receipt.until>Date.now()){
   retryAudio=receipt;
   retryAudioTimer=setTimeout(()=>{clearAudioRetry();refresh();},receipt.until-Date.now());
   setState('idle','The local voice engine is busy. The reply is in the transcript.');return;
  }
  if(e.component==='speech')speechIssue=true;
  setState('idle','Audio failed. The reply is available below.');feedback(e.message);
 }
}
$('#retry-audio').onclick=()=>void run(async()=>{
 const receipt=retryAudio;clearAudioRetry();
 if(!receipt||receipt.until<=Date.now()){feedback('That spoken reply expired. Its text is still in the transcript.');return;}
 await runReply(reply=>synthesizeReply(receipt,reply),{preserveNotes:true});
});
function reviewRecognizedText(text,notice=''){
 return new Promise(resolve=>{
  const help=$('#transcript-review-help');help.textContent=notice;
  transcriptDraft.value=text;transcriptReview.returnValue='cancel';
  const onSubmit=e=>{
   if(e.submitter?.value!=='send')return;
   const value=transcriptDraft.value.trim();
   if(!value||value.length>MAX_CURRENT_TEXT){
    e.preventDefault();help.textContent=value?CURRENT_TEXT_TOO_LONG:'Enter some text to send, or choose Cancel.';transcriptDraft.focus();
   }
  };
  const form=transcriptReview.querySelector('form');form.addEventListener('submit',onSubmit);
  transcriptReview.addEventListener('close',()=>{
   const value=transcriptReview.returnValue==='send'?transcriptDraft.value.trim():'';
   transcriptDraft.value='';help.textContent='';form.removeEventListener('submit',onSubmit);resolve(value);
  },{once:true});
  transcriptReview.showModal();
 });
}
async function transcribeForReview(clip,reply){
 const {signal}=reply.controller;
 waitCue(reply,'transcribing','Transcribing on your home server…','Still waiting for the local transcript. You can cancel.');
 const response=await voiceRequest('/api/transcribe',{clip},signal).catch(e=>{
  signal.throwIfAborted();if(e.component==='speech')speechIssue=true;throw e;
 });
 const {transcript}=await response.json();
 await reviewTranscriptDraft(transcript,reply);
}
async function reviewTranscriptDraft(transcript,reply,{contextOverflow=false,modelTimeout=false}={}){
 const {signal}=reply.controller;signal.throwIfAborted();stopSlowReplyCue(reply);
 if(document.hidden){setState('idle',contextOverflow||modelTimeout?'Transcript discarded. It was not sent again.':'Transcript discarded. Nothing was sent to the model.');return;}
 if(typeof transcript!=='string'||!transcript.trim()){
  setState('idle','No words were recognized. Nothing was sent to the model.');return;
 }
 speechWorked=true;speechIssue=false;
 setState('idle','Review the transcript before sending it to the model.');
 const timeoutNotice='The local model took too long. Edit or send this transcript to try again. Nothing will resend automatically.';
 let candidate=transcript,notice=transcript.trim().length>MAX_CURRENT_TEXT?CURRENT_TEXT_TOO_LONG:contextOverflow?'The conversation was too long for the local model. Shorten this transcript, then choose Send transcript.':modelTimeout?timeoutNotice:'',attempted=contextOverflow||modelTimeout;
 for(;;){
  const text=await reviewRecognizedText(candidate,notice);signal.throwIfAborted();
  if(!text){setState('idle',attempted?'Transcript discarded. It was not sent again.':'Transcript discarded. Nothing was sent to the model.');return;}
  try{await converse({message:text},reply);return;}
  catch(error){
   signal.throwIfAborted();
   if(document.hidden||reply.received)throw error;
   stopSlowReplyCue(reply);candidate=text;attempted=true;
   notice=error.component==='model'&&error.httpStatus===504?timeoutNotice:error.component==='conversation'?'The conversation is still too long. Shorten your edited transcript further, or choose Cancel.':'No reply came back. Your edits are still here. Send transcript to try again, or choose Cancel.';
   setState('idle','Review your edited transcript or cancel.');
  }
 }
}
function clearHeldRecording(){
 if(heldRecording)clearTimeout(heldRecording.timeout);
 heldRecording=null;
}
function discardHeldRecording(notice=heldRecording?.sentToHome?'Recording discarded. No further attempt was sent.':'Recording discarded. Nothing was sent.'){
 if(!heldRecording)return;
 clearHeldRecording();setState('idle',notice);
}
async function holdRecording({atLimit=false}={}){
 const session=recorder;if(!session)return;
 recorder=null;stopMeter();
 const pending={};heldRecording=pending;
 setState('held','Closing the microphone. Nothing has been sent.');
 try{
  const blob=await session.stop();
  if(heldRecording!==pending)return;
  if(!blob||document.hidden){discardHeldRecording();return;}
  pending.blob=blob;
  pending.expiresAt=Date.now()+60000;
  pending.timeout=setTimeout(()=>{if(heldRecording===pending)discardHeldRecording('Unsent recording expired. Nothing was sent.');},60000);
  const lead=atLimit?'Recording limit reached.':'Recording stopped.';
  setState('held',`${lead} ${reviewTranscriptMode.checked?'Review':'Send'} or discard. Nothing has been sent.`);
 }catch{if(heldRecording===pending)discardHeldRecording('Microphone stopped. Nothing was sent.');}
}
const recordingExpired=pending=>pending?.sentToHome?'Recording retry expired. No further attempt was sent.':'Unsent recording expired. Nothing was sent.';
function keepRecordingForRetry(blob,retryKind,prior={}){
 const expiresAt=prior.expiresAt??Date.now()+60000,left=expiresAt-Date.now();
 if(document.hidden||left<=0)return false;
 const pending={blob,expiresAt,retryKind,sentToHome:prior.sentToHome||retryKind==='busy'};heldRecording=pending;
 pending.timeout=setTimeout(()=>{if(heldRecording===pending)discardHeldRecording(recordingExpired(pending));},left);
 const note=retryKind==='busy'?'The home app was busy and did not process the recording. Retry or discard it.':pending.sentToHome?'Saved notes did not load. No further attempt was sent. Retry or discard the recording.':'Saved notes did not load. Retry or discard the recording. Nothing was sent.';
 setState('held',note);
 return true;
}
async function sendRecording(blobPromise,prior){
 await run(()=>runReply(async reply=>{
  const {signal}=reply.controller;reply.fromRecording=true;setState('working','Preparing your recording…');
  const blob=await blobPromise;signal.throwIfAborted();
  if(!blob)throw Error('No audio was recorded.');
  const clip=await waitForReplyStep(toProviderClip(blob),signal);
  const reviewing=reviewTranscriptMode.checked;
  try{if(reviewing)await transcribeForReview(clip,reply);else await converse({clip},reply);}
  catch(error){
   signal.throwIfAborted();
   if(error.recordingNotProcessed&&keepRecordingForRetry(blob,'busy',prior))return;
   if(error.savedMemoryUnavailable&&!reviewing&&keepRecordingForRetry(blob,'notes',prior))return;
   const contextOverflow=error.component==='conversation'&&error.httpStatus===413,modelTimeout=error.component==='model'&&error.httpStatus===504;
   if(reviewing||(!contextOverflow&&!modelTimeout)||typeof error.transcript!=='string'||!error.transcript.trim())throw error;
   await reviewTranscriptDraft(error.transcript,reply,{contextOverflow,modelTimeout});
  }
 }));
}
async function finishRecording(discard=false){
 const session=recorder;if(!session)return;recorder=null;stopMeter();
 if(discard){
  try{await session.stop(true);setState('idle','Recording discarded. Nothing was sent.');}
  catch{setState('idle','Microphone stopped. Nothing was sent.');}
  return;
 }
 await sendRecording(session.stop());
}
$('#use-held-recording').onclick=()=>{
 const pending=heldRecording;if(!pending?.blob||document.hidden||busy)return;
 if(pending.expiresAt<=Date.now()){discardHeldRecording(recordingExpired(pending));return;}
 clearHeldRecording();void sendRecording(Promise.resolve(pending.blob),pending);
};
function discardCapture(){
 holdingCaptureKey=false;
 if(state==='permission'){captureEpoch++;pendingCapture?.abort();pendingCapture=null;setState('idle','Microphone request canceled. Nothing was sent.');return;}
 if(heldRecording){discardHeldRecording();return;}
 if(recorder)void finishRecording(true);
}
$('#cancel-voice').onclick=()=>{
 const awaitingPermission=state==='permission';discardCapture();
 if(awaitingPermission)$('#mic').focus({preventScroll:true});
};
$('#mic').onclick=async()=>{
 if(!canRecord()||heldRecording)return;
 if(recorder){await finishRecording();return;}
 if(player||retryAudio)clearPlayback();
 const epoch=++captureEpoch;pendingCapture=new AbortController();
 setState('permission');feedback('');
 try{
  const session=await startRecording({signal:pendingCapture.signal,onAutoStop:()=>{if(epoch===captureEpoch)void holdRecording({atLimit:true});},onFault:()=>{
   if(epoch!==captureEpoch||!recorder)return;
   holdingCaptureKey=false;recorder=null;stopMeter();setState('idle','Microphone stopped. Nothing was sent.');
  }});
  if(epoch!==captureEpoch||document.hidden){await session.stop(true);if(epoch===captureEpoch)setState('idle');return;}
  pendingCapture=null;micIssue='';micIssueMessage='';recorder=session;setState('recording',holdingCaptureKey?`Listening. Release Space to stop. Nothing sends until you choose Send or Review. Recording stops at ${limitSeconds} seconds.`:reviewTranscriptMode.checked?`Listening. Tap the microphone to transcribe locally before sending to the model. Recording stops at ${limitSeconds} seconds.`:undefined);
  showRecordingClock(session);
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');
  trace.append(path);
  meterStop=watchMic(session.stream,samples=>{trace.removeAttribute('hidden');path.setAttribute('d',micTrace(samples));});
 }catch(e){if(epoch===captureEpoch){pendingCapture=null;stopMeter();micIssue=e.captureIssue||'MIC UNAVAILABLE';micIssueMessage=e.message;setState('idle');}}
};
window.addEventListener('keyup',e=>{
 if(e.code!=='Space'||!holdingCaptureKey)return;
 e.preventDefault();holdingCaptureKey=false;
 if(state==='permission'){discardCapture();return;}
 if(recorder)void holdRecording();
});
window.addEventListener('blur',()=>{if(holdingCaptureKey)discardCapture();});
document.addEventListener('focusin',e=>{if(holdingCaptureKey&&e.target!==$('#mic')&&e.target!==document.body)discardCapture();});
window.addEventListener('keydown',e=>{
 if(holdingCaptureKey&&e.key==='Tab'){discardCapture();return;}
 if(e.code==='Space'&&holdingCaptureKey){e.preventDefault();return;}
 if(e.code==='Space'&&holdKeyMode.checked&&!e.defaultPrevented&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&e.target===$('#mic')&&(state==='idle'||state==='speaking')&&!$('#mic').disabled&&!document.querySelector('dialog[open]')){
  e.preventDefault();holdingCaptureKey=true;$('#mic').click();return;
 }
 if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open]'))return;
 if(state==='permission'||state==='recording'||state==='held'){e.preventDefault();discardCapture();}
 else if(state==='working'&&activeReply){e.preventDefault();cancelReply();}
 else if(state==='speaking'){e.preventDefault();stopPlayback();}
});
async function readConfiguration(){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),8500);
 try{
  const response=await fetch('/config.json',{signal:controller.signal,cache:'no-store'});
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!data||typeof data!=='object'||typeof data.demo!=='boolean'||typeof data.voiceAvailable!=='boolean'||typeof data.localSpeechAvailable!=='boolean'||['localTranscriptionAvailable','localSynthesisAvailable'].some(key=>Object.hasOwn(data,key)&&typeof data[key]!=='boolean')||!['configured','model-missing','offline','demo'].includes(data.localModelStatus)||typeof data.voiceModel!=='string'||!data.voiceModel.trim())throw Error();
  return data;
 }catch{
  throw Error(controller.signal.aborted?'Checking the home setup took too long. Try again when the server is reachable.':'Could not load the local setup. Check the home server and try again.');
 }finally{clearTimeout(timer);}
}
async function loadInitialConfiguration(){
 setState('setup');
 try{
  cfg=await readConfiguration();
  if(cfg.demo)demoReq=sampleWorkspace();
  else if(cfg.firebase&&window.isSecureContext){
   try{fb=connectFirebase(cfg.firebase);}catch{feedback('Local chat is available. Optional Google sign-in could not be set up.');}
  }else if(cfg.firebase)feedback('Open the app from its configured HTTPS address for Google sign-in.');
 }finally{setState('idle');}
}
const checkLocalSetup=()=>void run(async()=>{
 if(setupVersionChanged){location.reload();return;}
 if(!cfg){await loadInitialConfiguration();return;}
 setState('setup');
 let health;
 modelWorked=false;speechWorked=false;lastVoiceTiming={};lastTurnNotes=null;clearPlayback();
 try{health=await readConfiguration();}
 catch(e){setupReadFailed=true;setState('idle');throw e;}
 setupReadFailed=false;
 if(cfg.version!==health.version){
  setupVersionChanged=true;for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close('cancel');setState('idle');
  return;
 }
 cfg={...cfg,voiceModel:health.voiceModel,localSpeechAvailable:health.localSpeechAvailable,localTranscriptionAvailable:health.localTranscriptionAvailable,localSynthesisAvailable:health.localSynthesisAvailable,localModelStatus:health.localModelStatus,localModelDigest:health.localModelDigest};
 modelIssue=false;speechIssue=false;
 const modelUp=cfg.localModelStatus==='configured';
 const note=modelUp?(cfg.localSpeechAvailable?'Local voice files and model found. Try the microphone to verify a reply.':hasWhisper()?'Microphone is ready for text replies. Install Piper for audio.':hasPiper()?'Type a message for a spoken reply. Install Whisper to use the microphone.':'Text is ready. Install the local speech files for the microphone.'):'Local model is not ready. Check Ollama on the home server.';
 setState('idle',note);
});
$('#retry-voice').onclick=checkLocalSetup;
$('#status-check-setup').onclick=checkLocalSetup;
$('#composer').onsubmit=e=>{e.preventDefault();run(async()=>{
 const draft=msg.value,message=draft.trim();if(!message||!canChat()||heldRecording||recorder||state==='permission')return;
 if(message.length>MAX_CURRENT_TEXT){feedback(CURRENT_TEXT_TOO_LONG);msg.focus();return;}
 if(player||retryAudio)clearPlayback();
 msg.value='';await runReply(async reply=>{
  setState('working');try{await converse({message},reply);}finally{if(!reply.received&&!msg.value)msg.value=draft;}
 });
});};
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){discardCapture();if(activeReply?.fromRecording&&activeReply.phase==='prepare')cancelReply();if(transcriptReview.open)transcriptReview.close('cancel');if(state==='speaking')stopPlayback();else if(playbackAttempt)postponePlayback();}
});
window.addEventListener('pagehide',()=>{discardCapture();if(state==='speaking')stopPlayback();else clearPlayback();});
await run(loadInitialConfiguration);
