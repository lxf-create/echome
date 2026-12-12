import {isAbsolute} from 'node:path';
import {createChatGPT} from './vendor/sign-in-with-chatgpt-devkit-main/packages/local/dist/index.js';
import {linuxCredentials} from './engine/lib/linux-credentials.mjs';

export async function createLinuxSiwc({storageDir, credentialDirectory, openBrowser}){
  if(!isAbsolute(storageDir))throw Error('SIWC requires an absolute local storage directory');
  const credentialEncryption=await linuxCredentials('siwc',credentialDirectory);
  // Only the public SDK entry point and its documented configuration.
  return createChatGPT({
    appName:'Echome',appId:'echome',redirectPort:0,storageDir,
    sendHostId:true,credentialEncryption,
    ...(openBrowser?{openBrowser}:{}),
  });
}

export async function siwcConnectionState(client){
  const session=await client.getSession();
  if(session.error && !['sharing_not_enabled','sign_in_required'].includes(session.error.code))return 'unavailable';
  if(session.status==='reauth_required')return 'expired';
  if(session.status!=='connected')return 'unauthorized';
  return session.sharing?'plan_authorized':'identity_only';
}
