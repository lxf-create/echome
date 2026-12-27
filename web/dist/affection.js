(() => {
  'use strict';

  const status = document.querySelector('#affection-status');
  let csrf;
  let rollover;
  let queue = Promise.resolve();

  async function request(options = {}) {
    const response = await fetch('/api/affection', {
      ...options, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const error = new Error('Affection request failed');
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function render(stats) {
    csrf = stats.csrf;
    for (const key of ['kisses', 'hugs', 'total']) {
      const count = document.querySelector('#affection-' + key);
      const previous = Number(count.textContent);
      count.textContent = stats[key];
      if (stats[key] > previous && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        count.getAnimations().forEach(animation => animation.cancel());
        count.animate([{scale:1},{scale:1.12},{scale:1}], {duration:260,easing:'ease-out'});
      }
    }
    status.textContent = '';
    window.clearTimeout(rollover);
    rollover = window.setTimeout(refresh, Math.max(500, stats.roll_in_ms + 100));
  }

  function schedule(task, failureMessage) {
    queue = queue.then(task).catch(() => { status.textContent = failureMessage; });
  }

  function refresh() {
    schedule(async () => render(await request()), '暂时读不到今日记录，稍后再看看。');
  }

  for (const kind of ['kiss', 'hug']) {
    document.querySelector('#' + kind).addEventListener('click', () => {
      const id = crypto.randomUUID();
      schedule(async () => {
        if (!csrf) render(await request());
        const options = {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'X-CSRF-Token': csrf},
          body: JSON.stringify({id, kind}),
        };
        let stats;
        try {
          stats = await request(options);
        } catch (error) {
          if (error.status && error.status < 500) throw error;
          stats = await request(options);
        }
        render(stats);
      }, '暂时未能确认这次记录，刷新后可查看已保存的次数。');
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) refresh();
  });
  refresh();
})();
