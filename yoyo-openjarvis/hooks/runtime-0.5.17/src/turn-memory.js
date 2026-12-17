// Keep Firestore access separate from this turn's bounded, local-only payload.
export const TURN_NOTE_COUNT = 4;
export const TURN_NOTE_LENGTH = 160;
export async function turnMemory(firebase, account, {timeoutMs=12000}={}) {
  if (!firebase || !account?.uid) return [];
  let notes, timer;
  const expired=Error('saved memory deadline');
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(expired),timeoutMs);});
  try { notes = await Promise.race([firebase.list(account.uid, TURN_NOTE_COUNT), deadline]); }
  catch(error) {
    const message=error===expired?'Saved memories took too long to load. Nothing was sent to the model. Try again or sign out to chat without them.':'Could not load saved memories. Try again or sign out to chat without them.';
    throw Object.assign(Error(message), {savedMemoryUnavailable:true});
  } finally { clearTimeout(timer); }
  return notes.filter(n => typeof n?.text === 'string' && n.text.trim())
    .slice(0, TURN_NOTE_COUNT).map(n => n.text.slice(0, TURN_NOTE_LENGTH));
}
