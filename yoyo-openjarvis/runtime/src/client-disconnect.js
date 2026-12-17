// A normal completed response also closes, so only cancel unfinished work.
// Observe the response: a request stream can close normally once its body is read.
export function clientDisconnect(response){
 const controller=new AbortController();
 const cancel=()=>{
  if(!response.writableFinished)controller.abort(new DOMException('Client stopped waiting.','AbortError'));
 };
 if(response.destroyed)cancel();
 else response.once('close',cancel);
 return controller.signal;
}
