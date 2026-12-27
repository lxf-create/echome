(() => {
  'use strict';
  const button = document.getElementById('echome-install-button');
  const help = document.getElementById('echome-install-help');
  if (!button || !help) return;
  const mode = matchMedia('(display-mode: standalone)');
  let promptEvent;
  let installed = false;
  function render() {
    const standalone = installed || mode.matches || navigator.standalone === true;
    button.hidden = standalone || !promptEvent;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    help.textContent = standalone ? 'Echome 已安装。' : promptEvent ? '安装后可从主屏幕或应用列表回家。' :
      ios ? '在 Safari 点「分享」→「添加到主屏幕」，并开启「以 Web App 打开」（如有此选项）。' :
        '请查看浏览器菜单或地址栏中的「安装 Echome」或「添加到主屏幕」。';
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    render();
  });
  window.addEventListener('appinstalled', () => { installed = true; promptEvent = null; render(); });
  mode.addEventListener('change',render);
  button.addEventListener('click',async () => {
    const event = promptEvent;
    if (!event) return;
    promptEvent = null;
    button.disabled = true;
    try {
      await event.prompt();
      installed = (await event.userChoice).outcome === 'accepted';
    } catch {} finally {
      button.disabled = false;
      render();
    }
  });
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(registration => {
      let notice;
      const update = () => {
        if (!registration.waiting || !navigator.serviceWorker.controller || notice) return;
        notice = document.createElement('p');
        notice.className = 'echome-update';
        notice.setAttribute('role','status');
        notice.textContent = '新版已准备好。完成聊天、上传或编辑后，关闭所有小家窗口再打开，即可更新。';
        help.after(notice);
      };
      update();
      registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange',update));
    }).catch(() => {
      if (!mode.matches) help.textContent += ' 离线提示暂不可用，重新打开页面可重试。';
    });
  }
})();
