(() => {
  'use strict';

  const header = document.querySelector('header[data-site-page]');
  const quickStart = header.dataset.sitePage === 'quickstart';
  const routes = [
    ['', '首页', 'Home'],
    ['how', '框架实现', 'Framework Implementation'],
    ['cases', '案例库', 'Cases'],
    ['compare', '硬件平台比较', 'Hardware Comparison'],
    ['upstream', '上游贡献', 'Upstream PRs']
  ];
  let language = new URLSearchParams(location.search).get('lang');
  try {
    language ||= localStorage.getItem('nb-lang');
    const theme = localStorage.getItem('nf-theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch { /* URL and system preferences also work without storage. */ }
  language = language === 'en' ? 'en' : 'zh';

  header.innerHTML = `<div class="site-bar" data-nosnippet>
    <a class="site-brand"><svg class="brand-mark" viewBox="0 0 48 48" aria-hidden="true"><path d="M5 26Q24 -2 43 26" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M13 16.7V26M35 16.7V26M19 13V26M29 13V26" stroke="currentColor" stroke-width="1.7"/><rect x="7.5" y="32.5" width="4.5" height="5.5" rx=".8" fill="currentColor"/><rect x="36" y="32.5" width="4.5" height="5.5" rx=".8" fill="currentColor"/><rect x="4" y="26" width="7" height="6.5" rx="1" fill="currentColor"/><rect x="12.25" y="26" width="7" height="6.5" rx="1" fill="currentColor"/><rect x="28.75" y="26" width="7" height="6.5" rx="1" fill="currentColor"/><rect x="37" y="26" width="7" height="6.5" rx="1" fill="currentColor"/><rect x="20.5" y="22" width="7" height="6.5" rx="1" fill="var(--red)"/></svg><span><b>NumericBridge</b> <small>cross-stack numerics</small></span></a>
    <nav class="site-nav" id="nav"></nav>
    <div class="site-actions">
      <a class="site-control arxiv-link" href="https://arxiv.org/abs/2612.41334" target="_blank" rel="noopener" aria-label="arXiv:2612.41334" title="arXiv:2612.41334"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.75h5.25L12.75 5.25v9a.75.75 0 0 1-.75.75H4a.75.75 0 0 1-.75-.75V2.5A.75.75 0 0 1 4 1.75Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M9 1.75V5.5h3.75M5.5 8.5h5M5.5 11.25h3.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="arxiv-label">arXiv</span></a>
      <a class="site-control github-link" href="https://github.com/FreedomIntelligence/NumericBridge" target="_blank" rel="noopener" aria-label="GitHub" title="GitHub"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.49-2.7-.94-2.7-.94-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.51-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.65 7.65 0 0 1 8 3.87c.68 0 1.36.09 2 .27 1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.55.73.55 1.48v2.19c0 .21.14.46.55.38A8 8 0 0 0 8 0Z"/></svg><span class="github-label">GitHub</span></a>
      <button class="site-control" id="csv" type="button" hidden><span class="csv-label"></span><span aria-hidden="true">↓</span></button>
      <button class="site-control" id="langBtn" type="button"></button>
      <button class="site-control" id="theme" type="button">◐</button>
      <a class="quickstart-link"></a>
    </div>
  </div>`;
  const nav = header.querySelector('#nav');
  const brand = header.querySelector('.site-brand');
  const start = header.querySelector('.quickstart-link');
  const langButton = header.querySelector('#langBtn');
  const themeButton = header.querySelector('#theme');
  const csv = header.querySelector('#csv');

  function localize() {
    const en = language === 'en';
    document.documentElement.lang = en ? 'en' : 'zh-CN';
    const board = quickStart ? './?lang=' + language : '';
    brand.href = board + '#/';
    brand.setAttribute('aria-label', en ? 'NumericBridge home' : 'NumericBridge 首页');
    nav.setAttribute('aria-label', en ? 'Main navigation' : '主导航');
    nav.replaceChildren(...routes.map(([route, zhLabel, enLabel]) => {
      const link = document.createElement('a');
      link.dataset.route = route;
      link.href = board + '#/' + route;
      link.textContent = en ? enLabel : zhLabel;
      return link;
    }));
    start.textContent = en ? 'Quick Start' : '快速开始';
    start.href = quickStart ? '#model' : './quickstart.html?lang=' + language;
    if (quickStart) start.setAttribute('aria-current', 'page');
    langButton.textContent = en ? '中' : 'EN';
    langButton.title = en ? '切换到中文' : 'Switch to English';
    langButton.setAttribute('aria-label', langButton.title);
    themeButton.title = en ? 'Toggle theme' : '切换明暗';
    themeButton.setAttribute('aria-label', themeButton.title);
    csv.title = en ? 'Export CSV' : '导出 CSV';
    csv.setAttribute('aria-label', csv.title);
    csv.querySelector('.csv-label').textContent = csv.title;
  }

  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  function isDark() {
    const theme = document.documentElement.dataset.theme;
    return theme ? theme === 'dark' : systemDark.matches;
  }
  function syncTheme() {
    document.querySelector('meta[name="theme-color"]').content = isDark() ? '#0b0c0e' : '#f7f5f2';
    themeButton.setAttribute('aria-pressed', String(isDark()));
  }
  themeButton.addEventListener('click', () => {
    const theme = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('nf-theme', theme); } catch { /* Use the choice for this page. */ }
    syncTheme();
  });
  systemDark.addEventListener('change', syncTheme);
  langButton.addEventListener('click', () => {
    language = language === 'en' ? 'zh' : 'en';
    try { localStorage.setItem('nb-lang', language); } catch { /* Keep using the URL preference. */ }
    const url = new URL(location.href);
    url.searchParams.set('lang', language);
    if (quickStart) {
      history.replaceState(history.state, '', url);
      localize();
      document.dispatchEvent(new Event('nb-language-change'));
    } else {
      location.replace(url.href);
    }
  });
  localize();
  syncTheme();
})();
