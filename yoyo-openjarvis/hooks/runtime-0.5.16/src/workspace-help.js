// Only short, explicit self-help questions for controls this app ships.
// Do not use generated steps, call Google, or construct an action.
const help=[
 [/^(?:create|add) (?:a |an )?(?:google )?calendar event$/i,
  'With Google Workspace connected, open Connections, choose Prepare a change, then Create a calendar event. Enter the details, choose Review only, and confirm the dates before approving.'],
 [/^(?:create|add) (?:a )?(?:google )?drive folder$/i,
  'With Google Workspace connected, open Connections, choose Prepare a change, then Create a Drive folder. Enter a name and choose Review only before approving.'],
 [/^move (?:a |my |the )?(?:google drive |drive )?file to (?:the )?trash$/i,
  'With Google Workspace connected, choose Drive files in Connections, then Show results. On an app-accessible file, choose Review move to trash and check the file name before approving. This moves it to Trash, not permanent deletion.'],
];
export function workspaceHelp(message){
 const match=/^(?:jarvis,? )?how (?:do|can) i ([a-z ]{1,68})[?\.]?$/i.exec(message.trim());
 if(!match)return null;
 return help.find(([pattern])=>pattern.test(match[1].trim()))?.[1]??null;
}
