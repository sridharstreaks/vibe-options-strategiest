import {randomBytes,createCipheriv,createDecipheriv,publicEncrypt,privateDecrypt} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
const [mode,src,dest,key]=process.argv.slice(2);
const input=readFileSync(src), marker=Buffer.from('VIBE01');
const opts={key:readFileSync(key||new URL('archive-public.pem',import.meta.url)),oaepHash:'sha256'};
let result;
if(mode==='seal'){
  const aes=randomBytes(32),iv=randomBytes(12);
  const ctx=createCipheriv('aes-256-gcm',aes,iv);
  const encrypted=Buffer.concat([ctx.update(input),ctx.final()]);
  result=Buffer.concat([marker,publicEncrypt(opts,aes),iv,ctx.getAuthTag(),encrypted]);
}else if(mode==='open'&&input.subarray(0,6).equals(marker)){
  const aes=privateDecrypt(opts,input.subarray(6,390));
  const ctx=createDecipheriv('aes-256-gcm',aes,input.subarray(390,402));
  ctx.setAuthTag(input.subarray(402,418));
  result=Buffer.concat([ctx.update(input.subarray(418)),ctx.final()]);
}else throw Error('Expected seal or open and a valid Vibe archive');
writeFileSync(dest,result,{flag:'wx',mode:0o600});
