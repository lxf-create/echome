(() => {
  'use strict';
  const dayFormat = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short'});
  const time = stamp => new Date(stamp*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
  const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text ?? ''});
  let csrf;
  function markdown(text) {
    const body = node('div');
    body.className = 'life-prose';
    const appendInline = (parent,line) => {
      for (const token of line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g)) {
        if (token.startsWith('**') && token.endsWith('**')) parent.append(node('strong',token.slice(2,-2)));
        else if (token.startsWith('`') && token.endsWith('`')) parent.append(node('code',token.slice(1,-1)));
        else if (token.startsWith('*') && token.endsWith('*')) parent.append(node('em',token.slice(1,-1)));
        else parent.append(document.createTextNode(token));
      }
    };
    for (const part of text.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m)) {
      if (part.startsWith('```') && part.trimEnd().endsWith('```')) {
        const pre = node('pre');
        pre.append(node('code',part.slice(part.indexOf('\n')+1,part.lastIndexOf('```')).trimEnd()));
        body.append(pre);
        continue;
      }
      for (const block of part.trim().split(/\n[ \t]*\n/)) {
        if (!block) continue;
        const heading = /^(#{1,6})\s+([^\n]+)$/.exec(block);
        const lines = block.split('\n');
        const list = lines.every(line => /^[-*]\s+/.test(line)) || lines.every(line => /^\d+\.\s+/.test(line));
        const quote = lines.every(line => /^>\s?/.test(line));
        const element = node(heading ? 'h'+Math.min(6,heading[1].length+2) : list ? (/^\d/.test(block) ? 'ol' : 'ul') : quote ? 'blockquote' : 'p');
        if (list) for (const line of lines) {
          const item = node('li');
          appendInline(item,line.replace(/^(?:[-*]|\d+\.)\s+/,''));
          element.append(item);
        }
        else appendInline(element,heading ? heading[2] : quote ? lines.map(line => line.replace(/^>\s?/,'')).join('\n') : block);
        body.append(element);
      }
    }
    return body;
  }
  async function api(path,payload) {
    if (!csrf) {
      const session = await fetch('/api/home');
      if (!session.ok) throw Error('请先重新登录小家。');
      csrf = (await session.json()).csrf;
    }
    const response = await fetch('/api/life/'+path,payload === undefined ? {} : {
      method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)
    });
    if (!response.ok) throw Error(response.status===409 ? '记录已更新或保存编号已使用，请复制草稿后重新打开。' : '这次操作没有完成，请稍后再试。');
    return response.json();
  }
  for (const room of document.querySelectorAll('[data-life]')) {
    const kind = room.dataset.life;
    const journal = kind === 'journal';
    const controls = node('div'); controls.className = 'life-controls';
    const list = node('div');
    const calendar = node('div'); calendar.className = 'life-calendar';
    const feedback = node('p'); feedback.setAttribute('role','status');
    const reader = node('dialog');
    const editor = node('dialog');
    list.className='life-stream';editor.className='life-editor';reader.className='life-reader';
    const errorLine=node('p');errorLine.setAttribute('role','status');
    const search = node('input'); search.type = 'search'; search.placeholder = '搜索标题、正文或标签'; search.setAttribute('aria-label','搜索');
    const month = node('input'); month.type = 'month'; month.value = dayFormat.format(new Date()).slice(0,7); month.setAttribute('aria-label','选择月份');
    let calendarMode = false, favorites = false, selectedDay = '', page = 0, sequence = 0;
    const run = async task => { try { feedback.textContent = ''; await task(); } catch (error) { feedback.textContent = error.message; const view=editor.open?editor:reader.open?reader:null;if(view){errorLine.textContent=error.message;view.prepend(errorLine);view.scrollTop=0} } };
    function action(text,callback) {
      const button = node('button',text); button.type = 'button';
      button.onclick = () => run(callback);
      return button;
    }
    function field(form,label,name,type,max,required=false) {
      const wrap = node('label',label);
      const input = node(type === 'textarea' ? 'textarea' : 'input');
      if (type !== 'textarea') input.type = type;
      else input.rows = 6;
      input.name = name; input.required = required;
      if (max) input.maxLength = max;
      wrap.append(input); form.append(wrap); return input;
    }
    function sendForm(form,submit,callback) {
      form.onsubmit = event => {
        event.preventDefault();
        submit.disabled = true;
        void run(async () => {
          try { await callback(Object.fromEntries(new FormData(form))); }
          finally { submit.disabled = false; }
        });
      };
    }
    async function open(id) {
      const {post,feedback:flags,replies} = await api(kind+'/'+id);
      const replyForm = node('form');
      field(replyForm,'用户的回应','body','textarea',3000,true);
      const send = node('button','保存回应');
      replyForm.append(send);
      const requestId = crypto.randomUUID();
      sendForm(replyForm,send,async values => {
        await api(kind+'/'+id,{...values,action:'reply',requestId});
        await open(id);
      });
      const prose = markdown(post.body);
      const buttons = node('div'); buttons.className = 'life-feedback';
      for (const [key,label] of [['favorite','收藏'],['heart','爱心']]) {
        const toggle = action(label,async () => {
          await api(kind+'/'+id,{action:key,enabled:!flags[key]});
          await open(id);
          await load();
        });
        toggle.setAttribute('aria-pressed',Boolean(flags[key]));
        toggle.textContent = flags[key] ? '取消'+label : label;
        buttons.append(toggle);
      }
      reader.replaceChildren(action('关闭',() => reader.close()),node('h2',post.title || '小纸条'),
        node('small',author(post)+' · '+post.day+' · 保存于 '+time(post.created)+context(post)),prose,buttons,
        ...replies.map(reply => {
          const block = node('article'); block.className = 'life-reply';
          block.append(node('small','用户 · '+time(reply.created)),node('p',reply.body)); return block;
        }),replyForm);
      if(journal&&post.source==='manual')buttons.append(action('编辑日记',()=>compose(post)));
      reader.dataset.writer=post.author;
      if (!reader.open) reader.showModal();
    }
    function author(post) { if(post.channel==='chat')return '助手';return post.author==='用户'?'用户':post.source === 'wake' ? '助手 · 自主写作' : '助手文稿 · 手动录入'; }
    function context(post) { return [post.mood,post.tags].filter(Boolean).map(value => ' · '+value).join(''); }
    function compose(existing) {
      const form = node('form');
      if(!journal){
        const label=node('label','署名'),who=node('select');who.name='author';
        who.append(new Option('用户','用户'),new Option('助手 · 录入已有文稿','助手'));label.append(who);form.append(label)
      }
      field(form,'标题','title','text',150,journal);
      field(form,'日期','day','date',0,true).value = selectedDay || dayFormat.format(new Date());
      if (journal) field(form,'心情（可选）','mood','text',40);
      field(form,'标签（可选）','tags','text',180);
      field(form,'正文（支持 Markdown）','body','textarea',journal ? 24000 : 0,true);
      if(existing)for(const control of form.elements)control.value=existing[control.name]||'';
      const submit=node('button',existing?'保存修改':journal?'保存日记':'保存小纸条');
      form.append(submit);
      const requestId = crypto.randomUUID();
      sendForm(form,submit,async value => {
        const result = existing?await api(kind+'/'+existing.id,{...value,action:'edit',revision:existing.revision}):await api(kind,{...value,requestId});
        editor.close();
        await load();
        await open(result.id);
      });
      editor.replaceChildren(node('h2',existing?'编辑日记':journal?'录入日记':'写小纸条'),
        node('small',journal?'手动录入 · 保留原始创建时间':'写给彼此，或录入助手已有的文字。'),form,action('取消',() => editor.close()));
      editor.showModal();
    }
    async function load() {
      const request = ++sequence;
      const params = new URLSearchParams({q:search.value,favorites:favorites?'1':'0',offset:String(page*40)});
      calendar.hidden = !calendarMode;
      if (calendarMode) { params.set('month',month.value); params.set('day',selectedDay); }
      const result = await api(kind+'?'+params);
      if (request !== sequence) return;
      if (calendarMode) {
        const [year,m] = month.value.split('-').map(Number);
        const days = new Date(Date.UTC(year,m,0)).getUTCDate();
        const indent = (new Date(Date.UTC(year,m-1,1)).getUTCDay()+6)%7;
        calendar.replaceChildren(...['一','二','三','四','五','六','日'].map(label => node('small',label)),
          ...Array.from({length:indent},() => node('span')),
          ...Array.from({length:days},(_,index) => {
            const day = month.value+'-'+String(index+1).padStart(2,'0');
            const cell = action(String(index+1),() => { selectedDay = selectedDay===day?'':day; page=0; return load(); });
            cell.setAttribute('aria-pressed',selectedDay===day);
            cell.setAttribute('aria-label',day);cell.classList.toggle('has-entry',result.days.includes(day));
            return cell;
          }));
      }
      const posts = result.posts;
      list.replaceChildren(...posts.map(post => {
        const card = node('article'); card.className = 'life-card';
        const heading = node('h2'); heading.append(action(post.title || '小纸条',() => open(post.id)));
        card.dataset.writer=post.author;
        const stamp=node('time',journal?post.day.slice(5).replace('-',' / '):post.author);
        stamp.dateTime=post.day;
        const meta=node('small',(journal?post.day.slice(0,4)+' · ':post.day+' · ')+time(post.created).split(' ').at(-1)+context(post)+(post.favorite?'　☆':'')+(post.heart?'　♡':''));
        card.append(stamp,meta,heading,node('p',post.preview));
        card.onclick=e=>{if(!e.target.closest('button')&&!getSelection()?.toString())run(()=>open(post.id))};
        return card;
      }));
      if (!posts.length) list.append(node('p','这里还没有符合条件的文稿。'));
      if (page) list.append(action('上一页',() => { page--; return load(); }));
      if (result.more) list.append(action('下一页',() => { page++; return load(); }));
    }
    const reload = () => { page=0; return load(); };
    search.onchange = () => run(reload);
    const favoriteFilter = action('收藏',() => {
      favorites=!favorites; favoriteFilter.setAttribute('aria-pressed',favorites); return reload();
    });
    controls.append(search,favoriteFilter,action(journal?'录入日记':'写小纸条',()=>compose()));
    if (journal) {
      const switchView = action('日历',() => {
        calendarMode=!calendarMode; selectedDay=''; month.hidden=!calendarMode;
        switchView.textContent=calendarMode?'时间线':'日历'; return reload();
      });
      month.hidden = true;
      month.onchange = () => run(() => { selectedDay=''; return reload(); });
      controls.append(switchView,month);
    }
    calendar.hidden = true;
    room.append(controls,feedback,calendar,list,reader,editor);
    function refresh() {
      const [current,id] = location.hash.slice(1).split('/');
      if (current === kind) void run(async () => { await reload(); if (id) await open(id); });
      else {
        if (reader.open) reader.close();
        if (editor.open) editor.close();
      }
    }
    window.addEventListener('hashchange',refresh);
    document.addEventListener('visibilitychange',() => { if (!document.hidden && location.hash === '#'+kind) void run(load); });
    refresh();
  }
})();
