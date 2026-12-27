(() => {
  let held;
  function release() {
    held?.classList.remove('b-down');
    held = null;
  }
  document.addEventListener('pointerdown', e => {
    release();
    if (!e.isPrimary || e.button || e.pointerType === 'mouse') return;
    held = e.target.closest('button:enabled,.room-card,.bottom-nav a,.b-nav a,.hub a,.today-note,#together-days,#up-room');
    held?.classList.add('b-down');
  }, {passive:true,capture:true});
  for (const name of ['pointerup','pointercancel','blur']) window.addEventListener(name,release,true);
  for (const nav of document.querySelectorAll('.bottom-nav,.b-nav')) {
    const marker = document.createElement('i');
    marker.className = 'b-indicator';
    marker.setAttribute('aria-hidden','true');
    nav.append(marker);
    function position() {
      const a = nav.querySelector('a[aria-current=page]');
      marker.hidden = !a;
      if (!a) return;
      const {offsetLeft:x,offsetTop:y,offsetWidth:w,offsetHeight:h} = a;
      Object.assign(marker.style,{width:w+'px',height:h+'px',transform:'translate('+x+'px,'+y+'px)'});
      nav.classList.add('b-ready');
    }
    new ResizeObserver(position).observe(nav);
    new MutationObserver(position).observe(nav,{subtree:true,attributeFilter:['aria-current'],childList:true});
    position();
  }
  for (const trigger of document.querySelectorAll('[data-b-menu]')) {
    const menu = document.getElementById(trigger.dataset.bMenu);
    function toggle(open) {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded',String(open));
    }
    trigger.addEventListener('click',()=>toggle(menu.hidden));
    document.addEventListener('click',e=>{if(!trigger.contains(e.target))toggle(false)});
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !menu.hidden){toggle(false);trigger.focus()}
    });
    trigger.parentElement.addEventListener('focusout',e=>{
      if (!trigger.parentElement.contains(e.relatedTarget)) toggle(false);
    });
  }
})();
