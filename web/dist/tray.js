export function stickerTray(send){
 const $=id=>document.getElementById('st-'+id),box=$('library'),grid=$('items'),status=$('status'),editor=$('editor'),cat=$('cat')
 let list=[],tab='all',manage=false,chosen,busy=false
 const element=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
 function message(t){status.textContent=t}
 async function api(id='',payload){
  const opts={cache:'no-store'}
  if(payload){
   const session=await fetch('/api/home')
   if(!session.ok)throw Error('请重新登录小家。')
   opts.method='POST';opts.headers={'X-CSRF-Token':(await session.json()).csrf}
   if(payload instanceof FormData)opts.body=payload
   else{opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(payload)}
  }
  const r=await fetch('/api/stickers'+id,opts)
  if(!r.ok)throw Error(({400:'请检查图片格式、名称与标签。',409:'资料已变化或表情库已满，请重新打开。',413:'图片超过 8 MiB 或动画帧数、尺寸过大。',401:'请重新登录。'})[r.status]||'表情库暂不可用。')
  return r.json()
 }
 const safe=fn=>async e=>{e?.preventDefault();if(busy)return;busy=true;try{await fn()}catch(err){message(err.message)}finally{busy=false}}
 const url=(x,k='thumb')=>'/api/stickers/'+x.id+'/'+k
 function draw(){
  const q=$('q').value.trim().toLowerCase()
  const matches=list.filter(x=>(!cat.value||x.category===cat.value)&&(tab==='all'||(tab==='fav'?x.favorite:x.used))&&[x.name,x.tags,x.category,x.description].join(' ').toLowerCase().includes(q))
  if(tab==='recent')matches.sort((a,b)=>b.used-a.used)
  for(const b of $('tabs').children)b.setAttribute('aria-pressed',b.dataset.tab===tab)
  $('manage').textContent=manage?'完成':'管理'
  grid.replaceChildren()
  if(!matches.length)grid.append(element('p',list.length?'这里还没有匹配的表情。':'导入第一张表情吧。支持多选，每张最多 8 MiB。'))
  for(const x of matches){
   const row=element('div',''),btn=element('button',''),img=new Image(),fav=element('button',x.favorite?'♥':'♡')
   img.loading='lazy';img.alt=x.description||x.name;img.src=url(x);btn.append(img,element('span',x.name))
   fav.className='st-fav';fav.setAttribute('aria-label',(x.favorite?'取消收藏':'收藏')+x.name)
   fav.onclick=safe(async()=>{await api('/'+x.id,{favorite:!x.favorite,rev:x.rev});await load()})
   btn.onclick=()=>{if(busy)return;if(manage)return edit(x);const error=send(x);if(error)message(error);else box.close()}
   row.append(btn,fav);grid.append(row)
  }
 }
 async function load(){
  list=await api()
  const old=cat.value;cat.replaceChildren(new Option('全部分类',''))
  for(const c of new Set(list.map(x=>x.category).filter(Boolean)))cat.add(new Option(c,c))
  cat.value=old;draw()
 }
 function edit(x){
  chosen=x;box.classList.toggle('editing',!!x);editor.hidden=!x
  if(!x){editor.querySelector('img').removeAttribute('src');return}
  editor.querySelector('img').src=url(x,'original')
  for(const k of ['name','category','description','tags'])editor.elements.namedItem(k).value=x[k]
  box.scrollTop=0
 }
 $('open').onclick=safe(async()=>{manage=false;edit(null);grid.replaceChildren();message('正在打开…');box.showModal();await load();message('轻点发送 · 管理可修改标签或删除')})
 $('close').onclick=()=>box.close()
 $('q').oninput=cat.onchange=draw
 $('tabs').onclick=e=>{if(e.target.dataset.tab){tab=e.target.dataset.tab;draw()}}
 $('manage').onclick=()=>{manage=!manage;draw();message(manage?'选择表情进行编辑':'轻点表情即可发送')}
 $('back').onclick=()=>edit(null)
 editor.onsubmit=safe(async()=>{await api('/'+chosen.id,{...Object.fromEntries(new FormData(editor)),rev:chosen.rev});edit(null);await load();message('已保存')})
 $('remove').onclick=safe(async()=>{if(!confirm('从表情库删除？已发送的历史表情会保留。'))return;await api('/'+chosen.id,{remove:true,rev:chosen.rev});edit(null);await load();message('已从表情库移除')})
 $('upload').onclick=()=>{if(!busy)$('files').click()}
 $('files').onchange=safe(async()=>{
  const files=[...$('files').files];$('files').value=''
  let n=0,errors=[]
  for(const f of files){
   message('正在导入 '+(n+errors.length+1)+' / '+files.length)
   try{
    if(f.size>8388608)throw Error('超过 8 MiB')
    const data=new FormData();data.append('file',f);data.append('name',Array.from(f.name.replace(/\.[^.]+$/,'').trim()||'表情').slice(0,48).join(''))
    await api('',data);n++
   }catch(e){errors.push(f.name+' '+e.message)}
  }
  tab='all';cat.value='';$('q').value='';await load();message('已导入 '+n+' 张。'+(errors.length?errors.slice(0,3).join('；'):'点管理补充描述和心情标签。'))
 })
}
