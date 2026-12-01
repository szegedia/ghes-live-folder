// ==UserScript==
// @name Zen GitHub Enterprise Live Folders
// @include main
// ==/UserScript==
(() => {
  'use strict';
  const { ZenLiveFoldersManager: manager } = ChromeUtils.importESModule('resource:///modules/zen/ZenLiveFoldersManager.sys.mjs');
  const { nsGithubLiveFolderProvider: Provider } = ChromeUtils.importESModule('resource:///modules/zen/GithubLiveFolder.sys.mjs');
  const PATCH = Symbol.for('zen.ghe.livefolder.v1');
  const ERROR = 'zen-live-folder-failed-fetch';
  const REALM = 'Zen GitHub Enterprise Live Folder PAT';
  const ICON = 'chrome://browser/skin/zen-icons/selectable/logo-github.svg';
  const activeWindow = () => Services.wm.getMostRecentWindow('navigator:browser');
  const originOf = value => {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/' || u.hostname === 'github.com') throw new Error('Enter the HTTPS origin of your Enterprise Server, without a path.');
    return u.origin;
  };
  const logins = async origin => (await Services.logins.searchLoginsAsync({origin, httpRealm: REALM})).filter(l => l.origin === origin && l.httpRealm === REALM);
  async function api(origin, token, endpoint, params = {}) {
    const url = new URL('/api/v3/' + endpoint, origin);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    const response = await activeWindow().fetch(url.href, {
      method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
      headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`},
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`);
    return response.json();
  }
  function patch(Class) {
    const p = Class.prototype;
    if (Object.hasOwn(p, PATCH)) return p[PATCH];
    const original = p.fetchItems;
    const originalAction = p.onActionButtonClick;
    const sessions = new Map();
    const inflight = new WeakMap();
    async function getToken(origin, username) {
      const key = `${origin}|${username}`;
      if (sessions.has(key)) return sessions.get(key);
      return (await logins(origin)).find(l => l.username === username)?.password;
    }
    async function fetchEnterprise(folder) {
      const {state} = folder;
      const origin = originOf(state.enterpriseOrigin);
      const username = state.enterpriseUsername;
      if (!/^[\w-]+$/.test(username || '')) throw new Error('Invalid GitHub username');
      const token = await getToken(origin, username);
      if (!token) throw new Error('No token; use the Tools menu to connect again');
      const options = state.options || {};
      const filters = [];
      if (options.authorMe ?? false) filters.push(`author:${username}`);
      if (options.assignedMe ?? true) filters.push(`assignee:${username}`);
      if (options.reviewRequested ?? false) filters.push(`review-requested:${username}`);
      if (!filters.length) return 'zen-live-folder-github-no-filter';
      const base = ['is:pr', 'is:open', 'archived:false'];
      if (!(options.includeDrafts ?? true)) base.push('draft:false');
      for (const repo of options.repoExcludes || []) {
        if (/^[\w.-]+\/[\w.-]+$/.test(repo)) base.push(`-repo:${repo}`);
      }
      const items = new Map(), repos = new Set();
      for (const filter of filters) {
        for (let page = 1; page <= 10; page++) {
          const data = await api(origin, token, 'search/issues', {q: [...base, filter].join(' '), sort: 'updated', order: 'desc', per_page: 100, page});
          if (data.incomplete_results !== false || !Array.isArray(data.items) || !Number.isInteger(data.total_count) || data.total_count > 1000) throw new Error('Incomplete GitHub search; narrow the filters');
          for (const pr of data.items) {
            const url = new URL(pr.html_url);
            const match = url.pathname.match(/^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/);
            if (url.origin !== origin || url.username || url.password || !match || !pr.pull_request || pr.state !== 'open' || typeof pr.title !== 'string') throw new Error('Unexpected GitHub search item');
            const repo = match[1];
            repos.add(repo);
            const id = `${origin}/${repo}#${match[2]}`;
            items.set(id, {id, title: pr.title, subtitle: `${repo} · ${pr.user?.login || ''}`, icon: 'chrome://browser/content/zen-images/favicons/github.svg', url: url.href, updated: Date.parse(pr.updated_at) || 0});
          }
          if (data.items.length < 100 || page * 100 >= data.total_count) break;
        }
      }
      state.repos = repos;
      return [...items.values()].sort((a,b) => b.updated - a.updated).map(({updated, ...item}) => item);
    }
    p.fetchItems = function (...args) {
      if (!this.state.enterpriseOrigin || this.state.type !== 'pull-requests') return original.apply(this, args);
      if (inflight.has(this)) return inflight.get(this);
      const pending = fetchEnterprise(this).catch(() => {
        console.warn('[Zen GHE] Refresh failed; existing tabs retained. Check token, VPN and server permissions.');
        return ERROR;
      }).finally(() => inflight.delete(this));
      inflight.set(this, pending);
      return pending;
    };
    p.onActionButtonClick = function (id) {
      if (this.state.enterpriseOrigin && id === 'zen-live-folder-github-no-auth') return this.refresh();
      return originalAction.call(this, id);
    };
    const patchState = {sessions};
    Object.defineProperty(p, PATCH, {value: patchState});
    return patchState;
  }
  patch(Provider);
  const ready = manager.stateRestored.promise.then(() => {
    const actual = manager.registry.get('github');
    if (!actual) throw new Error('Zen GitHub provider not available');
    return patch(actual);
  });
  function ask(win, title, message, initial = '', secret = false) {
    const value = {value: initial};
    const ok = secret ? Services.prompt.promptPassword(win, title, message, value, null, {}) : Services.prompt.prompt(win, title, message, value, null, {});
    return ok ? value.value.trim() : null;
  }
  async function connect(create) {
    const win = activeWindow();
    const title = 'GitHub Enterprise Live Folder';
    const {sessions} = await ready;
    const input = ask(win, title, 'GitHub Enterprise Server HTTPS URL', 'https://github.example.com');
    if (!input) return;
    const origin = originOf(input);
    const token = ask(win, title, 'Personal access token (read access to the relevant repositories)', '', true);
    if (!token) return;
    const user = await api(origin, token, 'user');
    if (!/^[\w-]+$/.test(user.login || '')) throw new Error('Could not determine GitHub username');
    const username = user.login;
    sessions.set(`${origin}|${username}`, token);
    if (Services.prompt.confirm(win, title, 'Save the token in Zen Password Manager? It may sync if password sync is enabled. Choose Cancel for session-only access.')) {
      const login = Cc['@mozilla.org/login-manager/loginInfo;1'].createInstance(Ci.nsILoginInfo);
      login.init(origin, null, REALM, username, token, '', '');
      const existing = (await logins(origin)).find(l => l.username === username);
      if (existing) Services.logins.modifyLogin(existing, login);
      else await Services.logins.addLoginAsync(login);
    }
    if (create) {
      const folder = win.gZenFolders.createFolder([], {label: `PRs · ${new URL(origin).hostname}`, isLiveFolder: true, collapsed: true});
      await manager.adoptSyncedFolder(folder.id, {type: 'github', state: {type: 'pull-requests', enterpriseOrigin: origin, enterpriseUsername: username, options: {authorMe: true, assignedMe: true, reviewRequested: true, includeDrafts: true, repoExcludes: []}}});
      if (!manager.getFolder(folder.id)) throw new Error('Zen did not register the folder');
      win.gZenFolders.setFolderUserIcon(folder, ICON);
    } else {
      for (const folder of manager.liveFolders.values()) {
        if (folder.state.enterpriseOrigin === origin && folder.state.enterpriseUsername === username) await folder.refresh();
      }
    }
  }
  const menu = document.getElementById('menu_ToolsPopup');
  if (!menu) { console.warn('[Zen GHE] Tools menu not found'); return; }
  for (const [id,label,create] of [['zen-ghe-create','New GitHub Enterprise PR Folder…',true],['zen-ghe-connect','Reconnect GitHub Enterprise…',false]]) {
    if (document.getElementById(id)) continue;
    const item = document.createXULElement('menuitem');
    item.id = id;
    item.setAttribute('label',label);
    item.addEventListener('command', () => connect(create).catch(error => {
      // Do not display or log arbitrary server responses or tokens.
      console.warn('[Zen GHE] Setup failed');
      Services.prompt.alert(activeWindow(), 'GitHub Enterprise Live Folder', 'Setup failed. Check HTTPS URL, token, VPN, and Zen compatibility.');
    }));
    menu.appendChild(item);
  }
})();
