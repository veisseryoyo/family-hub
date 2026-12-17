import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const icon=await readFile(new URL('./icon.png',import.meta.url));
const urlFile=process.env.JARVIS_LAN_URL_FILE||'/launcher-config/lan-url.txt';
const raw=(await readFile(urlFile,'utf8').catch(()=>'' )).trim();
let target='';
try{
 const u=new URL(raw);
 if(u.protocol==='https:'&&u.origin===raw&&!u.username&&!u.password)target=u.origin;
}catch{}
const escapeAttribute=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const status=target?'Private address configured':'Setup needed';
const content=target
 ? `<p>Open Jarvis in a new tab. Your browser must trust its HTTPS certificate. Sign in with the separate Jarvis login.</p><a href="${escapeAttribute(target)}" target="_blank" rel="noopener noreferrer">Open Jarvis</a>`
 : '<p>The dashboard tile does not turn on the microphone. Finish the private HTTPS setup, add the local speech files and model, then restart Jarvis.</p><p>Ask the server owner to follow the OpenJarvis package setup. Do not turn off HTTPS or Umbrel login.</p>';
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenJarvis on Umbrel</title><style>
:root{color-scheme:dark;font-family:system-ui,sans-serif}body{margin:0;background:linear-gradient(155deg,#06111e,#102d42);color:#e7f4ff;min-height:100vh;padding:clamp(16px,8vw,64px);box-sizing:border-box}main{max-width:510px;margin:5vh auto;padding:clamp(18px,5vw,34px);background:#0c2236;border:1px solid #36617d;border-radius:18px}img{width:62px;height:62px;border-radius:14px}h1{font-size:clamp(28px,7vw,42px);margin:.3em 0 .12em}p{max-width:43ch;line-height:1.55;color:#c5dfef}.status{display:inline-block;color:#9de9ff;border:1px solid #4a8eab;border-radius:20px;padding:.25em .7em;font-size:.9rem}a{display:inline-block;background:#9de9ff;color:#041727;padding:.7em 1em;border-radius:9px;font-weight:700}a:focus-visible{outline:3px solid white;outline-offset:4px}</style><main><img src="/icon.png" alt=""><h1>OpenJarvis</h1><span class="status">${status}</span>${content}</main></html>`;
createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'none'; base-uri 'none'");
 res.setHeader('Permissions-Policy','microphone=(), camera=(), geolocation=()');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return;}
 if(req.method==='GET'&&req.url==='/icon.png'){res.writeHead(200,{'Content-Type':'image/png'});res.end(icon);return;}
 res.writeHead(404);res.end('Not found');
}).listen(Number(process.env.PORT||'8080'),'0.0.0.0');
