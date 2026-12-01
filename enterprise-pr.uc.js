// ==UserScript==
// @name Self-Hosted GitHub Live Folder for Zen
// @include main
// ==/UserScript==
(() => {
  'use strict';
  const { ZenLiveFoldersManager: manager } = ChromeUtils.importESModule('resource:///modules/zen/ZenLiveFoldersManager.sys.mjs');
  const { nsGithubLiveFolderProvider: Provider } = ChromeUtils.importESModule('resource:///modules/zen/GithubLiveFolder.sys.mjs');
  const PATCH = Symbol.for('zen.ghe.livefolder.session.v3');
  const ERROR = 'zen-live-folder-failed-fetch';
  const AUTH = 'zen-live-folder-github-no-auth';
  const NO_FILTER = 'zen-live-folder-github-no-filter';
  const ICON = 'chrome://browser/skin/zen-icons/selectable/logo-github.svg';
  const ITEM_ICON = 'chrome://browser/content/zen-images/favicons/github.svg';
  const TITLE = 'Self-Hosted GitHub Live Folder';
  const activeWindow = () => Services.wm.getMostRecentWindow('navigator:browser');
  const isLogin = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(name);
  class AuthError extends Error {}
  const originOf = value => {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/' || ['github.com','www.github.com'].includes(u.hostname)) throw new Error('Expected a self-hosted GitHub HTTPS origin');
    return u.origin;
  };
  function item(origin, href, title, author) {
    const url = new URL(href, origin);
    const match = url.pathname.match(/^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/);
    if (url.origin !== origin || url.username || url.password || !match || typeof title !== 'string' || !title.trim()) throw new Error('Invalid PR link');
    const repo = match[1];
    return {repo, item:{id:`${origin}/${repo}#${match[2]}`, title:title.trim(), subtitle:`${repo} · ${author || ''}`, icon:ITEM_ICON, url:`${origin}/${repo}/pull/${match[2]}`}};
  }
  // Only accept an authenticated, recognizable dashboard. Unknown pages are errors,
  // never an empty PR list (which would close native Live Folder tabs).
  function parseDashboard(text, origin, expectedUsername, currentUrl) {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const username = doc.querySelector('meta[name="user-login"]')?.getAttribute('content')?.trim();
    if (!isLogin(username) || (expectedUsername && username.toLowerCase() !== expectedUsername.toLowerCase())) throw new AuthError('Login required or different account');
    if (doc.querySelector('form[action="/session"], #login_field, #password')) throw new AuthError('Login required');
    const rows = [...doc.querySelectorAll('div[id^="issue_"]')];
    if (rows.length) {
      const entries = rows.map(row => {
        const link = row.querySelector('a[id^="issue_"]');
        if (!link) throw new Error('Unknown PR markup');
        return item(origin, link.getAttribute('href'), link.textContent, row.querySelector('.opened-by a')?.textContent?.trim());
      });
      const next = doc.querySelector('a[rel="next"], .pagination a.next_page, .pagination a[aria-label="Next Page"], .pagination a[aria-label="Next"]');
      let nextUrl = null;
      if (next) {
        const href = next.getAttribute('href');
        if (!href) throw new Error('Invalid pagination');
        const u = new URL(href, currentUrl);
        const current = new URL(currentUrl);
        const page = Number(u.searchParams.get('page'));
        if (u.origin !== origin || u.pathname !== '/pulls' || u.username || u.password || u.searchParams.get('q') !== current.searchParams.get('q') || !Number.isSafeInteger(page) || page <= Number(current.searchParams.get('page') || 1)) throw new Error('Unexpected pagination URL');
        nextUrl = u.href;
      } else {
        // If a recognizable pager offers later numeric pages but no supported next link,
        // do not silently treat this page as the last one.
        const page = Number(new URL(currentUrl).searchParams.get('page') || 1);
        for (const a of doc.querySelectorAll('.pagination a[href]')) {
          const u = new URL(a.getAttribute('href'), currentUrl);
          if (Number(u.searchParams.get('page')) > page) throw new Error('Unsupported pagination');
        }
      }
      return {username, entries, nextUrl};
    }
    // Newer dashboards can embed structured results inside their HTML. Only use
    // a result set with an explicit complete count; otherwise fail closed.
    for (const script of doc.querySelectorAll('script[type="application/json"][data-target="react-app.embeddedData"]')) {
      let data;
      try { data = JSON.parse(script.textContent); } catch { continue; }
      const result = data?.payload?.pullsDashboardSurfaceContentRoute;
      if (!Array.isArray(result?.results)) continue;
      const count = result.totalCount ?? result.total_count;
      if (!Number.isSafeInteger(count) || count !== result.results.length || result.hasNextPage === true || result.pageInfo?.hasNextPage === true) throw new Error('Unsupported JSON dashboard pagination');
      const entries = result.results.map(pr => {
        const entry = item(origin, pr.permalink, pr.title, pr.author?.displayLogin);
        if (entry.repo !== pr.repoNameWithOwner || entry.item.id !== `${origin}/${pr.repoNameWithOwner}#${pr.number}`) throw new Error('Invalid JSON PR identity');
        return entry;
      });
      return {username, entries, nextUrl:null};
    }
    const empty = [...doc.querySelectorAll('.blankslate, .Box .blankslate, [data-testid="empty-state"]')].some(node => /no (?:results matched|pull requests found|open pull requests|pull requests match)/i.test(node.textContent));
    if (empty && !doc.querySelector('.pagination a[rel="next"], .pagination a.next_page')) return {username, entries:[], nextUrl:null};
    throw new Error('Unrecognized GitHub PR dashboard');
  }
  function queryList(options) {
    const base = ['is:pr','is:open','archived:false','sort:updated-desc'];
    if (!(options.includeDrafts ?? true)) base.push('draft:false');
    for (const repo of options.repoExcludes || []) if (/^[\w.-]+\/[\w.-]+$/.test(repo)) base.push(`-repo:${repo}`);
    const filters = [];
    if (options.authorMe ?? false) filters.push('author:@me');
    if (options.assignedMe ?? true) filters.push('assignee:@me');
    if (options.reviewRequested ?? false) filters.push('review-requested:@me');
    return filters.map(filter => [...base, filter].join(' '));
  }
  async function fetchEnterprise(folder) {
    const state = folder.state;
    const origin = originOf(state.enterpriseOrigin);
    const queries = queryList(state.options || {});
    if (!queries.length) return NO_FILTER;
    let username = state.enterpriseUsername || null;
    if (username && !isLogin(username)) throw new AuthError('Invalid account');
    const items = new Map(), repos = new Set();
    for (const query of queries) {
      const url = new URL('/pulls', origin);
      url.searchParams.set('q', query);
      let next = url.href;
      const visited = new Set();
      while (next) {
        if (visited.has(next) || visited.size >= 50) throw new Error('Pagination limit');
        visited.add(next);
        // Zen's native fetch supplies the workspace's browser session. No cookie
        // extraction, credentials storage, Authorization header or external API.
        const response = await folder.fetch(next, {headers:{Accept:'text/html', 'Cache-Control':'no-cache'}});
        if ([401,403,404].includes(response.status)) throw new AuthError('Authentication required');
        if (response.status !== 200 || typeof response.text !== 'string') throw new Error('Dashboard fetch failed');
        const page = parseDashboard(response.text, origin, username, next);
        username = page.username;
        for (const entry of page.entries) { repos.add(entry.repo); items.set(entry.item.id, entry.item); }
        next = page.nextUrl;
      }
    }
    state.enterpriseUsername = username;
    state.enterpriseAuth = 'session';
    state.url = `${origin}/pulls`;
    state.repos = repos;
    return [...items.values()];
  }
  const loginAttempts = new WeakMap();
  function openLogin(folder) {
    const origin = originOf(folder.state.enterpriseOrigin);
    const el = folder.manager.getFolderForLiveFolder(folder);
    if (!el) throw new Error('Folder not available');
    const win = el.documentGlobal;
    const space = win.gZenWorkspaces.getWorkspaceFromId(el.getAttribute('zen-workspace-id'));
    const userContextId = space?.containerTabId || 0;
    const previous = loginAttempts.get(folder);
    if (previous && !previous.tab.closing && previous.tab.isConnected) { previous.win.gBrowser.selectedTab = previous.tab; return; }
    if (previous) previous.stop();
    // A real tab lets GitHub perform its own login, including enterprise SSO.
    // The target uses the same workspace container as Zen's provider fetch.
    const tab = win.gBrowser.addTrustedTab(`${origin}/pulls`, {userContextId, inBackground:false});
    win.gBrowser.selectedTab = tab;
    let running = false, timer = null;
    const deadline = Date.now() + 5 * 60 * 1000;
    const stop = () => { if (timer !== null) win.clearInterval(timer); if (loginAttempts.get(folder)?.tab === tab) loginAttempts.delete(folder); };
    const attempt = async () => {
      if (win.closed || tab.closing || !tab.isConnected || Date.now() >= deadline) {stop(); return;}
      if (running) return;
      try {
        const uri = tab.linkedBrowser?.currentURI?.spec;
        const u = new URL(uri);
        if (u.origin !== origin || u.pathname !== '/pulls') return;
        running = true;
        const result = await folder.refresh();
        if (Array.isArray(result) || result === NO_FILTER) stop();
      } catch {} finally { running = false; }
    };
    timer = win.setInterval(attempt, 5000);
    loginAttempts.set(folder, {tab, win, stop});
  }
  function patch(Class) {
    const p = Class.prototype;
    if (Object.hasOwn(p, PATCH)) return;
    const original = p.fetchItems;
    const originalAction = p.onActionButtonClick;
    const inflight = new WeakMap();
    p.fetchItems = function (...args) {
      if (!this.state.enterpriseOrigin || this.state.type !== 'pull-requests') return original.apply(this, args);
      if (inflight.has(this)) return inflight.get(this);
      const pending = fetchEnterprise(this).catch(error => {
        if (error instanceof AuthError) return AUTH;
        console.warn('[Zen GHE] Refresh failed; existing tabs retained. Check server access and dashboard compatibility.');
        return ERROR;
      }).finally(() => inflight.delete(this));
      inflight.set(this, pending);
      return pending;
    };
    p.onActionButtonClick = function (id) {
      if (this.state.enterpriseOrigin && id === AUTH) {
        try {openLogin(this);} catch {console.warn('[Zen GHE] Could not open sign-in tab');}
        return;
      }
      return originalAction.call(this, id);
    };
    Object.defineProperty(p, PATCH, {value:true});
  }
  patch(Provider);
  const ready = manager.stateRestored.promise.then(() => {
    const actual = manager.registry.get('github');
    if (!actual) throw new Error('Zen GitHub provider not available');
    patch(actual);
  });
  ready.catch(() => console.warn('[Zen GHE] Provider initialization failed'));
  async function connect(create) {
    await ready;
    const win = activeWindow();
    const value = {value:'https://github.example.com'};
    if (!Services.prompt.prompt(win, TITLE, 'Self-hosted GitHub HTTPS URL (server origin only)', value, null, {})) return;
    const origin = originOf(value.value);
    if (create) {
      const uiWin = manager.window || win;
      const element = uiWin.gZenFolders.createFolder([], {label:`PRs · ${new URL(origin).hostname}`, isLiveFolder:true, collapsed:true});
      await manager.adoptSyncedFolder(element.id, {type:'github', state:{type:'pull-requests', enterpriseOrigin:origin, enterpriseAuth:'session', options:{authorMe:true, assignedMe:true, reviewRequested:true, includeDrafts:true, repoExcludes:[]}}});
      const folder = manager.getFolder(element.id);
      if (!folder) throw new Error('Zen did not register the folder');
      uiWin.gZenFolders.setFolderUserIcon(element, ICON);
      openLogin(folder);
    } else {
      const folders = [...manager.liveFolders.values()].filter(folder => folder.state.enterpriseOrigin === origin);
      if (!folders.length) {Services.prompt.alert(win, TITLE, 'No existing Live Folder found for this server.'); return;}
      for (const folder of folders) openLogin(folder);
    }
  }
  const menu = document.getElementById('menu_ToolsPopup');
  if (!menu) {console.warn('[Zen GHE] Tools menu not found'); return;}
  for (const [id,label,create] of [['zen-ghe-create','New Self-Hosted GitHub PR Folder…',true],['zen-ghe-connect','Reconnect Self-Hosted GitHub…',false]]) {
    if (document.getElementById(id)) continue;
    const el = document.createXULElement('menuitem');
    el.id = id;
    el.setAttribute('label',label);
    el.addEventListener('command', () => connect(create).catch(() => {
      console.warn('[Zen GHE] Setup failed');
      Services.prompt.alert(activeWindow(), TITLE, 'Setup failed. Check HTTPS URL and Zen compatibility.');
    }));
    menu.appendChild(el);
  }
})();
