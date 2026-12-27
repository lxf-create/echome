let csrf;
const base = '/api/chat/';

export async function chatRequest(path, body, signal) {
  if (body !== undefined && !csrf) {
    const session = await fetch('/api/home', {signal});
    if (!session.ok) throw Error('请重新登录小家。');
    csrf = (await session.json()).csrf;
  }
  const multipart = body instanceof FormData;
  const options = body === undefined ? {signal} : {
    signal, method:'POST', body:multipart ? body : JSON.stringify(body),
    headers:{...(!multipart && {'Content-Type':'application/json'}),'X-CSRF-Token':csrf},
  };
  const response = await fetch(base + path, options);
  if (!response.ok) {
    if (response.status === 403) csrf = undefined;
    const data = await response.json().catch(() => ({}));
    throw Error(data.error || (multipart && response.status === 413
      ? '图片总大小超过上限，请减少图片后再试。' : '聊天连接失败，请重连。'));
  }
  return response;
}

export async function chatEvents(response, receive) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      buffer += value;
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const [event, data] = frame.split('\n');
        if (event.startsWith('event: ') && data?.startsWith('data: '))
          receive(event.slice(7), JSON.parse(data.slice(6)));
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
