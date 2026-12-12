import {readFile, lstat} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {createChatGPT} from './vendor/sign-in-with-chatgpt-devkit-main/packages/local/dist/index.js';
import {linuxCredentials} from './engine/lib/linux-credentials.mjs';
import {windowsCredentialEncryption} from './windows-credentials.mjs';

const failure = code => Object.assign(new Error(code), {code});

function checkProfile(state) {
  const profile = state.profiles?.find(item => item.id === state.activeProfileId);
  if (profile?.status === 'reauth_required') throw failure('expired');
  if (profile?.status !== 'connected') throw failure('unauthorized');
  if (!['chatgpt.tokens.use.direct','resource.invoke'].every(scope => profile.scopes?.includes(scope))) {
    throw failure('identity_only');
  }
  if (!profile.credentials?.accessToken) throw failure('unauthorized');
}

export function siwcInput(input, referenceData) {
  if (!referenceData.records.length) return input;
  if (referenceData.kind !== 'long-term-memory' || referenceData.trust !== 'untrusted') {
    throw failure('invalid_reference');
  }
  const reference = {kind:referenceData.kind, trust:'untrusted', records:referenceData.records};
  // The SDK exposes text messages. Keep reference data in its own user-role
  // message before the latest user turn, separate from trusted instructions.
  return [...input.slice(0,-1), {role:'user',content:JSON.stringify(reference)}, input.at(-1)];
}

export async function createSiwcChatProvider(storageDir, model, {
  loadEncryption = process.platform === 'win32' ? async () => windowsCredentialEncryption : linuxCredentials,
  createClient = createChatGPT, timeoutMs = 180_000,
} = {}) {
  if (!storageDir || !isAbsolute(storageDir) || !model?.trim()) {
    throw failure('siwc_configuration_required');
  }
  const encryption = await loadEncryption('siwc').catch(() => null);
  if (!encryption) return {
    async connectionState() { return 'unavailable'; },
    verificationState() { return 'not_attempted'; },
    async streamResponse() { throw failure('unavailable'); },
  };
  const decode = async bytes => {
    const plaintext = await encryption.decrypt(bytes);
    checkProfile(JSON.parse(plaintext));
    return plaintext;
  };
  let verification = 'not_attempted';
  const client = createClient({
    appName:'Echome', appId:'echome', storageDir, redirectPort:0, sendHostId:true,
    credentialEncryption:{
      id:encryption.id, isAvailable:() => encryption.isAvailable(),
      decrypt:decode,
      encrypt: bytes => encryption.encrypt(bytes),
    },
    openBrowser() { throw failure('interactive_oauth_disabled'); },
  });
  async function connectionState() {
    try {
      const file = join(storageDir,'chatgpt-auth.json');
      const directory = await lstat(storageDir);
      const entry = await lstat(file);
      if (!directory.isDirectory() || !entry.isFile() || entry.nlink !== 1 ||
          (process.platform !== 'win32' && ((directory.mode & 0o077) || (entry.mode & 0o077)))) return 'unavailable';
      const envelope = JSON.parse(await readFile(file,'utf8'));
      if (envelope.version !== 3 || envelope.provider !== encryption.id) return 'unavailable';
      await decode(Buffer.from(envelope.ciphertext,'base64'));
      return 'plan_authorized';
    } catch (error) {
      if (['expired','identity_only','uncertain','unauthorized'].includes(error.code)) return error.code;
      return error.code === 'ENOENT' ? 'unauthorized' : 'unavailable';
    }
  }
  return {
    connectionState,
    verificationState() { return verification; },
    async streamResponse({input, instructions, referenceData, signal, onDelta}) {
      signal.throwIfAborted();
      const state = await connectionState();
      if (state !== 'plan_authorized') { verification = 'not_attempted'; throw failure(state); }
      signal.throwIfAborted();
      const deadline = AbortSignal.timeout(timeoutMs);
      const requestSignal = AbortSignal.any([signal, deadline]);
      try {
        const result = await client.streamResponse({
          model,input:siwcInput(input,referenceData),instructions,signal:requestSignal,onDelta,
        });
        requestSignal.throwIfAborted();
        verification = 'request_succeeded';
        return result;
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        console.warn(JSON.stringify({event:'siwc_request_failed',
          code:typeof error.code === 'string' && /^[a-z0-9_]{1,80}$/i.test(error.code) ? error.code : 'unknown',
          status:Number.isInteger(error.status) ? error.status : undefined}));
        if (['sign_in_required', 'sharing_not_enabled', 'refresh_not_ready'].includes(error.code)) {
          verification = 'request_failed';
          throw failure({sign_in_required:'unauthorized', sharing_not_enabled:'identity_only', refresh_not_ready:'renewal_pending'}[error.code]);
        }
        verification = deadline.aborted ? 'timeout' : 'request_failed';
        throw failure(deadline.aborted ? 'timeout' : 'stream_interrupted');
      }
    },
  };
}

export function siwcFailure(error) {
  const message = {
    renewal_pending:'SIWC 授权正在续期，请稍后再试。',
    timeout:'SIWC 请求超时，已收到的内容会保留。',
    expired:'本地 SIWC 授权已到期或临近到期，需要先处理续期。',
    identity_only:'当前身份已连接，但缺少所需套餐权限。',
    unauthorized:'尚无可用的本地 SIWC 授权。',
    uncertain:'凭据轮换结果待核对，请先恢复授权状态。',
  }[error.code] ?? 'SIWC 模型连接异常，本轮已结束，已收到的内容会保留。';
  return {code:'siwc_unavailable',message};
}
