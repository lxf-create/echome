const tones=[
 ['雾白','#f5f7fa'],['晴空蓝','#b5d2e3'],['薄荷绿','#bcdccc'],['淡杏','#efd0b8'],
 ['浅樱粉','#edc7d2'],['暮紫','#cec5e3'],['月灰','#c8d0d7'],['奶油色','#f2e3b8']
];
const clamp=x=>Math.max(0,Math.min(1,x));
function hsv(hex,oldHue){
 const [r,g,b]=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255);
 const v=Math.max(r,g,b),d=v-Math.min(r,g,b);
 const h=d===0?oldHue:(60*(v===r?(g-b)/d:v===g?2+(b-r)/d:4+(r-g)/d)+360)%360;
 return [h,v?d/v:0,v];
}
function rgb(h,s,v){
 return '#'+[5,3,1].map(n=>{
  const k=(n+h/60)%6;
  return Math.round(255*v*(1-s*Math.max(0,Math.min(1,k,4-k)))).toString(16).padStart(2,'0')
 }).join('');
}
export function palette(initial,preview,commit){
 const box=document.createElement('div');box.className='tone-editor';
 box.innerHTML='<div class="tone-set" role="group" aria-label="预设色"></div><div class="tone-info"><span></span><label>HEX <input class="mist-code" type="text" autocomplete="off" spellcheck="false" maxlength="7" autocapitalize="characters" enterkeyhint="done"></label></div><div class="tone-pad" tabindex="0" role="group" aria-label="左右调饱和度，上下调明度"><i></i></div><input class="tone-hue" type="range" min="0" max="360" step="0.1" aria-label="色相"><small role="status"></small>';
 const get=s=>box.querySelector(s),pad=get('.tone-pad'),hue=get('.tone-hue'),code=get('.mist-code'),label=get('.tone-info span'),hint=get('small');
 let [h,s,v]=hsv(initial,205),hex=initial.toLowerCase();
 const chips=tones.map(([name,color])=>{
  const b=document.createElement('button');b.type='button';b.title=name;b.setAttribute('aria-label',name);
  b.style.setProperty('--chip',color);b.onclick=()=>choose(color);
  get('.tone-set').append(b);return b;
 });
 function draw(typing=false){
  hex=rgb(h,s,v);hue.value=h;pad.style.setProperty('--h',h);
  pad.firstChild.style.left=s*100+'%';pad.firstChild.style.top=(1-v)*100+'%';
  pad.setAttribute('aria-label','饱和度 '+Math.round(s*100)+'%，明度 '+Math.round(v*100)+'%，左右和上下方向键调节');
  if(!typing)code.value=hex.toUpperCase();
  code.removeAttribute('aria-invalid');hint.textContent='';
  label.textContent='自定义';
  chips.forEach((b,i)=>{const on=tones[i][1]===hex;b.setAttribute('aria-pressed',on);if(on)label.textContent=b.title});
 }
 function update(typing=false){draw(typing);preview(hex)}
 function choose(color,typing=false){[h,s,v]=hsv(color,h);update(typing);commit()}
 code.oninput=()=>{
  const value=code.value.trim();
  if(/^#?[a-f0-9]{6}$/i.test(value))choose('#'+value.replace('#',''),true);
  else{code.setAttribute('aria-invalid','true');hint.textContent='请输入六位 HEX，例如 #B5D2E3'}
 };
 code.onblur=()=>draw();
 code.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();code.blur()}};
 hue.oninput=()=>{h=hue.valueAsNumber;update()};hue.onchange=commit;
 let pointer=null,frame=0;
 function move(e){
  if(pointer!==e.pointerId)return;
  const r=pad.getBoundingClientRect();s=clamp((e.clientX-r.left)/r.width);v=clamp(1-(e.clientY-r.top)/r.height);
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;update()});
 }
 pad.onpointerdown=e=>{
  if(e.button!==0||pointer!==null)return;
  pointer=e.pointerId;pad.setPointerCapture(pointer);move(e);
 };
 pad.onpointermove=move;
 pad.onpointerup=e=>{move(e);finish(e)};
 function finish(e){
  if(e.pointerId!==pointer)return;
  pointer=null;cancelAnimationFrame(frame);frame=0;update();commit();
 }
 pad.onlostpointercapture=pad.onpointercancel=finish;
 pad.onkeydown=e=>{
  const step=e.shiftKey ? 0.1 : 0.01;
  if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();s=clamp(s+step*((e.key==='ArrowRight')-(e.key==='ArrowLeft')));
  v=clamp(v+step*((e.key==='ArrowUp')-(e.key==='ArrowDown')));update();commit()
 };
 draw();return box;
}
