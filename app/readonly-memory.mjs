// An isolated acceptance process gets one live topic lookup. Existing branch
// caches are still handled by MemoryLayer. A cold preference cache costs no call.
export function readonlyMemory(memo, {scopes, searchTool = 'search_memories', resource: expectedResource} = {}) {
  const grant = new Set(scopes?.split(/\s+/).filter(Boolean));
  if (!grant.size || typeof searchTool !== 'string' || !/^[A-Za-z0-9_-]+$/.test(searchTool))
    throw Error('Explicit read-only memory scope and tool are required.');
  const fetchOriginal = memo.fetcher;
  if (typeof fetchOriginal !== 'function') throw Error('Read-only memory requires a client-scoped transport');
  const normalizeRow = memo.normalize.bind(memo);
  memo.normalize = value => {
    const row = normalizeRow(value);
    const metadata = value.metadata;
    const entity = value.entity_id ?? metadata?.entity_id;
    const related = value.related_entity_ids ?? metadata?.related_entity_ids;
    const topics = value.topic_ids ?? metadata?.topic_ids;
    const ids = list => Array.isArray(list)
      ? list.filter(id => typeof id === 'string' && id.length <= 120).slice(0, 8) : undefined;
    const evidence = {};
    for (const key of ['importance','score','similarity']) {
      if (Number.isFinite(value[key])) evidence[key] = value[key];
    }
    for (const key of ['created_at','updated_at','source']) {
      const field = value[key] ?? metadata?.[key];
      if (typeof field === 'string') evidence[key] = memo.scrub(field).slice(0, 120);
    }
    return {...row, evidence,
      entity_id:typeof entity === 'string' ? entity.slice(0, 120) : undefined,
      related_entity_ids:ids(related),
      topic_ids:ids(topics),
    };
  };
  const readTokens = memo.oauth.tokens.bind(memo.oauth);
  const deny = () => { throw new Error('Read-only memory boundary'); };
  for (const name of ['safeFetch', 'persist', 'invalidateCredentials', 'redirectToAuthorization',
    'saveTokens', 'saveClientInformation', 'saveCodeVerifier', 'saveDiscoveryState', 'begin'])
    memo.oauth[name] = deny;
  memo.oauth.tokens = async () => {
    authorized = false;
    const tokens = await readTokens();
    const receivedAt = memo.oauth.data?.tokensReceivedAt;
    const scopes = new Set(typeof tokens?.scope === 'string' ? tokens.scope.split(/\s+/).filter(Boolean) : []);
    if (typeof tokens?.access_token !== 'string' || !tokens.access_token ||
        !Number.isFinite(receivedAt) || receivedAt > Date.now() ||
        !Number.isFinite(tokens.expires_in) ||
        Date.now() >= receivedAt + tokens.expires_in * 1000 - 1000 ||
        scopes.size !== grant.size || [...scopes].some(scope => !grant.has(scope)))
      throw Object.assign(Error('Read-only OAuth grant required'), {code:'auth_required'});
    authorized = true;
    return {access_token:tokens.access_token, token_type:tokens.token_type};
  };

  let lookupUsed = false;
  let searchPosts = 0;
  let reviewed = [];
  let endpoint;
  let query;
  let authorized = false;
  let status = 'credential_ready';
  let lookupSignal;
  const fetchGuard = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!authorized || url.href !== endpoint) deny();
    const method = (init.method ?? 'GET').toUpperCase();
    const rpc = method === 'POST' ? JSON.parse(init.body) : null;
    if (method === 'POST' && (!rpc || Array.isArray(rpc) || rpc.jsonrpc !== '2.0')) deny();
    if (rpc?.method === 'tools/call') {
      if (searchPosts || rpc.params?.name !== searchTool || memo.tools.search_memories !== searchTool ||
          rpc.params?.arguments?.query !== query) deny();
      searchPosts++;
    } else if (rpc && !['initialize', 'notifications/initialized', 'tools/list'].includes(rpc.method)) deny();
    else if (!rpc && method !== 'GET') deny();
    const response = await fetchOriginal(input, {...init,
      signal:init.signal ? AbortSignal.any([lookupSignal, init.signal]) : lookupSignal, redirect:'error'});
    if (response.status === 401 || response.status === 403) {
      authorized = false;
      status = 'reauth_required';
    }
    return response;
  };
  return {
    async search(text, count, options) {
      options?.signal?.throwIfAborted();
      if (text === '与助手相处的偏好、称呼、交流方式和边界') return [];
      if (lookupUsed) throw Object.assign(Error('Live search budget spent'), {code:'search_budget'});
      lookupUsed = true;
      query = text;
      const deadline = AbortSignal.timeout(22000);
      lookupSignal = options?.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
      const load = memo.oauth.load.bind(memo.oauth);
      memo.oauth.load = async url => {
        const resource = new URL(url);
        if (resource.protocol !== 'https:' || resource.username || resource.password ||
            (expectedResource && resource.href !== expectedResource)) deny();
        endpoint = resource.href;
        await load(url);
      };
      const start = performance.now();
      memo.fetcher = fetchGuard;
      try {
        const rows = await memo.search(text, count, options);
        reviewed = rows;
        console.log(JSON.stringify({event:'REAL_MEMORY_SEARCH', count:rows.length, calls:searchPosts,
          ms:Math.round(performance.now() - start)}));
        status = 'read_only';
        return rows;
      } catch (error) {
        const code = ['auth_required','permission','unsupported','invalid_response','tool_failed','unavailable'].includes(error.code)
          ? error.code : 'unavailable';
        console.log(JSON.stringify({event:'REAL_MEMORY_SEARCH_FAILED', code, calls:searchPosts,
          ms:Math.round(performance.now() - start)}));
        status = ['auth_required','permission'].includes(code) || status === 'reauth_required'
          ? 'reauth_required' : 'unavailable';
        throw error;
      } finally {
        try { await memo.close(); } finally { memo.fetcher = fetchOriginal; }
      }
    },
    async ping() {},
    connectionState() { return status; },
    verify(injected) {
      return injected.length > 0 && injected.every(item =>
        reviewed.some(row => row.id === item.id && row.content.startsWith(item.content)));
    },
  };
}

export function readonlyMemorySession(createMemo, options) {
  const resource = new URL(options.resource);
  if (resource.protocol !== 'https:' || resource.username || resource.password || resource.hash)
    throw Error('An explicit HTTPS memory resource is required');
  let status = 'credential_ready';
  let last;
  return {
    async search(text, count, request) {
      const lookup = readonlyMemory(createMemo(), {...options, resource:resource.href});
      try { return await lookup.search(text, count, request); }
      finally {
        const next = lookup.connectionState();
        if (next !== 'credential_ready') { status = next; last = lookup; }
      }
    },
    async ping() {},
    connectionState:() => status,
    verify:items => last?.verify(items) ?? false,
  };
}
