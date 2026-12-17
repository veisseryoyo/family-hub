import {createPrivateKey,X509Certificate} from 'node:crypto';
import {isIP} from 'node:net';
import {createSecureContext} from 'node:tls';

export function checkLanCertificate({origin,certificate,key,now=Date.now()}){
 let url;
 try{url=new URL(origin);}catch{throw Error('Pass the exact HTTPS app origin, including a custom port.');}
 if(url.protocol!=='https:'||url.origin!==origin)throw Error('Pass the exact HTTPS app origin, with no path or user credentials.');
 let leaf;
 try{leaf=new X509Certificate(certificate);}catch{throw Error('Could not read the first leaf certificate in the PEM file.');}
 const host=url.hostname.replace(/^\[|\]$/g,'');
 const match=isIP(host)?leaf.checkIP(host):leaf.checkHost(host,{subject:'never',partialWildcards:false,multiLabelWildcards:false,singleLabelSubdomains:false});
 if(!match)throw Error('The leaf certificate does not cover the app hostname or IP.');
 const start=leaf.validFromDate.valueOf(),end=leaf.validToDate.valueOf();
 if(!Number.isFinite(now)||!Number.isFinite(start)||!Number.isFinite(end)||now<start||now>=end)throw Error('The leaf certificate is not valid at the current time on this host.');
 let secret;
 try{secret=createPrivateKey(key);}catch{throw Error('Could not parse an unencrypted TLS private key. The LAN server expects an unencrypted key file.');}
 if(!leaf.checkPrivateKey(secret))throw Error('The private key does not match the leaf certificate.');
 try{createSecureContext({cert:certificate,key,minVersion:'TLSv1.2'});}catch{throw Error('The PEM files could not initialize the HTTPS server.');}
 return {validTo:new Date(end).toISOString(),renewSoon:end-now<7*86_400_000};
}
