import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const protector = fileURLToPath(new URL('../protect.ps1', import.meta.url));
export function protect(mode,bytes){return new Promise((ok,fail)=>{
 const p=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',protector,mode],{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='';p.stdout.on('data',b=>out+=b);p.stderr.resume();p.on('error',()=>fail(Error('本机凭据保护不可用')));p.on('close',code=>code===0?ok(Buffer.from(out.trim(),'base64')):fail(Error('本机凭据保护失败')));p.stdin.end(Buffer.from(bytes).toString('base64'));
});}
