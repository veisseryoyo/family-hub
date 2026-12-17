const clone = x=>JSON.parse(JSON.stringify(x));
export function sampleWorkspace(){
 const docs={};
 const files={sample_notes:{id:'sample_notes',name:'sample-notes.txt',mimeType:'text/plain',version:'1',capabilities:{canTrash:true},trashed:false}};
 const events=[{id:'sample_event',summary:'Sample planning session',start:{dateTime:new Date(Date.now()+86400000).toISOString()},end:{dateTime:new Date(Date.now()+90000000).toISOString()}}];
 let n=1;
 return async (url, options={})=>{
  const u=new URL(url), p=u.pathname, m=options.method||'GET', body=options.body&&String(options.body), send=(x,status=200)=>new Response(JSON.stringify(clone(x)),{status});
  if(p.includes('/calendar/v3/')){
   if(m==='POST'){const b={...JSON.parse(body),id:`event_${n++}`};events.push(b);return send(b);}
   return send({items:events});
  }
  if(p.includes('/upload/drive/')){
   const title=JSON.parse(body.split('\r\n\r\n')[1].split('\r\n')[0]).name;
   const id=`sample_${n++}`;files[id]={id,name:title,mimeType:'text/plain',version:'1',capabilities:{canTrash:true},trashed:false};return send(files[id]);
  }
  if(p==='/drive/v3/files'&&m==='GET')return send({files:Object.values(files).filter(f=>!f.trashed)});
  if(p==='/drive/v3/files'&&m==='POST'){
   const b=JSON.parse(body),id=`sample_${n++}`;files[id]={id,...b,version:'1',capabilities:{canTrash:true},trashed:false};return send(files[id]);
  }
  if(p.startsWith('/drive/v3/files/')){
   const f=files[p.split('/').at(-1)];if(!f)return send({},404);
   if(m==='PATCH'){f.trashed=JSON.parse(body).trashed;f.version=String(Number(f.version)+1);}return send(f);
  }
  if(p==='/v1/documents'&&m==='POST'){
   const id=`sample_doc_${n++}`, title=JSON.parse(body).title;
   docs[id]={documentId:id,title,revisionId:'1',body:{content:[]}} ;
   files[id]={id,name:title,mimeType:'application/vnd.google-apps.document',version:'1',capabilities:{canTrash:true},trashed:false};return send(docs[id]);
  }
  if(p.startsWith('/v1/documents/')){
   const id=p.split('/').at(-1).split(':')[0], doc=docs[id];if(!doc||files[id].trashed)return send({},404);
   if(p.endsWith(':batchUpdate')){const data=JSON.parse(body);if(data.writeControl&&data.writeControl.requiredRevisionId!==doc.revisionId)return send({},400);doc.body.content.push({textRun:{content:data.requests[0].insertText.text}});doc.revisionId=String(Number(doc.revisionId)+1);return send({documentId:id});}
   return send(doc);
  }
  return send({},404);
 };
}
export function demoPlan(text){
 if(text==='Create a Google Doc called Science ideas')return {reply:'This will prepare a sample Google Doc.',action:{kind:'docs_create',args:{title:'Science ideas',text:'A place to collect the next science project ideas.'}}};
 if(text==='Create a Drive text file named notes.txt with the text Hello from Jarvis')return {reply:'This will prepare a sample Drive file.',action:{kind:'drive_create',args:{title:'notes.txt',text:'Hello from Jarvis'}}};
 return {reply:'This is sample mode. Use a prompt chip or browse the sample Workspace. No API model or account is connected.',action:null};
}
