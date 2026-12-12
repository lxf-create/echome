import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {linuxCredentials} from './engine/lib/linux-credentials.mjs';

export function syntheticConnectionStatus() {
  return {mode:'mock',model:{state:'simulated'},memory:{state:'simulated'}};
}

// Status reads only. The demo never enables either real provider.
export async function credentialConnectionStatus(directory) {
  const result=syntheticConnectionStatus();
  try{
    const {createLinuxSiwc,siwcConnectionState}=await import('./siwc-linux.mjs');
    const path=join(directory,'siwc');
    const unconfirmed=await readFile(join(path,'rotation-unconfirmed'))
      .then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    result.model.state=unconfirmed?'uncertain':await siwcConnectionState(await createLinuxSiwc({storageDir:path}));
  }catch{result.model.state='unavailable';}
  try{
    const credentials=await linuxCredentials('guyanmemo');
    const bytes=await readFile(join(directory,'memo-state.enc')).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    const state=bytes?JSON.parse(credentials.decrypt(bytes)):undefined;
    const tokens=state?.tokens;
    const expiresAt=state?.tokensReceivedAt+tokens?.expires_in*1000;
    const uncertain=await readFile(join(directory,'memo-state.enc.uncertain'))
      .then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
    result.memory.state=uncertain?'uncertain':state?.reauthRequired?'reauth_required':!tokens?.access_token?'disconnected':
      !Number.isFinite(expiresAt)?'unavailable':
      expiresAt<=Date.now()?'expired':'credential_ready';
  }catch{result.memory.state='unavailable';}
  return result;
}
