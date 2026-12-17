export const LOCAL_SPEECH_DEADLINE_MS=42000;
export const LOCAL_MODEL_DEADLINE_MS=70000;
const BROWSER_MARGIN_MS=10000;
export function browserVoiceDeadline(path,hasClip=false){
 if(path==='/api/transcribe'||path==='/api/speak')return LOCAL_SPEECH_DEADLINE_MS+BROWSER_MARGIN_MS;
 return LOCAL_MODEL_DEADLINE_MS+(hasClip?LOCAL_SPEECH_DEADLINE_MS:0)+BROWSER_MARGIN_MS;
}
