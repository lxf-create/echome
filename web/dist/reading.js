(() => {
  'use strict';
  const el = id => document.getElementById('reading-' + id);
  const page = el('page');
  let csrf, state, timer, pending = Promise.resolve(), selectedText = '';
  let selectionAnchor, discussionAnchor, discussing = false, readerPosition = 0;
  const status = message => { el('status').textContent = message; };
  const run = task => Promise.resolve().then(task).catch(error => status(error.message));
  async function api(path = '', body) {
    const headers = body === undefined ? {} : {'X-CSRF-Token':csrf};
    if (body && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch('/api/reading' + path, {method:body === undefined ? 'GET' : 'POST', headers, body});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || (response.status === 413 ? '文件超过上传上限。' : '书房操作失败，请稍后再试。'));
    return result;
  }
  function button(label, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    node.onclick = () => run(action);
    return node;
  }
  async function authenticate() {
    if (!csrf) {
      const response = await fetch('/api/home');
      if (!response.ok) throw new Error('请先登录小家。');
      csrf = (await response.json()).csrf;
    }
  }
  async function shelf() {
    await authenticate();
    const books = await api();
    const recent=el('recent');
    recent.replaceChildren();
    if(!books.length){
      const choose=button('选择 TXT 文件',()=>el('file').click());
      recent.append('书架还是空的。把想一起读的书放在这里。',choose);
    }
    const section=el('details'),close=section.querySelector('button');
    close.onclick=()=>section.close();
    const make=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
    el('books').replaceChildren(...books.map(book => {
      const card = document.createElement('article');
      const cover = button(book.title, () => { location.hash = 'reading/' + book.id; });
      cover.className = 'reading-cover';
      cover.setAttribute('aria-label', '继续阅读 ' + book.title);
      if (book.cover) {
        try {
          const [metadata, encoded] = book.cover.split(',');
          const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
          const blob = new Blob([bytes], {type:metadata.slice(5,-7)});
          const image = new Image();
          image.alt = book.title;
          const url = URL.createObjectURL(blob);
          image.onload = image.onerror = () => URL.revokeObjectURL(url);
          image.src = url;
          cover.replaceChildren(image);
        } catch {}
      }
      const file = document.createElement('input');
      file.type = 'file';
      file.accept = 'image/png,image/jpeg,image/webp';
      file.hidden = true;
      file.onchange = () => run(async () => {
        const source = file.files[0];
        if (!source) return;
        if (source.size > 8 * 1024 * 1024) throw new Error('请选择 8 MB 以内的图片。');
        const image = await createImageBitmap(source);
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 324;
        const scale = Math.min(240 / image.width, 324 / image.height);
        const ctx=canvas.getContext('2d');ctx.fillStyle='#f4f6f7';ctx.fillRect(0,0,240,324);
        canvas.getContext('2d').drawImage(image, (240-image.width*scale)/2, (324-image.height*scale)/2, image.width*scale, image.height*scale);
        image.close();
        await api('/' + book.id,{action:'edit',title:book.title,cover:canvas.toDataURL('image/jpeg',.82)});
        await shelf();
      });

      const progress = document.createElement('small');
      const percent=Math.floor(100*(book.page+book.position/10000)/book.total);
      progress.textContent = (book.page+1)+' / '+book.total+' 页 · '+percent+'%';
      const meter=Object.assign(document.createElement('progress'),{value:percent,max:100});
      meter.setAttribute('aria-label',book.title+' 阅读进度');
      const resume=()=>{section.close();location.hash='reading/'+book.id};
      const details=button(book.title,()=>{
        section.querySelector('div').replaceChildren(make('small','共读书房  /  书籍详情'),make('h2',book.title),
          make('p',book.heading),meter.cloneNode(),make('p',progress.textContent),button('继续阅读',resume));
        section.showModal();
      });
      details.className='book-info';
      if(book.recent){
        const link=button('',resume);
        link.append(make('small','上次读到  ·  '+percent+'%'),make('strong',book.title),make('span',book.heading),meter.cloneNode(),make('b','继续阅读　→'));
        recent.append(link);
      }
      const menu = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = '更多';
      menu.append(summary,button('改书名',async () => {
        const title = await mistAsk('书名',book.title);
        if (!title?.trim()) return;
        await api('/' + book.id,{action:'edit',title,cover:book.cover});
        await shelf();
      }), button('换封面',() => file.click()), file, button('删除',async () => {
        if (!await mistAsk('删除此书及其阅读记录？')) return;
        await api('/' + book.id,{action:'delete'});
        await shelf();
      }));
      summary.textContent='•••';summary.setAttribute('aria-label','管理 '+book.title);
      card.append(cover,details,progress,meter,menu);
      return card;
    }));
    el('reader').hidden = true;
    el('shelf').hidden = false;
  }
  function save() {
    clearTimeout(timer);
    if (!state) return pending;
    const id = state.book.id;
    const payload = {action:'progress',page:state.page.number,position:Math.round(10000 * page.scrollTop / Math.max(1,page.scrollHeight-page.clientHeight)),
      theme:el('theme').value,font:Number(el('font').value),spacing:Number(el('spacing').value)};
    pending = pending.then(() => api('/' + id,payload)).catch(error => status(error.message));
    return pending;
  }
  function appearance() {
    page.dataset.theme = el('theme').value;
    el('reader').dataset.theme = el('theme').value;
    page.style.fontSize = el('font').value + 'px';
    page.style.lineHeight = Number(el('spacing').value)/10;
  }
  async function openBook(id, number, position) {
    await authenticate();
    await save();
    if (location.hash !== '#reading/' + id) return;
    state = await api('/' + id + (number === undefined ? '' : '?page=' + number));
    const book = state.book;
    el('shelf').hidden = true;
    el('reader').hidden = false;
    document.body.classList.add('reading-immersive');
    el('title').textContent = book.title;
    el('chapters').replaceChildren(...state.contents.map(({number,heading}) => {
      const link = button((number+1) + ' · ' + heading, () => {
        el('panel').close();
        return openBook(id,number);
      });
      if (number === state.page.number) link.setAttribute('aria-current','true');
      return link;
    }));
    el('theme').value = book.theme;
    el('font').value = book.font;
    el('spacing').value = book.spacing;
    appearance();
    mistTrack(el('font'));mistTrack(el('spacing'));
    selectedText = '';
    clearTouch();
    el('annotation-view').hidden = true;
    renderAnnotations();
    void fetch('/api/cards').then(r=>r.json()).then(x=>profiles89=x).catch(()=>{});
    page.scrollTop = (position ?? (book.page === state.page.number ? book.position : 0)) * Math.max(0,page.scrollHeight-page.clientHeight) / 10000;
    el('prev').disabled = state.page.number === 0;
    el('next').disabled = state.page.number === state.contents.length - 1;
    el('progress').textContent = state.page.heading + ' · ' + (state.page.number + 1) + ' / ' + state.contents.length;
    el('marks').replaceChildren(...state.marks.map(mark => {
      const item = document.createElement('li');
      item.append(button('第 ' + (mark.page+1) + ' 页',() => openBook(id,mark.page,mark.position)),
        document.createTextNode(' 用户 · ' + new Date(mark.created*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}) + ' ' + mark.quote + ' ' + mark.note),
        removalMenu('remove-mark',mark.id,mark.quote ? '取消收藏' : '删除书签'));
      return item;
    }));
    void save();
  }
  const delaySave = () => { clearTimeout(timer); timer = setTimeout(save,450); };
  page.addEventListener('scroll',delaySave,{passive:true});
  page.addEventListener('pointerdown', event => { page.pointerStart = [event.clientX,event.clientY]; });
  page.addEventListener('click', event => {
    if (event.target.closest('mark') || getSelection()?.toString() || !page.pointerStart ||
        Math.hypot(event.clientX-page.pointerStart[0],event.clientY-page.pointerStart[1]) > 8) return;
    const bounds = page.getBoundingClientRect();
    if (Math.abs(event.clientX - (bounds.left+bounds.width/2)) > bounds.width*.3) return;
    el('reader').classList.toggle('reader-tools-visible');
    el('selection').hidden = true;
  });
  function showSelection(range) {
    if (!state) return;
    // A touch selection is a DOM Range, independent of the browser's Selection.
    const quote = [...range.toString()].slice(0,1200).join('');
    if (!quote.trim()) return;
    const prefix = document.createRange();
    prefix.selectNodeContents(page);
    prefix.setEnd(range.startContainer,range.startOffset);
    selectedText = quote;
    selectionAnchor = {page:state.page.number,start:[...prefix.toString()].length,quote:selectedText};
    el('selection').hidden = false;
    const bounds = range.getBoundingClientRect();
    const popover = el('selection');
    const width = popover.offsetWidth;
    popover.style.left = Math.max(8,Math.min(innerWidth-width-8,bounds.left+(bounds.width-width)/2))+'px';
    const top = bounds.top > popover.offsetHeight+16 ? bounds.top-popover.offsetHeight-8 : bounds.bottom+(touchRange ? 34 : 8);
    popover.style.top = Math.max(8,Math.min(innerHeight-popover.offsetHeight-8,top))+'px';
  }
  document.addEventListener('selectionchange',() => {
    const selection = getSelection();
    if (!selection?.toString() || !page.contains(selection.anchorNode) || !page.contains(selection.focusNode)) return;
    showSelection(selection.getRangeAt(0));
  });
  // Chrome may suppress the compatibility click immediately after a handle drag.
  // Consume only a stationary, single-finger tap released on its original button.
  const menu = el('selection');
  let menuTap;
  menu.addEventListener('touchstart',event => {
    const button = event.target.closest('button');
    const touch = event.touches[0];
    menuTap = button && event.touches.length === 1 && touchRange
      ? {button,id:touch.identifier,x:touch.clientX,y:touch.clientY} : null;
  },{passive:true});
  menu.addEventListener('touchmove',event => {
    const touch = event.touches[0];
    if (menuTap && (event.touches.length !== 1 || Math.hypot(touch.clientX-menuTap.x,touch.clientY-menuTap.y)>10)) menuTap = null;
  },{passive:true});
  menu.addEventListener('touchcancel',() => { menuTap = null; });
  menu.addEventListener('touchend',event => {
    const tap = menuTap;
    menuTap = null;
    const touch = event.changedTouches[0];
    if (!tap || !event.cancelable || event.touches.length || touch.identifier !== tap.id ||
        document.elementFromPoint(touch.clientX,touch.clientY)?.closest('button') !== tap.button) return;
    event.preventDefault();
    tap.button.click();
  },{passive:false});
  const touchLayer = document.createElement('div');
  touchLayer.className = 'reading-touch-layer';
  el('reader').append(touchLayer);
  let touchRange, hold, finger, dragEdge, suppressClick = 0;
  function clearTouch() {
    touchRange = null;
    selectionAnchor = null;
    selectedText = '';
    touchLayer.replaceChildren();
    el('selection').hidden = true;
  }
  function offsetAt(x,y) {
    const caret = document.caretPositionFromPoint?.(x,y);
    const legacy = caret ? null : document.caretRangeFromPoint?.(x,y);
    const target = caret?.offsetNode ?? legacy?.startContainer;
    if (!target || target.nodeType !== Node.TEXT_NODE || !page.contains(target)) return offsetFromLayout(x,y);
    const prefix = document.createRange();
    prefix.selectNodeContents(page);
    prefix.setEnd(target,caret?.offset ?? legacy.startOffset);
    return [...prefix.toString()].length;
  }
  function offsetFromLayout(x,y) {
    const walker = document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
    const probe = document.createRange();
    let best = null, distance = Infinity, offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const chars = [...node.data];
      probe.selectNodeContents(node);
      const bounds = probe.getBoundingClientRect();
      if (y >= bounds.top-8 && y <= bounds.bottom+8) {
        let utf16 = 0;
        for (const [index,char] of chars.entries()) {
          probe.setStart(node,utf16);
          utf16 += char.length;
          probe.setEnd(node,utf16);
          const rect = probe.getBoundingClientRect();
          if (!rect.width || y < rect.top-4 || y > rect.bottom+4) continue;
          const score = Math.abs(x-(rect.left+rect.right)/2);
          if (score < distance) { distance = score; best = offset+index; }
        }
      }
      offset += chars.length;
    }
    return best;
  }
  function rangeFor(start,end) {
    const text = document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0, started = false;
    for (let segment = text.nextNode(); segment; segment = text.nextNode()) {
      const chars = [...segment.data];
      if (!started && start <= offset+chars.length) {
        range.setStart(segment,chars.slice(0,start-offset).join('').length);
        started = true;
      }
      if (end <= offset+chars.length) {
        range.setEnd(segment,chars.slice(0,end-offset).join('').length);
        return range;
      }
      offset += chars.length;
    }
    return null;
  }
  const handles = ['start','end'].map(edge => {
    const handle = document.createElement('span');
    handle.className = 'reading-touch-handle';
    handle.dataset.edge = edge;
    handle.onpointerdown = event => {
      event.preventDefault();
      dragEdge = edge;
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointermove = event => {
      if (dragEdge !== edge || !touchRange) return;
      const bounds = page.getBoundingClientRect();
      if (event.clientY < bounds.top+36) page.scrollTop -= 24;
      if (event.clientY > bounds.bottom-36) page.scrollTop += 24;
      const offset = offsetAt(event.clientX,Math.max(bounds.top+4,Math.min(bounds.bottom-4,event.clientY-10)));
      if (offset === null) return;
      if (edge === 'start') touchRange.start = Math.max(touchRange.end-1200,Math.min(offset,touchRange.end-1));
      else touchRange.end = Math.min(touchRange.start+1200,Math.max(offset,touchRange.start+1));
      paintTouch();
    };
    handle.onlostpointercapture = () => { dragEdge = null; suppressClick = Date.now()+450; };
    return handle;
  });
  function paintTouch() {
    if (!touchRange) return;
    const range = rangeFor(touchRange.start,touchRange.end);
    const boxes = range ? [...range.getClientRects()].filter(box => box.width && box.height) : [];
    if (!boxes.length) return;
    touchLayer.querySelectorAll('.reading-touch-fill').forEach(item => item.remove());
    for (const box of boxes) {
      const fill = document.createElement('span');
      fill.className = 'reading-touch-fill';
      Object.assign(fill.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'});
      touchLayer.prepend(fill);
    }
    for (const [index,box] of [boxes[0],boxes.at(-1)].entries()) {
      const handle = handles[index];
      if (!handle.isConnected) touchLayer.append(handle);
      handle.style.left = (index ? box.right : box.left)+'px';
      handle.style.top = box.bottom+'px';
    }
    showSelection(range);
  }
  page.addEventListener('contextmenu',event => {
    if (event.pointerType === 'touch' || matchMedia('(pointer:coarse)').matches) event.preventDefault();
  });
  page.addEventListener('pointerdown',event => {
    if (event.pointerType !== 'touch' || !state) return;
    suppressClick = 0;
    finger = {x:event.clientX,y:event.clientY,id:event.pointerId};
    clearTimeout(hold);
    hold = setTimeout(() => {
      if (!finger) return;
      const offset = offsetAt(finger.x,finger.y);
      if (offset === null) return;
      const chars = [...state.page.body];
      let start = Math.min(offset,chars.length-1);
      if (start < 0) return;
      if (/\s/.test(chars[start])) {
        if (start > 0 && /\S/.test(chars[start-1])) start--;
        else if (start+1 < chars.length && /\S/.test(chars[start+1])) start++;
        else return;
      }
      let end = start+1;
      if (/^[A-Za-z0-9]$/.test(chars[start])) {
        while (start>0 && /^[A-Za-z0-9]$/.test(chars[start-1])) start--;
        while (end<chars.length && /^[A-Za-z0-9]$/.test(chars[end])) end++;
      }
      touchRange = {start,end:Math.min(end,start+1200)};
      finger.selected = true;
      paintTouch();
    },480);
  });
  page.addEventListener('pointermove',event => {
    if (finger?.id === event.pointerId && Math.hypot(event.clientX-finger.x,event.clientY-finger.y)>9) clearTimeout(hold);
  });
  for (const type of ['pointerup','pointercancel']) page.addEventListener(type,event => {
    if (finger?.id !== event.pointerId) return;
    if (finger.selected) suppressClick = Date.now()+500;
    clearTimeout(hold); finger = null;
  });
  page.addEventListener('click',event => {
    if (Date.now()<suppressClick) { event.stopImmediatePropagation(); event.preventDefault(); }
  },true);
  document.addEventListener('pointerdown',event => {
    if (touchRange && !event.target.closest('#reading-selection,.reading-touch-handle')) clearTouch();
  },true);
  page.addEventListener('scroll',() => { if (touchRange) paintTouch(); },{passive:true});
  function removalMenu(action,id,label) {
    const menu = document.createElement('details');
    menu.className = 'reading-item-menu';
    const summary = document.createElement('summary');
    summary.textContent = '···';
    summary.setAttribute('aria-label','管理标记');
    menu.append(summary,button(label,async () => {
      if (!await mistAsk(label+'？')) return;
      const {id:book} = state.book;
      const number = state.page.number;
      await api('/'+book,{action,id});
      if (state?.book.id === book && state.page.number === number) await openBook(book,number);
    }));
    return menu;
  }
  function renderAnnotations() {
    const points = [...state.page.body];
    const annotations = state.annotations.map(item => ({...item,end:item.start_offset+[...item.quote].length}));
    const stops = [...new Set([0,points.length,...annotations.flatMap(item => [item.start_offset,item.end])])].sort((a,b) => a-b);
    page.replaceChildren(...stops.slice(0,-1).map((start,index) => {
      const text = points.slice(start,stops[index+1]).join('');
      const matches = annotations.filter(item => item.start_offset <= start && item.end > start);
      if (!matches.length) return document.createTextNode(text);
      const mark = document.createElement('mark');
      mark.textContent = text;
      mark.dataset.author = new Set(matches.map(x=>x.author)).size>1?'both':matches[0].author;
      mark.tabIndex = 0;
      mark.setAttribute('role','button');
      const show = () => {
        el('annotation-view').hidden = false;
        el('annotation-view').replaceChildren(...matches.map(item => {
          const card = document.createElement('article');
          card.className = 'reading-annotation-card';
          card.dataset.author = item.author;
          const text = document.createElement('p');
          text.textContent = (item.author === 'peer' ? '助手' : '用户') + ' · ' +
            new Date(item.created*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}) +
            '\n' + (item.note || item.quote);
          decorate89(card,item);
          return card;
        }));
        openPanel('marks');
      };
      mark.onclick = show;
      mark.onkeydown = event => { if (['Enter',' '].includes(event.key)) { event.preventDefault(); show(); } };
      return mark;
    }));
  }
  const highlight = note => run(async () => {
    if (!selectionAnchor) return;
    if (note === null) return;
    await save();
    await api('/'+state.book.id+'/annotation',{...selectionAnchor,note});
    await openBook(state.book.id,state.page.number);
  });
  el('highlight').onclick = () => highlight('');
  el('comment').onclick = async () => {const note=await mistAsk('写下你的批注','');if(note!==null)highlight(note)};
  function addDiscussion(item) {
    const block = document.createElement('article');
    const question = document.createElement('p');
    const answer = document.createElement('p');
    question.textContent = '用户 · ' + item.question;
    answer.textContent = '助手 · ' + (item.answer || '');
    block.append(question,answer);
    if(item.id)block.append(button('回到原文',()=>locate89(item)));
    el('history').append(block);
    function saveReply(id) {
      if(!item.id)block.append(button('回到原文',()=>locate89({...discussionAnchor,start_offset:discussionAnchor.start})));
      block.append(button('将回复保存为批注',async () => {
        await api('/'+discussionAnchor.book+'/annotation',{discussion:id});
        el('discussion-status').textContent = '已保存助手的批注。';
      }));
    }
    if (item.id) saveReply(item.id);
    return {answer,saveReply};
  }
  el('discuss').onclick = () => run(async () => {
    if (!selectionAnchor || discussing) return;
    await save();
    readerPosition = page.scrollTop;
    discussionAnchor = {...selectionAnchor,book:state.book.id};
    clearTouch();
    el('excerpt').textContent = '《'+state.book.title+'》 · '+state.page.heading+' · '+discussionAnchor.quote;
    el('discussion').hidden = false;
    fitKeyboard();el('question').placeholder='只聊选段，不提供后文';
    el('question').value='';
    el('discussion-status').textContent = '正在读取讨论和模型列表…';
    el('history').replaceChildren();
    el('model').replaceChildren();
    const [history, modelsResponse] = await Promise.all([
      together89().then(d=>d.discussions),fetch('/api/reading-models')
    ]);
    history.filter(x=>x.page===discussionAnchor.page&&x.start_offset===discussionAnchor.start&&x.quote===discussionAnchor.quote).forEach(addDiscussion);
    el('history').scrollTop=el('history').scrollHeight;
    if (!modelsResponse.ok) {
      el('discussion-status').textContent = '真实模型列表暂时无法读取。';
      return;
    }
    const models = await modelsResponse.json();
    el('model').replaceChildren(...models.models.map(model => new Option(model.label || model.id,model.id)));
    if (models.models.some(model => model.id === models.current)) el('model').value = models.current;
    el('discussion-status').textContent = '';
  });
  el('close-discussion').onclick = () => {
    el('discussion').hidden = true;
    page.scrollTop = readerPosition;
    if (state) void save().then(() => {
      const {id} = state.book;
      const number = state.page.number;
      return api('/'+id+'?page='+number).then(updated => {
        if (state?.book.id !== id || state.page.number !== number || !el('discussion').hidden) return;
        state.annotations = updated.annotations;
        const top = page.scrollTop;
        renderAnnotations();
        page.scrollTop = top;
      });
    }).catch(error => status(error.message));
  };
  el('discussion-form').onsubmit = event => {
    event.preventDefault();
    if (discussing || !discussionAnchor || !el('model').value || !el('question').value.trim()) return;
    const question = el('question').value.trim();
    const anchor = discussionAnchor;
    const submit = event.currentTarget.querySelector('button');
    discussing = submit.disabled = true;
    el('discussion-status').textContent = '等助手读一读这段…';
    void (async () => {
      try {
        const response = await fetch('/api/reading/'+anchor.book+'/discussion',{
          method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
          body:JSON.stringify({...anchor,question,model:el('model').value})
        });
        if (!response.ok || !response.body) throw new Error((await response.json().catch(() => ({}))).error || '这次讨论未能开始。');
        const entry = addDiscussion({question});
        let buffer = '', done = false;
        for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
          buffer += chunk;
          let boundary;
          while ((boundary = buffer.indexOf('\n\n')) !== -1) {
            const line = buffer.slice(0,boundary);
            buffer = buffer.slice(boundary+2);
            if (!line.startsWith('data: ')) continue;
            const item = JSON.parse(line.slice(6));
            if (item.type === 'delta') {entry.answer.append(item.text);el('history').scrollTop=el('history').scrollHeight;}
            if (item.type === 'error') throw new Error(item.error);
            if (item.type === 'done') { entry.saveReply(item.id); el('history').scrollTop=el('history').scrollHeight;done = true; }
          }
        }
        if (!done) throw new Error('回复中断，未保存完整讨论。');
        el('question').value = '';
        el('discussion-status').textContent = '';
      } catch (error) {
        el('discussion-status').textContent = error.message;
      } finally {
        discussing = submit.disabled = false;
      }
    })();
  };
  for (const option of ['theme','font','spacing']) el(option).oninput = () => { appearance(); delaySave(); };
  el('prev').onclick = () => run(() => openBook(state.book.id,state.page.number-1));
  el('next').onclick = () => run(() => openBook(state.book.id,state.page.number+1));
  el('back').onclick = () => { location.hash = 'reading'; };
  const saveMark = quote => run(async () => {
    const position = Math.round(10000 * page.scrollTop / Math.max(1,page.scrollHeight-page.clientHeight));
    await api('/' + state.book.id,{action:'mark',page:state.page.number,position,quote,note:''});
    status('已保存。');
    await openBook(state.book.id,state.page.number,position);
  });
  el('mark').onclick = () => saveMark('');
  el('favorite').onclick = () => saveMark(selectedText);
  function openPanel(kind) {
    for (const view of el('panel').querySelectorAll('[data-reading-panel]')) view.hidden = view.dataset.readingPanel !== kind;
    if (!el('panel').open) el('panel').showModal();
  }
  document.querySelectorAll('[data-reader-open]').forEach(control => {
    control.onclick = () => openPanel(control.dataset.readerOpen);
  });
  el('panel-close').onclick = () => el('panel').close();
  el('resize-discussion').onclick = () => {
    const expanded = el('discussion').classList.toggle('expanded');
    el('resize-discussion').textContent = expanded ? '缩小' : '展开';
  };
  function fitKeyboard() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    el('discussion').style.setProperty('--keyboard-inset', Math.max(0,innerHeight-viewport.height-viewport.offsetTop)+'px');
    el('discussion').style.setProperty('--visible-height',Math.max(140,viewport.height-24)+'px');
  }
  window.visualViewport?.addEventListener('resize',fitKeyboard);
  window.visualViewport?.addEventListener('scroll',fitKeyboard);
  let profiles89={},revision89=0;
  const make89=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
  const together89=(a)=>api('/'+state.book.id+'/together',a);
  const stamp89=t=>new Date(t*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  function refresh89(data){
    const top=page.scrollTop;
    state.annotations=data.annotations.filter(x=>x.page===state.page.number);
    clearTouch();renderAnnotations();page.scrollTop=top;
  }
  async function locate89(x,reply=false){
    const book=state.book.id;
    el('panel').close();el('discussion').hidden=true;
    if(state.page.number!==x.page)await openBook(book,x.page);
    if(!state||state.book.id!==book)return;
    const r=rangeFor(x.start_offset,x.start_offset+[...x.quote].length);
    if(!r||r.toString()!==x.quote)throw Error('原文已变化');
    page.scrollTop+=r.getBoundingClientRect().top-page.getBoundingClientRect().top-page.clientHeight*.27;
    if(window.Highlight){CSS.highlights.set('back89',new Highlight(r));setTimeout(()=>CSS.highlights.delete('back89'),1800)}
    if(reply){
      selectionAnchor={page:x.page,start:x.start_offset,quote:x.quote,...(x.author==="peer"&&x.note?{annotationId:x.id}:{})};
      el('discuss').click();
    }
  }
  async function keep89(a,b){
    const r=await together89({...a,op:'keep'});
    b.textContent=r.status==='duplicate'?'已经收藏':'已放进小盒子';
  }
  function decorate89(card,x){
    const who=profiles89[x.author],head=make89('header','');
    const label=who?.remark||who?.nickname||(x.author==='peer'?'助手':'用户');
    const face=make89('span',Array.from(label)[0]);
    if(who?.avatar){const img=new Image();img.alt=label;img.src='/api/chat-avatars/'+x.author+'?v='+encodeURIComponent(who.avatar);face.replaceChildren(img)}
    head.append(face,make89('strong',label),make89('small',stamp89(x.created)));
    const keep=button('放进小盒子',()=>keep89({id:x.id},keep));
    card.append(head,make89('blockquote',x.quote));
    if(x.note)card.append(make89('p',x.note));
    card.append(button('回到原文',()=>locate89(x)),button('接着聊',()=>locate89(x,true)),keep);
    if(x.author==='self'){
      const change=async op=>{
        const note=op==='edit'?await mistAsk('修改批注',x.note):await mistAsk('移除这条标记？');
        if(!note)return;
        try{const data=await together89({op,id:x.id,quote:x.quote,created:x.created,before:x.note,note});refresh89(data);journal89(data)}
        catch{card.append(make89('small','标记可能已变化，请刷新重试。'))}
      };
      card.append(button(x.note?'修改':'补批注',()=>change('edit')),button('移除',()=>change('delete')));
    }
  }
  async function journal89(data){
    const rev=++revision89;
    const log=el('log');
    openPanel('together');el('panel').scrollTop=0;
    log.replaceChildren(make89('small','正在翻页…'));
    data??=await together89();
    if(!state||rev!==revision89)return;
    const {peer,grant:g,annotations,discussions}=data;
    const progress=make89('div','');
    function readerPosition89(name,pos,detail){
      if(!pos){progress.append(make89('small',name+'还没开始读'));return}
      const label=name+'读到第'+(pos.page+1)+'页';
      const toggle=button(label,()=>{
        const expand=toggle.getAttribute('aria-expanded')!=='true';
        toggle.setAttribute('aria-expanded',String(expand));
        toggle.textContent=expand?label+' · '+detail:label;
      });
      toggle.setAttribute('aria-expanded','false');
      progress.append(toggle);
    }
    readerPosition89('用户',data.self,'页内滚动 '+(data.self.position/100).toFixed(2)+'%');
    readerPosition89('助手',peer,'第'+peer?.position+'字');
    log.replaceChildren(progress);
    const act=async a=>{
      if(!a)return;
      try{const d=await together89(a);refresh89(d);await journal89(d)}
      catch{log.prepend(make89('small','进度可能已更新，请刷新后重试。'))}
    };
    log.append(button('邀请读本章',async()=>{
      if(await mistAsk('允许助手读当前章节全文（含未读部分）？')){await save();await act({op:'chapter',page:state.page.number})}
    }),button('刷新',async()=>{const d=await together89();refresh89(d);journal89(d)}));
    if(g){
      log.append(make89('small','已授权 · 第 '+(g.lo+1)+' 页第 '+(g.start+1)+' 字至第 '+(g.hi+1)+' 页第 '+g.stop+' 字'));
      if(g.cursor<=g.hi&&document.body.dataset.sim89)log.append(button('模拟继续阅读',()=>act({op:'continue',from:[g.cursor,g.pos]})));
      if(data.manual&&g.cursor<=g.hi){
        const hint=make89('small','本次最多读 1,000 字，也可以只读不批注。');
        const read=button('请助手阅读',async()=>{
          if(read.disabled)return;
          read.disabled=true;hint.textContent='正在共读…';
          try{
            const res=await fetch('/api/reading-models');
            if(!res.ok)throw Error();
            const {current}=await res.json();
            const d=await together89({op:'read_now',model:current,revision:g.revision});
            if(rev!==revision89||!state||!el('panel').open)return;
            refresh89(d);await journal89(d);
          }catch{hint.textContent='未能确认共读结果，请刷新进度后再试。'}
        });
        log.append(read,hint);
      }
      log.append(button('结束共读授权',()=>act({op:'revoke'})));
    }else log.append(make89('small','也可以长按正文，只邀请助手读选中的段落。'));
    log.append(make89('h4','共读记录'));
    const list=[...annotations,...discussions].sort((a,b)=>b.created-a.created);
    if(!list.length)log.append(make89('small','还没有划线、批注或讨论。'));
    let count=0;
    function more(){
      for(const x of list.slice(count,count+12)){
        const card=make89('article','');card.className='reading-annotation-card';card.dataset.author=x.author||'thread';
        if(x.question)card.append(make89('small','书页讨论 · '+stamp89(x.created)),make89('blockquote',x.quote),make89('p','用户 · '+x.question),make89('p','助手 · '+x.answer),button('回到原文',()=>locate89(x)),button('接着聊',()=>locate89(x,true)));
        else decorate89(card,x);
        log.append(card);
      }
      count+=12;
      if(count<list.length){const btn=button('再翻一页',()=>{btn.remove();more()});log.append(btn)}
    }
    more();
  }
  el('open-discussion').onclick=el('all').onclick=()=>run(async()=>{await save();await journal89()});
  el('invite').onclick=()=>run(async()=>{
    if(!selectionAnchor)return;
    const a={...selectionAnchor,op:'invite'};
    await save();const d=await together89(a);refresh89(d);journal89(d);
  });
  el('keep').onclick=()=>run(async()=>{
    if(!selectionAnchor)return;
    const a={...selectionAnchor};await save();await keep89(a,el('keep'));
    setTimeout(()=>{el('keep').textContent='放进小盒子'},1400)
  });
  async function sync89(){
    if(!state||document.hidden||touchRange||selectionAnchor||discussing||!el('discussion').hidden||el('panel').open)return;
    const current=state;
    const d=await api('/'+state.book.id+'?page='+state.page.number);
    if(current===state&&!touchRange&&!selectionAnchor&&!el('panel').open&&el('discussion').hidden&&JSON.stringify(d.annotations)!==JSON.stringify(state.annotations))refresh89(d)
  }
  window.addEventListener('focus',()=>run(sync89));
  setInterval(()=>run(sync89),15000);

  el('file').onchange = () => { if (el('file').files.length) el('upload').requestSubmit(); };
  el('upload').onsubmit = event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const submit = form.querySelector('button');
    submit.disabled = true;
    status('正在整理小说…');
    void run(async () => {
      try { await api('',data); form.reset(); await shelf(); status('已放上书架。'); }
      finally { submit.disabled = false; }
    });
  };
  function show() {
    const id = /^#reading\/([a-f0-9]{32})$/.exec(location.hash)?.[1];
    if (id) { void run(() => openBook(id)); return; }
    const leaving = !!state;
    const flush = save();
    document.body.classList.remove('reading-immersive');
    if (el('panel').open) el('panel').close();
    el('discussion').hidden = true;
    el('reader').classList.remove('reader-tools-visible');
    if (leaving) flush.then(() => window.dispatchEvent(new Event('reading-saved')));
    state = null;
    if (location.hash === '#reading') void run(async () => { await flush; await shelf(); });
  }
  window.addEventListener('hashchange',show);
  document.addEventListener('visibilitychange',() => { if (document.hidden && state) void save(); });
  show();
})();
