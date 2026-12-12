import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {lstat,open,readFile,rename,unlink} from 'node:fs/promises';
import {dirname,join} from 'node:path';

export async function linuxCredentials(domain, directory=process.env.CREDENTIALS_DIRECTORY){
  if(process.platform!=='linux'||!directory?.startsWith('/')||!['siwc','guyanmemo'].includes(domain))
    throw Error('Missing Linux credential configuration');
  const file=join(directory,domain+'-state-key');
  const info=await lstat(file);
  if(!info.isFile()||(info.mode&0o007))throw Error('Unsafe credential file');
  const key=await readFile(file);
  if(key.length!==32)throw Error('Invalid credential key length');
  const aad=Buffer.from('guyan-linux-state-v1:'+domain);
  return {
    id:'guyan-linux-aes-gcm-v1-'+domain,
    isAvailable:()=>true,
    encrypt(value){
      const iv=randomBytes(12);
      const cipher=createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(aad);
      const body=Buffer.concat([cipher.update(value),cipher.final()]);
      return Buffer.concat([iv,cipher.getAuthTag(),body]);
    },
    decrypt(value){
      try{
        if(value.length<28)throw Error();
        const decipher=createDecipheriv('aes-256-gcm',key,value.subarray(0,12));
        decipher.setAAD(aad);
        decipher.setAuthTag(value.subarray(12,28));
        return Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]).toString('utf8');
      }catch{throw Error('Credential state authentication failed');}
    },
  };
}

export async function atomicSecretWrite(path,bytes,{checkpoint}={}){
  const tmp=path+'.'+randomBytes(12).toString('hex')+'.tmp';
  try{
    await checkpoint?.('before-temp');
    const file=await open(tmp,'wx',0o600);
    try{
      if(checkpoint){
        const half=Math.floor(bytes.length/2);
        await file.writeFile(bytes.subarray(0,half));
        await checkpoint('partial-write');
        await file.writeFile(bytes.subarray(half));
      }else await file.writeFile(bytes);
      await checkpoint?.('before-file-sync');
      await file.sync();
      await checkpoint?.('after-file-sync');
    }finally{await file.close();}
    await rename(tmp,path);
    await checkpoint?.('after-rename');
    const parent=await open(dirname(path),'r');
    try{await parent.sync();}finally{await parent.close();}
    await checkpoint?.('after-directory-sync');
  }finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}
