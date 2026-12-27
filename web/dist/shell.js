(() => {
  'use strict';

  const rooms = [
    { id: 'home', icon: '⌂', title: '首页' },
    { id: 'reading', icon: '▤', title: '共读书房', note: '与你共读，字字有回响。' },
    { id: 'chat', icon: '💌', title: '聊天室', note: '留一张沙发，坐下来慢慢说。' },
    { id: 'notes', icon: '✉', title: '小纸条', note: '想法、读书心得，和想对你说的话。' },
    { id: 'journal', icon: '🌙', title: '日记', note: '翻看我们给小家写下的日子。' },
    { id: 'moon', icon: '🐈', title: '小猫的角落', note: '去窗边看看，小猫醒了没有。' },
    { id: 'settings', icon: '⚙', title: '小家设置', note: '把家收拾成我们喜欢的样子。' },
  ];
  rooms.push(...Object.entries({life:'生活',us:'我们',dates:'纪念日',fridge:'冰箱留言',close:'亲密互动',album:'相册'}).map(([id,title])=>({id,title,icon:'·'})));
  const extra = [
    { id: 'touch', icon: '✧', title: '触感空间', note: '留下一点指尖的温度。', href: '/touch' },
    { id: 'daily', icon: '☼', title: '日常感知', note: '看看今天的节奏。', href: '/daily' },
  ];
  const directory = [...rooms.filter(room => room.id !== 'settings'), ...extra, ...rooms.filter(room => room.id === 'settings')];

  function span(className, text) {
    const element = document.createElement('span');
    element.className = className;
    element.textContent = text;
    return element;
  }

  function roomLink(room, card = false) {
    const link = document.createElement('a');
    link.href = room.href || '#' + room.id;
    if (!room.href) link.dataset.destination = room.id;
    const icon = span('room-icon', room.icon);
    icon.setAttribute('aria-hidden', 'true');
    link.append(icon, span('room-label', room.title));
    if (card) {
      link.className = 'room-card';
      link.dataset.style = room.id;
      const arrow = span('room-arrow', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      link.append(span('room-note', room.note), arrow);
    }
    return link;
  }

  const drawer = document.querySelector('#drawer');
  const trigger = document.querySelector('#open-menu');
  const links = document.querySelector('#drawer-links');
  const mobile = document.querySelector('#mobile-links');

  const panels = [...document.querySelectorAll('[data-room]')];
  const main = document.querySelector('#main-content');
  document.querySelector('.skip').addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
  links.append(...directory.map(room => roomLink(room)));
  const navPaths = {
    home:'M3 10 12 3l9 7M5 9v11h14V9m-10 11v-6h6v6',
    chat:'M20 15a2 2 0 0 1-2 2H9l-5 3V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2zM8 9h8m-8 4h5',
    notes:'M3 6h18v12H3zm0 1 9 6 9-6',
    journal:'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14',
    settings:'M4 7h16M4 12h16M4 17h16M8 5v4m8 1v4m-6 1v4',
  };
  const sections={life:['reading','notes','journal','album','fridge'],us:['dates','moon','close','touch','daily','settings']};
  Object.assign(navPaths,{
    life:'M4 4h7v7H4zM15 4h5v7h-5zM4 15h7v5H4zM15 15h5v5h-5z',
    us:'M12 20S2 14 2 8.5C2 3 9 2 12 7c3-5 10-4 10 1.5C22 14 12 20 12 20Z',
    reading:'M12 7Q8 4 3 5v14q5-1 9 2 4-3 9-2V5q-5-1-9 2v14',
    dates:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15h3',
    fridge:'M5 3h14v12l-6 6H5zM13 21v-6h6M9 8h6M9 11h3',
    moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
    close:'M12 12C1-2-1 23 12 12c13-11 11 14 0 0Z',
    touch:'M12 2Q12 12 2 12q10 0 10 10 0-10 10-10Q12 12 12 2Z',
    daily:'M2 12h5l3-8 4 16 3-8h5',
    album:'M3 4h18v16H3zM3 17l6-6 6 6 3-3 3 3M15 8h2v2h-2z'
  });
  function item(id){
    const room=directory.find(r=>r.id===id);
    const link=roomLink(room);
    if(id==='chat') link.lastChild.textContent='聊天';
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',navPaths[id]);svg.append(path);link.firstChild.replaceWith(svg);
    return link;
  }
  mobile.append(...['home','chat','life','us'].map(item));
  for(const [name,ids] of Object.entries(sections)) document.getElementById(name+'-links').append(...ids.filter(id=>id!=='reading'&&id!=='moon').map(item));
  const up=document.getElementById('up-room');
  const date = new Date();
  const stamp = document.querySelector('#house-date');
  const timeZone = 'Asia/Shanghai';
  stamp.dateTime = new Intl.DateTimeFormat('sv-SE', {timeZone, dateStyle: 'short'}).format(date);
  stamp.textContent = new Intl.DateTimeFormat('zh-CN', {
    timeZone, month: 'long', day: 'numeric', weekday: 'long',
  }).format(date);

  trigger.addEventListener('click', () => {
    drawer.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  });
  document.querySelector('#close-menu').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', event => {
    if (event.target !== drawer) return;
    const bounds = drawer.getBoundingClientRect();
    if (event.clientX > bounds.right || event.clientY > bounds.bottom) drawer.close();
  });
  drawer.addEventListener('close', () => trigger.setAttribute('aria-expanded', 'false'));
  links.addEventListener('click', event => {
    if (event.target.closest('a')) drawer.close();
  });
  matchMedia('(max-width: 700px)').addEventListener('change', event => {
    if (event.matches && drawer.open) drawer.close();
  });

  const routes = new Map(rooms.map(item => [item.id,item]));
  const navLinks = [...links.querySelectorAll('a'), ...mobile.querySelectorAll('a')];
  let previous;
  function showRoom(moveFocus = false) {
    const fragment = location.hash.slice(1).replace(/^reading\/[a-f0-9]{32}$/, 'reading')
      .replace(/^(notes|journal)\/[a-f0-9-]{36}$/, '$1');
    const room = routes.get(fragment) || rooms[0];
    if (previous === room.id) return;
    previous = room.id;
    const parent=Object.keys(sections).find(k=>sections[k].includes(room.id));
    document.body.dataset.page=room.id;
    document.body.classList.toggle('is-main',!parent && room.id!=='chat');
    up.hidden=!parent;
    up.href='#'+(parent||'home');
    up.textContent=parent==='life'?'‹  生活':'‹  我们';
    for (const panel of panels) {
      const hidden = panel.dataset.room !== room.id;
      if (panel.hidden !== hidden) panel.hidden = hidden;
    }
    for (const link of navLinks) {
      if (link.dataset.destination === (mobile.contains(link) && parent || room.id)) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    document.title = room.id === 'home' ? 'Breeze 的小家' : room.title + ' · Breeze 的小家';
    if (moveFocus) {
      main.focus({preventScroll: true});
      window.scrollTo({top: 0, behavior: 'instant'});
    }
  }
  window.addEventListener('hashchange', () => showRoom(true));
  showRoom();
})();
