import {validateAction} from './actions.js';
export const SCOPES = ['https://www.googleapis.com/auth/calendar.events.owned','https://www.googleapis.com/auth/drive.file'];
const calendar = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const drive = 'https://www.googleapis.com/drive/v3/files';
const docs = 'https://docs.googleapis.com/v1/documents';
const fields = 'id,name,mimeType,trashed,webViewLink,version,capabilities(canTrash)';
export const workspaceExpired=()=>Object.assign(Error('Google Workspace access expired. Connect Workspace again.'),{status:401,workspaceExpired:true,notApplied:true});

export function workspace(token, fetcher=fetch) {
 async function req(url, method='GET', value, type='application/json') {
  if (!token) throw Error('Connect Google Workspace first.');
  const r=await fetcher(url,{method,headers:{Authorization:`Bearer ${token}`,...(value!==undefined?{'Content-Type':type}:{})},body:value===undefined?undefined:type==='application/json'?JSON.stringify(value):value,redirect:'error',signal:AbortSignal.timeout(25000)});
  if(r.status===401)throw workspaceExpired();
  if (!r.ok) throw Error(r.status===403?'Google denied access. Check consent, enabled APIs, and file access.':`Google request failed (${r.status}).`);
  return r.status===204?{}:r.json();
 }
 async function target(action) {
  const a=validateAction(action);
  if (a.kind==='docs_append') {
   const doc=await req(`${docs}/${encodeURIComponent(a.args.id)}?fields=documentId,title,revisionId`);
   if(doc.documentId!==a.args.id||!doc.title||!doc.revisionId)throw Error('The document cannot be confirmed for editing.');
   return Object.freeze({id:doc.documentId,name:doc.title,version:doc.revisionId});
  }
  if (a.kind!=='drive_trash') return null;
  const file=await req(`${drive}/${encodeURIComponent(a.args.id)}?fields=${encodeURIComponent(fields)}`);
  if (file.id!==a.args.id||file.trashed||!file.capabilities?.canTrash||!file.name||!file.version) throw Error('This file cannot be moved to trash.');
  if (file.mimeType==='application/vnd.google-apps.folder') throw Error('Folder trash is disabled to protect nested files.');
  return Object.freeze({id:file.id,name:file.name,version:file.version});
 }
 // The app gets confirm() only from its review dialog. Never invoke these from model output alone.
 async function approve(action, confirm) {
  const a=validateAction(action);
  const before=await target(a);
  if (await confirm(a,before)!==true) return null;
  const {id,title,text,start,end}=a.args;
  const fileId=id&&encodeURIComponent(id);
  switch(a.kind) {
   case 'calendar_list': {
    const q=new URLSearchParams({timeMin:new Date().toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'20',fields:'nextPageToken,items(id,summary,start,end,htmlLink)'});
    return req(`${calendar}?${q}`);
   }
   case 'calendar_create':return req(`${calendar}?sendUpdates=none`,'POST',{summary:title,start:{dateTime:start},end:{dateTime:end}});
   case 'drive_list': return req(`${drive}?${new URLSearchParams({q:'trashed = false',pageSize:'50',orderBy:'modifiedTime desc',fields:'nextPageToken,files(id,name,mimeType,webViewLink)'})}`);
   case 'drive_folder': return req(`${drive}?fields=${encodeURIComponent(fields)}`,'POST',{name:title,mimeType:'application/vnd.google-apps.folder'});
   case 'drive_create': {
    const boundary=`jarvis_${crypto.randomUUID().replaceAll('-','')}`;
    const body=`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:title,mimeType:'text/plain'})}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--\r\n`;
    return req(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent(fields)}`,'POST',body,`multipart/related; boundary=${boundary}`);
   }
   case 'drive_trash': {
    const now=await target(a);
    if (now.name!==before.name || now.version!==before.version) throw Error('The file changed after review. Nothing was moved.');
    return req(`${drive}/${fileId}?fields=${encodeURIComponent(fields)}`,'PATCH',{trashed:true});
   }
   case 'docs_read': {
    const doc=await req(`${docs}/${fileId}?includeTabsContent=true`);
    const lines=[];
    function visit(x){if (Array.isArray(x)) for(const v of x) visit(v);else if(x&&typeof x==='object') {if(x.textRun?.content) lines.push(x.textRun.content);for(const [k,v] of Object.entries(x)) if(k!=='textRun') visit(v);}}
    visit(doc.tabs??doc.body?.content);return {id:doc.documentId,title:doc.title,text:lines.join('').slice(0,16000)};
   }
   case 'docs_append': return req(`${docs}/${fileId}:batchUpdate`,'POST',{writeControl:{requiredRevisionId:before.version},requests:[{insertText:{endOfSegmentLocation:{},text}}]});
   case 'docs_create': {
    const doc=await req(docs,'POST',{title});
    if(text) try { await req(`${docs}/${encodeURIComponent(doc.documentId)}:batchUpdate`,'POST',{requests:[{insertText:{endOfSegmentLocation:{},text}}]}); } catch {return {id:doc.documentId,title:doc.title,warning:'Document created. Could not confirm whether its text was added. Open it and check before appending again.'};}
    return {id:doc.documentId,title:doc.title};
   }
  }
 }
 return {approve, inspect:target};
}
