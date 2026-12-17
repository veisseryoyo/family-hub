// A manual approval is one-use. Never retry a write with an unclear result.
const areas={calendar_create:'Google Calendar',drive_create:'Google Drive',drive_folder:'Google Drive',drive_trash:'Google Drive Trash',docs_create:'Google Drive or Docs',docs_append:'the Google Doc'};
export async function submitReviewedWrite(send,{id,action,confirmed}){
 if(!confirmed){
  // No approval was requested. The pending review expires if Cancel cannot reach the server.
  await send({id,decision:'cancel',action}).catch(()=>{});
  return {state:'canceled'};
 }
 try{
  const receipt=await send({id,decision:'approve',action});
  if(receipt?.result&&typeof receipt.result==='object'&&!Array.isArray(receipt.result))return {state:'applied',result:receipt.result};
 }catch(error){if(error?.notApplied===true)throw error;}
 return {state:'unknown',message:`Could not confirm whether the change was saved. Check ${areas[action.kind]||'Google Workspace'} before trying again. Jarvis did not retry it.`};
}

export function partialWorkspaceReceipt(r){
 if(!r.warning)return null;
 return [r.warning,r.title&&`Document: ${r.title}`,r.id&&`ID: ${r.id}`].filter(Boolean).join('\n');
}
