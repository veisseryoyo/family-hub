import {createServer} from 'node:http';
const raw=process.env.JARVIS_LAN_URL||'';
let target;
try{const u=new URL(raw);if(u.protocol==='https:'&&u.origin===raw)target=u.origin;}catch{}
const html = target?`<p>Open the app at its private HTTPS address and sign in. It is not exposed through this dashboard.</p><p><a href=${JSON.stringify(target)} target="_blank" rel="noopener noreferrer">Open Jarvis</a></p>`:'<p>The private HTTPS address is not set. Ask your server admin to set JARVIS_LAN_URL.</p>';
createServer((req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'");
 if(req.method!=='GET'||req.url!=='/'){res.writeHead(404);res.end('Not found');return;}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
 res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenJarvis</title><style>body{margin:0;padding:2rem;background:#111312;color:#f4f7ed;font:1rem/1.55 system-ui}main{max-width:36rem;margin:8vh auto}a{display:inline-block;padding:.7rem 1.1rem;background:#dafa93;color:#172112;border-radius:.6rem;font-weight:700}</style><main><h1>OpenJarvis</h1>${html}</main></html>`);
}).listen(Number(process.env.PORT||8080),process.env.HOST||'0.0.0.0');
