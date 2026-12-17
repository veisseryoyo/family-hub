import {createHash,randomBytes} from 'node:crypto';
import {isWrite,validateAction} from './actions.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
const objectEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=a=>({kind:a.kind,args:Object.fromEntries(Object.entries(a.args).sort(([x],[y])=>x.localeCompare(y)))});
export function writeApprovalFlow({makeWorkspace, googleSubject, clock=Date.now, ttlMs=90000}) {
 const pending=new Map();
 const error=(status,message,notApplied=true)=>Object.assign(Error(message),{status,notApplied});
 function clearExpired(){for(const [key,row] of pending)if(row.expires<=clock())pending.delete(key);}
 async function prepare({uid,subject,token,action}) {
  clearExpired();
  if(!uid||!subject||!token)throw error(403,'Sign in and connect Workspace first.');
  const a=canonical(validateAction(action));
  if(!isWrite(a.kind))throw error(400,'This endpoint only reviews Workspace writes.');
  if(pending.size>=64)throw error(429,'Too many pending approvals. Try again shortly.');
  if(await googleSubject(token)!==subject)throw error(403,'The Workspace account does not match the signed-in Google account.');
  const w=makeWorkspace(token), target=await w.inspect(a);
  // Re-check the bound after network awaits before adding the slot.
  if(pending.size>=64)throw error(429,'Too many pending approvals. Try again shortly.');
  const id=randomBytes(24).toString('base64url');
  pending.set(id,{uid,subject,tokenHash:hash(token),action:a,target,expires:clock()+ttlMs});
  return {id,action:a,target};
 }
 async function decide({uid,subject,token,id,decision,action}) {
  clearExpired();
  if(typeof id!=='string'||!/^[\w-]{32}$/.test(id)||!['approve','cancel'].includes(decision))throw error(400,'Invalid approval response.');
  const row=pending.get(id);
  if(!row||!uid||!subject||!token||row.uid!==uid||row.subject!==subject||row.tokenHash!==hash(token))throw error(403,'This approval is invalid, expired, or already used. Check the target before preparing it again.',false);
  const expected=canonical(validateAction(action));
  if(!objectEqual(expected,row.action))throw error(409,'The action changed after review. Nothing was written.');
  // Consume before awaiting; duplicate clicks or retries cannot commit twice.
  pending.delete(id);
  if(decision==='cancel')return {canceled:true};
  let changed=false;
  const result=await makeWorkspace(token).approve(row.action,async(_,target)=>{
   if(!objectEqual(row.target,target)){changed=true;return false;}
   return true;
  });
  if(changed)throw error(409,'The target changed after review. Nothing was written.');
  return {result};
 }
 return {prepare,decide};
}
