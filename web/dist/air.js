import {palette} from './palette.js';
const $=s=>document.querySelector(s), room=$('.chat-room'),panel=$('#air'),status=$('#air-status');
const key='breeze.chat.3', base={mode:'full',merge:true,names:true,blur:true,peerFog:3,selfFog:3,plain:false,peer:'#ffffff',self:'#b5d2e3',peerAlpha:25,selfAlpha:25,size:16,ink:23,bg:'none',opacity:35,zoom:108,x:50,y:50};
let p={...base},custom='',seq=0;
try{const saved=JSON.parse(window.housePrefs.getItem(key));for(const k in base)if(typeof saved?.[k]===typeof base[k])p[k]=saved[k]}catch{}
const controls=[];
const textCache=new WeakMap();
export function renderAir(el,text,format,live=false){
  textCache.set(el,{text,format,live});
  const bubble=el.closest('.chat-bubble');
  bubble.classList.toggle('air-long',text.length>=260);
  const chunks=p.mode==='natural'&&text.length<600&&!/[#*~_<>|$\`[\]\\]|^\s*(?:[-+>]|\d+[.)])\s/m.test(text)?text.split(/\n\s*\n/).filter(Boolean):[];
  const group=chunks.length>1&&chunks.every(t=>t.length<=110)&&!bubble.querySelector('blockquote,.chat-photo-grid');
  bubble.classList.toggle('air-group',group);
  if(group){
    if(!el.firstElementChild?.classList.contains('air-part'))el.replaceChildren();
    while(el.children.length>chunks.length)el.lastChild.remove();
    chunks.forEach((t,i)=>{
      let part=el.children[i];
      if(!part){part=document.createElement('span');part.className='air-part';el.append(part)}
      if(part.textContent!==t)part.textContent=t;
    });
  }else if(live){
    if(el.childNodes.length===1&&el.firstChild.nodeType===3&&text.startsWith(el.textContent))el.firstChild.appendData(text.slice(el.firstChild.length));
    else el.textContent=text;
  }else{
    el.replaceChildren();
    if(!/[#|`$]/.test(text)||!window.markdownit||!window.katex)format(el,text);
    else richText(el,text);
  }
}
function save(){
  try{window.housePrefs.setItem(key,JSON.stringify(p));status.textContent=window.housePrefs.message}
  catch{status.textContent='浏览器存储不可用，设置未保存'}
}
const pickers=new Map();
const tray=$('#air-palette'),scroll=$('#air-controls'),back=$('#air-back');
let active;
function exitPicker(){
 if(!active)return;
 const {opener,alpha,mark}=active;active=null;
 mark.replaceWith(alpha);tray.hidden=true;scroll.hidden=false;
 $('#air-title').textContent='聊天外观与模式';back.setAttribute('aria-label','返回聊天菜单');
 opener.focus({preventScroll:true});
}
back.addEventListener('click',e=>{if(active){e.stopImmediatePropagation();exitPicker()}},true);
panel.addEventListener('cancel',e=>{if(active){e.preventDefault();exitPicker()}});
panel.addEventListener('close',exitPicker);
function adjustHeight(){
 const v=window.visualViewport;
 panel.style.setProperty('--panel-h',(v?.height||innerHeight)+'px');
 panel.style.bottom=Math.max(0,innerHeight-(v?.height||innerHeight)-(v?.offsetTop||0))+'px';
 if(panel.open&&document.activeElement?.classList.contains('mist-code'))document.activeElement.scrollIntoView({block:'nearest'});
}
window.visualViewport?.addEventListener('resize',adjustHeight);
window.addEventListener('resize',adjustHeight);
adjustHeight();
function paint(){
  for(const [name,suffix,input,out] of controls){
    if(input.type==='checkbox')input.checked=p[name];else input.value=p[name];
    if(out){out.value=p[name]+suffix;window.mistTrack(input)}
    if(input.type!=='checkbox')room.style.setProperty('--air-'+name,p[name]+suffix);
  }
  for(const [name,opener] of pickers){
    opener.style.setProperty('--chip',p[name]);opener.textContent=p[name].toUpperCase();
    room.style.setProperty('--air-'+name,p[name]);
  }
  for(const k of ['merge','blur','plain','names'])room.classList.toggle('air-'+k,p[k]);
  for(const id of ['peerFog','selfFog'])$('#air-'+id).disabled=!p.blur;
  $('#air-mode').value=p.mode;$('#air-bg').value=p.bg;
  $('#air-crop').hidden=p.bg==='none';
}
function refreshText(){
  for(const el of room.querySelectorAll('.chat-peer .chat-text')){
    const c=textCache.get(el);if(c?.text)renderAir(el,c.text,c.format,c.live)
  }
}
for(const [name,title,min,max,suffix=''] of [
 ['names','显示消息昵称'],['merge','合并连续头像'],['blur','气泡轻磨砂'],['plain','长回复无气泡'],
 ['peer','助手 · 气泡颜色','color'],['peerAlpha','助手 · 不透明度',0,100,'%'],['peerFog','助手 · 磨砂',0,8,'px'],
 ['self','我的气泡颜色','color'],['selfAlpha','我的不透明度',0,100,'%'],['selfFog','我的磨砂',0,8,'px'],
 ['size','正文字号',14,23,'px'],['ink','文字亮度',10,37,'%'],
 ['opacity','背景不透明度',0,100,'%'],['zoom','缩放',100,220,'%'],['x','水平位置',0,100,'%'],['y','垂直位置',0,100,'%']]){
 if(min==='color'){
   const line=document.createElement('div'),opener=document.createElement('button');
   line.className='tone-line';opener.type='button';opener.id='air-'+name;opener.setAttribute('aria-label',title);
   line.append(title,opener);$('#air-options').append(line);pickers.set(name,opener);
   opener.onclick=()=>{
     const alpha=$('#air-'+name+'Alpha').parentElement,mark=document.createComment('opacity');
     active={alpha,mark,opener};alpha.before(mark);
     const editor=palette(p[name],hex=>{
       p[name]=hex;room.style.setProperty('--air-'+name,hex);
       opener.style.setProperty('--chip',hex);opener.textContent=hex.toUpperCase();
     },save);
     editor.querySelector('.tone-info').before(alpha);tray.replaceChildren(editor);scroll.hidden=true;tray.hidden=false;tray.scrollTop=0;
     $('#air-title').textContent=title;back.setAttribute('aria-label','返回聊天外观');back.focus({preventScroll:true});
   };
   continue;
 }
 const label=document.createElement('label'),input=document.createElement('input');
 label.textContent=title;input.id='air-'+name;label.htmlFor=input.id;
 input.type=min===undefined?'checkbox':'range';if(!max)input.setAttribute('role','switch');
 let out;
 if(max){input.min=min;input.max=max;out=document.createElement('output');label.append(out)}
 label.append(input);$( ['opacity','zoom','x','y'].includes(name)?'#air-crop':'#air-options').append(label);
 controls.push([name,suffix,input,out]);
 input.oninput=()=>{p[name]=input.type==='checkbox'?input.checked:max?input.valueAsNumber:input.value;paint()};
 input.onchange=save;
}
$('#air-mode').onchange=e=>{p.mode=e.target.value;refreshText();save()};
function photo(blob){return window.housePrefs.photo('chat',localPhoto,blob)}
 function localPhoto(blob){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('breeze-chat-photo',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('photos');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('photos',blob?'readwrite':'readonly'),s=tx.objectStore('photos');
    const op=blob?s.put(blob,1):s.get(1);
    tx.oncomplete=()=>{db.close();resolve(op.result)};tx.onabort=()=>{db.close();reject(tx.error)};
  };
 });
}
async function show(id,file){
 const n=++seq,wall=$('.air-wall');
 let url;
 try{
  if(id==='none'){wall.replaceChildren();p.bg=id;paint();return}
  const img=new Image();img.alt='';
  img.src=file?(url=URL.createObjectURL(file)):id==='companion'?'/placeholder.svg':id==='whisper'?'/placeholder.svg':custom;
  await img.decode();
  if(n!==seq)return;
  if(file){
   if(img.naturalWidth*img.naturalHeight>32000000)throw Error();
   await photo(file);if(n!==seq)return;
   if(custom)URL.revokeObjectURL(custom);custom=url;url=null;$('#air-bg option[value=custom]').disabled=false;
  }
  wall.replaceChildren(img);p.bg=id;paint();
 }finally{if(url)URL.revokeObjectURL(url)}
}
async function select(id,file){
 try{await show(id,file);save()}catch{paint();status.textContent='图片读取或保存失败，请检查格式和浏览器空间。'}
}
$('#air-bg').onchange=e=>select(e.target.value);
$('#air-upload').onclick=()=>$('#air-file').click();
$('#air-file').onchange=e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 if(!/^image\/(png|jpeg|webp)$/.test(f.type)||f.size>16777216){status.textContent='请选择 16 MB 以内的 JPG、PNG 或 WebP';return}
 return select('custom',f)
};
$('#air-reset').onclick=()=>{p={...base};refreshText();select('none')};
$('#air-open').onclick=()=>{$('.chat-settings').open=false;panel.showModal()};
$('#air-close').onclick=()=>panel.close();
panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)panel.close()};
for(const d of room.querySelectorAll('.chat-top details')){
 d.ontoggle=()=>{if(d.open)for(const other of room.querySelectorAll('.chat-top details'))if(other!==d)other.open=false};
 document.addEventListener('pointerdown',e=>{if(d.open&&!d.contains(e.target))d.open=false})
}
window.addEventListener('hashchange',()=>{if(panel.open)panel.close()});
paint();
if(['companion','whisper'].includes(p.bg))show(p.bg).catch(()=>show('none'));
const initial=seq;
photo().then(blob=>{
 if(blob&&!custom){custom=URL.createObjectURL(blob);$('#air-bg option[value=custom]').disabled=false}
 if(seq===initial&&p.bg==='custom')return show(custom?'custom':'none');
}).catch(()=>{if(p.bg==='custom')status.textContent='无法读取设备保存的照片'});

let md;
function richText(el,text){
 if(!md){
  md=window.markdownit({html:false,linkify:false,breaks:true}).disable(['image','link','autolink']);
  md.inline.ruler.before('escape','formula',(state,silent)=>{
   const i=state.pos;if(state.src[i]!=='$')return false;
   const mark=state.src.startsWith('$$',i)?'$$':'$';
   const end=state.src.indexOf(mark,i+mark.length);
   if(end<=i+mark.length)return false;
   if(!silent){const token=state.push('formula','math',0);token.content=state.src.slice(i+mark.length,end);token.blockMath=mark.length===2}
   state.pos=end+mark.length;return true;
  });
  md.renderer.rules.formula=(tokens,idx)=>{
   const t=tokens[idx];
   try{return window.katex.renderToString(t.content,{output:'mathml',displayMode:t.blockMath,trust:false,throwOnError:true,maxExpand:300,maxSize:12})}
   catch{return md.utils.escapeHtml(t.content)}
  };
 }
 const article=document.createElement('div');article.className='lab-rich';
 article.innerHTML=md.render(text);el.append(article);
}
