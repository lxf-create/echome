(() => {
  const el=id=>document.getElementById(id);
  const root=document.documentElement;
  const motion=el('soft-motion');
  const themes={blue:'晴空蓝',leaf:'嫩叶绿',rose:'淡杏粉',moon:'月光白'};
  const defaults={theme:'blue',saturation:44,glass:33,strength:53,frost:5,motion:true};
  const controls=[
    ['saturation','主题饱和度',100],['glass','玻璃组件不透明度',100],
    ['strength','背景素材不透明度',100],['frost','磨砂程度',18]
  ];
  const prefs={...defaults};
  try{
    const stored=JSON.parse(window.housePrefs.getItem('breeze02')||'{}');
    if(Object.hasOwn(themes,stored.theme))prefs.theme=stored.theme;
    prefs.motion=stored.motion!==false;
    for(const [key,,max] of controls){
      if(key==='strength' && !stored.version && String(stored.strength)==='80')continue;
      const n=Number(stored[key]);
      if(Number.isInteger(n)&&n>=0&&n<=max)prefs[key]=n;
    }
  }catch{}
  const sample=document.querySelector('.look-sample');
  sample.prepend(document.querySelector('.nest .scene').cloneNode(true));
  for(const [key,name] of Object.entries(themes)){
    const button=document.createElement('button');
    button.type='button';button.className='b-tag';button.dataset.sky=key;
    button.textContent=name;button.onclick=()=>{prefs.theme=key;apply();persist()};
    el('tones').append(button);
  }
  for(const [key,name,max] of controls){
    const label=document.createElement('label');
    label.textContent=name;
    const input=document.createElement('input'),value=document.createElement('output');
    input.type='range';input.id='ink-'+key;input.min=0;input.max=max;
    label.htmlFor=input.id;value.id='value-'+key;value.htmlFor.add(input.id);
    label.append(value,input);
    (key==='strength'?el('wall-sliders'):el('materials')).append(label);
    input.oninput=()=>{prefs[key]=input.valueAsNumber;apply();schedule()};
    input.onchange=persist;
  }
  document.body.classList.toggle('light-gpu',navigator.deviceMemory<=4||navigator.hardwareConcurrency<=4);
  function apply(){
    root.dataset.sky=prefs.theme;
    if(!prefs.motion)document.querySelector('.first-light')?.remove();
    motion.checked=prefs.motion;
    document.body.classList.toggle('b-still',!prefs.motion);
    for(const button of el('tones').children)button.setAttribute('aria-pressed',String(button.dataset.sky===prefs.theme));
    for(const [key] of controls){
      const text=prefs[key]+(key==='frost'?'px':'%');
      const input=el('ink-'+key);
      if(input.valueAsNumber!==prefs[key])input.value=prefs[key];
      input.setAttribute('aria-valuetext',text);
      mistTrack(input);el('value-'+key).value=text;
      root.style.setProperty('--look-'+key,text);
    }
  }
  let saveTimer;
  function schedule(){clearTimeout(saveTimer);saveTimer=setTimeout(persist,140)}
  function persist(){
    clearTimeout(saveTimer);saveTimer=0;
    try{
      window.housePrefs.setItem('breeze02',JSON.stringify({...prefs,version:2}));
      el('look-status').textContent=window.housePrefs.message;
    }catch{el('look-status').textContent='浏览器未允许保存偏好，本次预览仍有效'}
  }
  window.addEventListener('pagehide',()=>{if(saveTimer)persist()});
  motion.onchange=()=>{prefs.motion=motion.checked;apply();persist()};
  el('restore-look').onclick=()=>{Object.assign(prefs,defaults);apply();persist();resetWall()};
  apply();
  // A catalogue entry supplies the file, name and initial crop. No photo bytes in window.housePrefs.
  const catalogue=[{id:'companion',name:'微风',src:'/placeholder.svg',crop:{zoom:108,x:13,y:15}}];
  const fallback=catalogue[0];
  const choices=el('wall-choice'),file=el('wall-file'),message=el('wall-status');
  const layers=[...document.querySelectorAll('.scene')];
  const crops=new Map();
  const fields=[['zoom','缩放比例',100,220],['x','水平位置',0,100],['y','垂直位置',0,100]];
  const sliders=new Map();
  let selected='',version=0,customUrl,dbPromise,writeTimer;
  let saved={};
  try { saved=JSON.parse(window.housePrefs.getItem('breeze.wall.1')||'{}')||{} }catch{}
  for(const item of [...catalogue,{id:'custom',name:'自定义图片',crop:{zoom:108,x:50,y:50}}]){
    choices.add(new Option(item.name,item.id));
    const crop={...item.crop};
    for(const [key,,min,max] of fields){
      const value=saved.crops?.[item.id]?.[key];
      if(Number.isFinite(value)&&value>=min&&value<=max)crop[key]=value;
    }
    crops.set(item.id,crop);
  }
  choices.add(new Option('关闭背景','none'));
  const customOption=choices.querySelector('[value="custom"]');
  customOption.disabled=true;
  function database(){
    return dbPromise??=new Promise((resolve,reject)=>{
      const req=indexedDB.open('echome-breeze-walls',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('assets');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  }
  async function photo(blob){return window.housePrefs.photo('home',localPhoto,blob)}
 async function localPhoto(blob){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('assets',blob?'readwrite':'readonly');
      const store=tx.objectStore('assets');
      const req=blob?store.put(blob,'custom'):store.get('custom');
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function storeWall(){
    clearTimeout(writeTimer);writeTimer=0;
    if(!selected)return;
    try{window.housePrefs.setItem('breeze.wall.1',JSON.stringify({selected,crops:Object.fromEntries(crops)}))}
    catch{message.textContent='浏览器未允许保存背景设置。'}
  }
  function paint(){
    const crop=crops.get(selected);
    for(const [key,{input,out}] of sliders){
      input.disabled=!crop;
      if(crop){input.value=crop[key];mistTrack(input)}
      out.value=crop?crop[key]+'%':'—';
    }
    for(const layer of layers){
      if(!crop)continue;
      layer.style.setProperty('--zoom',crop.zoom/100);
      layer.style.setProperty('--px',crop.x+'%');
      layer.style.setProperty('--py',crop.y+'%');
    }
  }
  for(const [key,name,min,max] of fields){
    const label=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
    input.id='wall-'+key;input.type='range';input.min=min;input.max=max;
    label.htmlFor=input.id;out.htmlFor.add(input.id);
    label.append(name,out,input);el('wall-sliders').append(label);sliders.set(key,{input,out});
    input.oninput=()=>{
      const crop=crops.get(selected);if(!crop)return;
      crop[key]=input.valueAsNumber;paint();
      clearTimeout(writeTimer);writeTimer=setTimeout(storeWall,130);
    };
    input.onchange=storeWall;
  }
  window.addEventListener('pagehide',()=>{if(writeTimer)storeWall()});
  async function display(id,save=true){
    const token=++version;
    const src=id==='custom'?customUrl:catalogue.find(item=>item.id===id)?.src;
    if(!src&&id!=='none')return;
    message.textContent='';
    try{
      const images=src?await Promise.all(layers.map(async()=>{
        const image=new Image();image.alt='';image.decoding='async';image.src=src;
        await image.decode();return image;
      })):[];
      if(token!==version)return;
      selected=id;choices.value=id;
      layers.forEach((layer,i)=>layer.replaceChildren(...(images[i]?[images[i]]:[])));
      paint();if(save)storeWall();
    }catch{
      if(token!==version)return;
      choices.value=selected||'none';
      message.textContent='背景读取失败，请重新选择图片。';
    }
  }
  function resetWall(){
    crops.set(fallback.id,{...fallback.crop});
    prefs.strength=defaults.strength;apply();persist();display(fallback.id);
  }
  choices.onchange=()=>display(choices.value);
  el('wall-default').onclick=resetWall;
  el('wall-upload').onclick=()=>file.click();
  file.onchange=async()=>{
    const image=file.files[0];file.value='';
    if(!image)return;
    const button=el('wall-upload');
    let url;
    try{
      button.disabled=true;message.textContent='正在读取图片…';
      if(!['image/png','image/jpeg','image/webp'].includes(image.type)||image.size>16*1024*1024)
        throw Error('请选择 16 MB 内的 JPG、PNG 或 WebP 图片。');
      const bytes=new Uint8Array(await image.slice(0,12).arrayBuffer());
      const signature=String.fromCharCode(...bytes);
      if(!(/^(?:\x89PNG\r\n\x1a\n|\xff\xd8\xff|RIFF[\s\S]{4}WEBP)/.test(signature)))throw Error('文件内容不是支持的图片格式。');
      const blob=image.slice(0,image.size,image.type);
      url=URL.createObjectURL(blob);
      const probe=new Image();probe.src=url;
      await probe.decode().catch(()=>{throw Error('无法解码，请换一张照片。')});
      if(probe.naturalWidth*probe.naturalHeight>32000000)throw Error('图片尺寸偏大，请选择 3200 万像素以内的图片。');
      await photo(blob).catch(()=>{throw Error('图片未保存，请检查浏览器存储权限与可用空间。')});
      const old=customUrl;
      customUrl=url;url=null;customOption.disabled=false;
      crops.set('custom',{zoom:108,x:50,y:50});
      await display('custom');
      if(old)URL.revokeObjectURL(old);
    }catch(error){message.textContent=error.message}
    finally{if(url)URL.revokeObjectURL(url);button.disabled=false}
  };
  const start=catalogue.some(item=>item.id===saved.selected)||saved.selected==='none'?saved.selected:fallback.id;
  if(saved.selected!=='custom')display(start,false);
  const initial=version;
  photo().then(blob=>{
    if(blob&&!customUrl){customUrl=URL.createObjectURL(blob);customOption.disabled=false}
    if(version===initial&&saved.selected==='custom')display(customUrl?'custom':fallback.id,false);
  }).catch(()=>{
    if(version===initial&&saved.selected==='custom'){
      display(fallback.id,false);message.textContent='无法加载本机图片，已暂用内置背景。';
    }
  });
  const previewSize=()=>sample.style.setProperty('--screen-ratio',innerWidth/innerHeight);
  previewSize();window.addEventListener('resize',previewSize);

  let timer;
  el('window-cat').addEventListener('click',()=>{
    clearTimeout(timer);timer=setTimeout(()=>el('window-cat-reply').textContent='',2400);
  });
  for(const button of document.querySelectorAll('[data-act]')){
    button.onclick=()=>{
      el(button.dataset.act).click();
      el('close-reply').textContent=el('reply').textContent;
    };
  }
  const pick=el('album-pick'),more=el('album-more'),grid=el('photos'),info=el('album-info'),box=el('lightbox');
  box.querySelector('button').onclick=()=>box.close();
  box.onclose=()=>box.querySelector('img').removeAttribute('src');
  let page,abort;
  async function album(list=false,older=false){
    abort?.abort();
    abort=new AbortController();
    const {signal}=abort;
    async function get(path){
      const response=await fetch('/api/chat/conversations'+path,{signal});
      if(!response.ok)throw Error();
      return response.json();
    }
    more.hidden=true;info.textContent='正在整理图片…';
    if(!older)grid.replaceChildren();
    try{
      if(list){
        const {conversations}=await get('');
        pick.replaceChildren(...conversations.map(c=>new Option(c.title||'未命名会话',c.id)));
        if(!pick.value){info.textContent='还没有聊天图片。';return}
      }
      const path='/'+encodeURIComponent(pick.value);
      const data=await get(path+(older?'/messages?'+new URLSearchParams({branchId:page.branchId,before:page.nextCursor}):''));
      page=data.page;
      for(const msg of [...data.messages].reverse())for(const img of msg.images||[]){
        const button=document.createElement('button'),photo=new Image();
        photo.loading='lazy';photo.alt='查看聊天图片';
        photo.src='/api/chat/conversations'+path+'/images/'+encodeURIComponent(img.id);
        button.append(photo);grid.append(button);
        button.onclick=()=>{box.querySelector('img').src=photo.src;box.showModal()};
      }
      more.hidden=!page?.hasOlder;
      info.textContent=grid.childElementCount?'':'这一页没有图片。';
    }catch(e){if(!signal.aborted)info.textContent='当前未连接聊天服务，无法读取相册。'}
  }
  el('chat-tab').addEventListener('click',()=>album(true));
  pick.onchange=()=>album();more.onclick=()=>album(false,true);
  function route(){
    if(location.hash==='#album'&&!el('chat-photos').hidden)void album(true);
    else abort?.abort();
    el('main-content').scrollTop=0;
  }
  window.addEventListener('hashchange',route);
  route();
})();
(() => {
  const link=document.getElementById('open-recent');
  const title=document.getElementById('book-title');
  const place=document.getElementById('book-place');
  const meter=document.getElementById('book-meter');
  let request;
  async function recent(){
    request?.abort();
    if(location.hash!=='#life'||document.hidden)return;
    const controller=request=new AbortController();
    try {
      const response=await fetch('/api/reading?recent=1',{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw Error();
      const {current:b}=await response.json();
      if(controller.signal.aborted)return;
      if(!b) {
        link.href='#reading';
        title.textContent='与你共读，字字有回响。';
        place.textContent='去书架选一本书　›';
        meter.hidden=true;
        return;
      }
      link.href='#reading/'+b.id;
      title.textContent=b.title;
      place.textContent=b.heading+' · 第 '+(b.page+1)+' / '+b.total+' 页';
      meter.value=(b.page+b.position/10000)/b.total;
      meter.hidden=false;
    } catch(error){
      if(controller.signal.aborted)return;
      link.href='#reading';
      title.textContent='打开共读书房';
      place.textContent='暂时读不到进度，去书架查看';
      meter.hidden=true;
    }
  }
  window.addEventListener('hashchange',recent);
  window.addEventListener('reading-saved',recent);
  document.addEventListener('visibilitychange',recent);
  recent();
})();
