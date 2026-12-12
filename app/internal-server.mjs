import {MEMORY_LOOKUP_TIMEOUT_MS} from './engine/lib/memory-deadline.mjs';
import {loopbackTransport} from './mock-loopback.mjs';
import {syntheticConnectionStatus,credentialConnectionStatus} from './connection-status.mjs';
import http from 'node:http';
import {attachMemoryReference, createPrivateMemory} from './memory-context.mjs';
import {loadMemorySubjects} from './memory-relevance.mjs';
import {createChatHistory} from './chat-history.mjs';
import {randomUUID, timingSafeEqual} from 'node:crypto';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {isAbsolute, join, relative, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const env = process.env;
const production = env.GUYAN_CHAT_ENV === 'production';
const mode = env.GUYAN_CHAT_PROVIDER ?? (production ? '' : 'mock');
const memoryMode = env.GUYAN_MEMORY_MODE ?? 'off';
const realRead = production && memoryMode === 'readonly';
const gateTest = env.GUYAN_MOCK_GATE_TEST === '1';
const concurrencyTest = env.GUYAN_GATE7_TEST === '1';
const key = env.GUYAN_INTERNAL_KEY_FILE
  ? readFileSync(env.GUYAN_INTERNAL_KEY_FILE, 'utf8').trim() : env.GUYAN_INTERNAL_KEY || '';
if ((!production && env.GUYAN_CHAT_ENV !== 'development') || !['mock','siwc'].includes(mode) || key.length < 32)
  throw Error('Explicit launch mode, provider and internal authentication required.');
if (production && (!env.GUYAN_INTERNAL_KEY_FILE || !['off','readonly'].includes(memoryMode) || (realRead && mode !== 'siwc')))
  throw Error('Production requires a credential file and a compatible memory mode.');
if (!production && memoryMode !== 'mock') throw Error('Development requires mock memory.');
if ((production || mode === 'siwc') && (gateTest || concurrencyTest || env.GUYAN_CLOSEOUT_SYNTHETIC === '1' || env.GUYAN_SYNTHETIC_CREDENTIAL_STATUS === '1'))
  throw Error('SIWC cannot be used with synthetic test flags.');
const siwc = mode === 'siwc' ? await import('./siwc-chat-provider.mjs') : undefined;
const turnModel = siwc ? env.GUYAN_SIWC_MODEL?.trim() : 'mock';
const personaPath = env.GUYAN_PERSONA_FILE;
const personaInstructions = personaPath ? (() => {
  if (!isAbsolute(personaPath) || realpathSync(personaPath) !== personaPath) throw Error('Invalid private persona path');
  const info = statSync(personaPath);
  if (!info.isFile() || info.size > 24000 || (process.platform !== 'win32' && (info.mode & 0o077)))
    throw Error('Unsafe private persona file');
  return readFileSync(personaPath, 'utf8').trim();
})() : '';
const realProvider = siwc ? await siwc.createSiwcChatProvider(env.GUYAN_SIWC_STORAGE,turnModel) : undefined;
const legacy = fileURLToPath(new URL('./engine/', import.meta.url));
const load = name => import(pathToFileURL(join(legacy, 'lib', name + '.mjs')).href);
const {ChatStore} = await load('chat-store');
const {runGeneration} = await load('generation');
const {MemoryLayer,boundedMemories} = await load('memory-layer');
const scratch = realpathSync(env.GUYAN_CHAT_DATA);
const dbPath = join(scratch, 'integration-chat.sqlite');
const appRoot = realpathSync(fileURLToPath(new URL('./', import.meta.url)));
const releaseRoot = realpathSync(join(appRoot, '..'));
const stateRelative = relative(production ? releaseRoot : appRoot, scratch);
if (!stateRelative || (!isAbsolute(stateRelative) && stateRelative !== '..' && !stateRelative.startsWith('..' + sep)))
  throw Error('Use an independent working directory.');
try {
  if (realpathSync(dbPath).toLowerCase() !== dbPath.toLowerCase() || statSync(dbPath).nlink !== 1)
    throw Error('Database cannot be redirected.');
} catch (err) { if (err.code !== 'ENOENT') throw err; }

const store = new ChatStore(dbPath);
const history = createChatHistory(store, key);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sample = {id: randomUUID(), content: '示例宠物是只小猫。LOCAL_MOCK_MEMORY', importance: 3, memory_type: 'general'};
const builtinClient = {
  async ping() {},
  scrub: text => text,
  async search(query) {
    if (gateTest || concurrencyTest) console.log('GATE6_MOCK_MCP_CALL');
    if (concurrencyTest) await delay(110);
    if (query.includes('[memory-error]')) throw Error('Mock memory unavailable');
    const label = concurrencyTest ? /\bmockref-\d+\b/.exec(query)?.[0] : undefined;
    if (label) return [{...sample,id:randomUUID(),content:sample.content+' '+label}];
    return [sample];
  },
  async save(content) {
    console.log(JSON.stringify({event:'MOCK_MEMORY_WRITE', calls:1}));
    if (content.includes('[uncertain]')) throw Object.assign(Error('Mock uncertain'), {code:'write_uncertain'});
    return {...sample, content};
  },
};
const closeout = env.GUYAN_CLOSEOUT_SYNTHETIC === '1';
const credentialRoot = join(scratch,'synthetic-credentials');
// Keep the memory boundary active without sending fictional fixtures to a
// real model or granting access to a live memory store.
let client = (realProvider || production) ? {async ping(){}, scrub:text=>text, async search(){return []}} : builtinClient;
if (realRead) {
  const {MemoClient} = await load('memo-client');
  const {linuxCredentials} = await load('linux-credentials');
  const {readonlyMemorySession} = await import('./readonly-memory.mjs');
  const configPath = env.GUYAN_MEMO_CONFIG;
  const oauthPath = env.GUYAN_MEMO_OAUTH;
  for (const path of [configPath, oauthPath]) {
    if (!path || !isAbsolute(path) || realpathSync(path) !== path ||
        !statSync(path).isFile() || (process.platform !== 'win32' && (statSync(path).mode & 0o077)))
      throw Error('Read-only memory requires protected credential files.');
  }
  if (configPath === oauthPath) throw Error('Memory configuration and authorization must be separate.');
  const encryption = process.platform === 'win32'
    ? (await import('./windows-credentials.mjs')).windowsCredentialEncryption
    : await linuxCredentials('guyanmemo');
  client = readonlyMemorySession(() => new MemoClient(configPath, {oauthPath, encryption, readOnly:true}),
    {scopes:env.GUYAN_MEMO_READ_SCOPES, searchTool:env.GUYAN_MEMO_SEARCH_TOOL, resource:env.GUYAN_MEMO_RESOURCE});
}
let closeoutMemo;
let memoAuthorization;
if(closeout){
  const {MemoClient}=await load('memo-client');
  const {linuxCredentials}=await load('linux-credentials');
  const path=join(credentialRoot,'memo-state.enc');
  const encryption=await linuxCredentials('guyanmemo');
  const fetcher=loopbackTransport(env.GUYAN_MOCK_HTTP_PORT,new Map([
    ['https://mcp.fixture.invalid/mcp','/mcp'],
    ['https://mcp.fixture.invalid/.well-known/oauth-protected-resource/mcp','/memo-protected'],
    ['https://memo-oauth.fixture.invalid/.well-known/oauth-authorization-server','/memo-discovery'],
    ['https://memo-oauth.fixture.invalid/consent','/memo-consent'],
    ['https://memo-oauth.fixture.invalid/token','/memo-token'],
  ]));
  const memo=new MemoClient(join(credentialRoot,'config.enc'),{oauthPath:path,encryption,fetcher,traceRequests:true});
  const {createSyntheticMemoAuthorization} = await import('./final-memo-authorization.mjs');
  memoAuthorization=createSyntheticMemoAuthorization({memo,path,encryption,fetcher});
  closeoutMemo=memo;
  client={
    ping:options=>memo.ping(options),
    scrub:text=>memo.scrub(text),
    async search(query,count,options){
      await memoAuthorization.ensureUsable();
      options?.signal?.throwIfAborted();
      return memo.search(query,count,options);
    },
  };
}
const subjects = env.GUYAN_MEMORY_SUBJECTS ? loadMemorySubjects(env.GUYAN_MEMORY_SUBJECTS) : undefined;
const memory = createPrivateMemory(MemoryLayer, store.db, client, boundedMemories, subjects);
function mockProvider(roundForTurn, operation) {
  return {
    async streamResponse({input, referenceData, signal, onDelta}) {
      if (gateTest || concurrencyTest) console.log('GATE6_MOCK_PROVIDER_CALL');
      signal.throwIfAborted();
      const prompt = input.at(-1)?.content ?? '';
      if (operation !== 'retry' && prompt.startsWith('[model-error-zero]')) throw Error('Mock model failure');
      if (!realRead && prompt.startsWith('[model-stop-zero]')) await delay(1500, undefined, {signal});
      const fail = operation !== 'retry' && prompt.startsWith('[model-error]');
      const fixture = concurrencyTest ? /^\[gate7:(\d{1,4}):(\d{1,4}):(\d{1,2}):(ok|fail)\]/.exec(prompt) : null;
      const memories = referenceData.records;
      const round = roundForTurn();
      const expected = round.injected.map(({id, content, relevance}) => ({id, content, relevance}));
      const bounded = memories.every(item => item.content.length <= 800) &&
        memories.reduce((sum, item) => sum + item.content.length + 60, 0) <= 3000;
      if (referenceData.trust !== 'untrusted' || !bounded ||
          JSON.stringify(memories) !== JSON.stringify(expected) ||
          (realRead && memories.length && !client.verify(memories)))
        throw Error('Memory context verification failed');
      const label = fixture ? /\bmockref-\d+\b/.exec(prompt)?.[0] : undefined;
      if (label && (memories.filter(item => item.content.includes('mockref-')).length !== 1 ||
          !memories.some(item => item.content.endsWith(' '+label)))) throw Error('Mock memory isolation failed');
      console.log(JSON.stringify({event:'MOCK_CONTEXT_VERIFIED', count:memories.length, bounded, selection:round.counts}));
      const marker = memories.length
        ? (realRead ? '已验证长期记忆进入模拟上下文。' : '已接收模拟记忆。') : '已收到。';
      let text = '';
      const pieces = ['（模拟回复）', marker, '这条回复来自本地开发模型。', ' 🌙'];
      const count = fixture ? Math.max(1, Math.min(4, Number(fixture[3]))) : pieces.length;
      for (const [i,piece] of pieces.slice(0,count).entries()) {
        const interval = fixture ? Math.min(4000, Number(fixture[i ? 2 : 1])) : 400;
        await delay(interval, undefined, {signal});
        if ((fail || fixture?.[4] === 'fail') && text) throw Error('Mock model failure');
        text += piece;
        onDelta(piece);
        if (gateTest && text === piece && prompt === '[gate6-long]') await delay(12000, undefined, {signal});
      }
      return {text};
    },
  };
}
const activeByConversation = new Map();
const capacity = realRead ? 1 : Number(env.GUYAN_CHAT_CONCURRENCY ?? 5);
if (!Number.isInteger(capacity) || capacity < 1 || capacity > 8)
  throw Error('Chat concurrency must be between 1 and 8.');
const calls = [];
const port = Number(env.GUYAN_CHAT_PORT || '3212');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid port.');
const host = '127.0.0.1:' + port;
const fail = (status, message) => Object.assign(Error(message), {status});
function countWrite() {
  while (calls.length && calls[0] < Date.now() - 60000) calls.shift();
  if (calls.length >= 12) throw fail(429, '操作过于频繁');
  calls.push(Date.now());
}
async function body(req) {
  const chunks = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    if (length > 65536) throw fail(413, '请求过大');
    chunks.push(part);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {}
  throw fail(400, '无效 JSON');
}
const server = http.createServer(async (req, res) => {
  const json = (status, value) => {
    res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(value));
  };
  try {
    const supplied = Buffer.from(req.headers.authorization || '');
    const expected = Buffer.from('Bearer ' + key);
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host ||
        req.headers.origin || req.headers['x-guyan-principal'] !== 'home-owner' ||
        supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
      return json(401, {error:'内部访问未授权'});
    const url = new URL(req.url, 'http://' + host);
    if (url.pathname === '/connections' && req.method === 'GET') {
      if (production || realProvider) return json(200,{mode,model:{id:turnModel,
        state:realProvider ? await realProvider.connectionState() : 'simulated',
        verification:realProvider?.verificationState() ?? 'mock'},
        memory:{state:realRead ? client.connectionState() : 'disconnected',manageable:false}});
      const status=closeout || env.GUYAN_SYNTHETIC_CREDENTIAL_STATUS==='1'
        ? await credentialConnectionStatus(credentialRoot) : syntheticConnectionStatus();
      if(status.memory.state==='credential_ready'&&closeoutMemo?.state==='connected')status.memory.state='read_only';
      else if(status.memory.state==='credential_ready'&&closeoutMemo?.state==='unavailable')status.memory.state='unavailable';
      if(memoAuthorization?.reauthRequired() && status.memory.state!=='uncertain')status.memory.state='reauth_required';
      status.memory.manageable=Boolean(memoAuthorization);
      return json(200,status);
    }
    const memoOperation=/^\/memo-auth\/(begin|complete|disconnect)$/.exec(url.pathname);
    if(memoOperation&&req.method==='POST'&&memoAuthorization){
      const payload=await body(req);
      if(activeByConversation.size)return json(409,{code:'busy'});
      const result=await memoAuthorization.act(memoOperation[1],payload);
      return json(result.status,result.value);
    }
    if (url.pathname === '/search' && req.method === 'POST') {
      const {query} = await body(req);
      if (typeof query !== 'string') throw fail(400, '请输入搜索关键词');
      return json(200, store.search(query, {limit:20}));
    }
    if (url.pathname === '/conversations') {
      if (req.method === 'GET') return json(200, {mode, conversations:store.list()});
      if (req.method === 'POST') {
        await body(req);
        countWrite();
        return json(201, history.page(store.create().id));
      }
    }
    const match = /^\/conversations\/([^/]+)(?:\/(messages|stop|status|select-branch|locate))?$/.exec(url.pathname);
    if (!match || !uuid.test(match[1])) return json(404, {error:'未找到'});
    const [, id, action] = match;
    const current = history.read(id);
    if (!current) return json(404, {error:'对话不存在'});
    if (req.method === 'GET' && (!action || action === 'messages' || action === 'locate')) {
      const options = {
        branchId:url.searchParams.get('branchId') ?? undefined,
        limit:url.searchParams.get('limit') ?? undefined,
        before:url.searchParams.get('before') ?? undefined,
      };
      if (action === 'locate') {
        const messageId = url.searchParams.get('messageId');
        if (!uuid.test(messageId ?? '') || options.before) throw fail(400,'历史定位参数无效');
        options.messageId = messageId;
        if (!options.branchId) {
          const found = store.locate(id,messageId);
          if (!found) throw fail(404,'找不到历史消息');
          options.branchId = found.branchId;
        }
      }
      return json(200, history.page(id,options));
    }
    if (req.method === 'GET' && action === 'status') {
      const requestId = url.searchParams.get('requestId');
      const turn = store.db.prepare('SELECT t.assistant_id,t.branch_id,m.status FROM turns t JOIN messages m ON m.id=t.assistant_id WHERE t.request_id=? AND t.conversation_id=?')
        .get(requestId, id);
      const candidate = activeByConversation.get(id);
      const active = candidate?.requestId === requestId ? candidate : undefined;
      return json(200, {accepted:!!turn, turn, generating:!!active,
        state:active?.state ?? (turn?.status === 'error' ? 'failed' : turn?.status) ?? null});
    }
    if (req.method === 'POST' && action === 'stop') {
      const data = await body(req);
      const active = activeByConversation.get(id);
      const stopped = !!active && active.requestId === data.requestId;
      if (stopped) active.controller.abort();
      return json(200, {ok:true, stopped});
    }
    if (req.method === 'POST' && action === 'select-branch') {
      const {branchId, expectedBranchId} = await body(req);
      if (!uuid.test(branchId ?? '') || !uuid.test(expectedBranchId ?? '')) throw fail(400, '分支无效');
      if (activeByConversation.has(id)) throw fail(409, '请等待本会话生成结束');
      store.select(id, branchId, expectedBranchId);
      return json(200, history.page(id));
    }
    if (req.method !== 'POST' || action !== 'messages') return json(404, {error:'未找到'});
    const data = await body(req);
    const operation = data.action ?? 'send';
    if (!['send','edit','retry','regenerate'].includes(operation) ||
        (['send','edit'].includes(operation) &&
          (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 12000)) ||
        (operation !== 'send' && !uuid.test(data.targetId ?? '')) ||
        typeof data.requestId !== 'string' || !uuid.test(data.requestId) ||
        typeof data.branchId !== 'string' || !('tailId' in data))
      return json(400, {error:'消息或分支参数无效'});
    if (store.db.prepare('SELECT 1 FROM turns WHERE request_id=?').get(data.requestId))
      return json(409, {error:'这条请求已经提交，请刷新查看保存的版本', code:'duplicate_request'});
    if (activeByConversation.has(id))
      return json(409, {error:'本会话正在生成，请等待或停止当前回复', code:'conversation_busy'});
    if (activeByConversation.size >= capacity) {
      res.setHeader('Retry-After', '2');
      return json(503, {error:'聊天服务繁忙，请稍后重试。草稿已保留。', code:'generation_capacity'});
    }
    if (res.destroyed) return;
    const latest = history.read(id);
    if (data.branchId !== latest.active_branch_id || data.tailId !== latest.tail_id)
      return json(409, {error:'分支或消息位置已变化，请刷新后重试'});
    countWrite();
    if(memoAuthorization?.busy())throw fail(409,'记忆连接正在更新');
    const ids = store.begin(id, typeof data.text === 'string' ? data.text.trim() : null, turnModel, data.requestId, {
      branchId:data.branchId, tailId:data.tailId, quoteId:data.quoteId,
      action:operation, targetId:data.targetId,
    });
    if (realProvider || realRead || closeout || operation === 'edit') {
      ids.memoryPolicy = 'suppressed';
      store.db.prepare('UPDATE turns SET memory_policy=? WHERE request_id=?').run(ids.memoryPolicy,data.requestId);
    }
    const controller = new AbortController();
    const task = {requestId:data.requestId, controller, state:'accepted'};
    activeByConversation.set(id, task);
    res.on('close', () => { if (!res.writableEnded) controller.abort(); });
    res.writeHead(200, {'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
    res.flushHeaders();
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keepalive\n\n'); }, 500);
    let round;
    const emit = (event, value) => {
      if (event === 'memory') {
        round = value;
        task.state = 'generating';
      } else if (event === 'start') task.state = 'retrieving_memory';
      else if (event === 'done') task.state = 'completed';
      else if (event === 'failure') task.state = value.status === 'stopped' ? 'stopped' : 'failed';
      if (res.destroyed) return;
      if (event === 'memory') value = {status:value.status, reason:value.reason, injectedCount:value.injected?.length || 0};
      if (event === 'start') value = {conversation:history.page(id), assistantId:ids.assistantId, memoryTimeoutMs:MEMORY_LOOKUP_TIMEOUT_MS};
      res.write('event: ' + event + '\ndata: ' + JSON.stringify(value) + '\n\n');
    };
    const boundary = closeout && env.GUYAN_PHASE35==='1'
      ? /^\[p35:(before|near|race|after|timeout|peer)\]/u.exec(ids.text ?? '')?.[1] : undefined;
    async function checkpoint(phase){
      const waitBefore=boundary==='before'&&phase==='before-memory';
      const waitAfter=['near','race','after'].includes(boundary)&&phase==='after-memory';
      if(!waitBefore&&!waitAfter)return;
      const target='http://127.0.0.1:'+env.GUYAN_MOCK_HTTP_PORT+'/p35/checkpoint?phase='+phase+'&turn='+ids.assistantId;
      const response=await fetch(target,{redirect:'error',signal:controller.signal});
      if(!response.ok)throw Error('Boundary fixture unavailable');
      await response.text();
    }
    try {
      await runGeneration({store,memory,provider:attachMemoryReference(realProvider ?? mockProvider(() => round, operation), () => round),conversationId:id,ids,
        settings:{model:turnModel,instructions:personaInstructions,autoMemory:false},signal:controller.signal,emit,checkpoint:boundary?checkpoint:undefined,
        normalizeError:siwc?.siwcFailure ?? (() => ({code:'generation_failed',message:'模拟生成中断或失败。'}))});
    } finally {
      clearInterval(heartbeat);
      if (activeByConversation.get(id) === task) activeByConversation.delete(id);
      res.end();
    }
  } catch (error) {
    if (!res.headersSent) json(error.status || 500, {error:error.status ? error.message : '内部聊天服务出错'});
    else res.end();
  }
});
server.listen(port, '127.0.0.1', () => console.log((realProvider ? 'GUYAN_SIWC_READY ' : 'GUYAN_MOCK_READY ') + port));
