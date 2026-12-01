const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(`${__dirname}/enterprise-pr.uc.js`, 'utf8');
const origin = 'https://git.example.test';
// Minimal DOM doubles exercise the parser's selector contract, not Firefox DOM itself.
const node = (textContent='', attrs={}, children={}) => ({textContent, getAttribute:k=>attrs[k]??null, querySelector:s=>children[s]??null});
function dashboard({username='alice', prs=[], empty=false, next=null, embedded=null, login=false, links=[]}={}) {
  const rows = prs.map(pr=>node('',{}, {'a[id^="issue_"]':node(pr.title,{href:pr.href}), '.opened-by a':node(pr.author||'alice')}));
  return {querySelector(s){
    if(s==='meta[name="user-login"]') return username===null?null:node('',{content:username});
    if(s.includes('form[action')) return login?node():null;
    if(s.includes('a[rel="next"]')) return next?node('',{href:next}):null;
    return null;
  }, querySelectorAll(s){
    if(s==='div[id^="issue_"]')return rows;
    if(s.startsWith('script['))return embedded?[node(JSON.stringify(embedded))]:[];
    if(s.startsWith('.blankslate'))return empty?[node('No results matched your search.')]:[];
    if(s==='.pagination a[href]')return links.map(href=>node('',{href}));
    return [];
  }};
}
const pr=n=>({href:`/a/b/pull/${n}`,title:`PR ${n}`});
function fixture(handler) {
  const requests=[], opened=[], items=[], alerts=[], timers=[], created=[];
  const docs = new Map(); let counter=0;
  const response = doc=>{const key=String(++counter);docs.set(key,doc);return {status:200,text:key};};
  class DOMParser {parseFromString(key){if(!docs.has(key))throw Error('Missing fixture');return docs.get(key);}}
  class Provider {constructor(state){this.state=state;this.manager=manager;} fetchItems(){return 'native';} onActionButtonClick(){return 'native-action';} async fetch(url,opts){requests.push([new URL(url),opts]);return handler(new URL(url),opts,response);} async refresh(){return this.fetchItems();}}
  const win={closed:false,gZenWorkspaces:{getWorkspaceFromId:()=>({containerTabId:7})},gBrowser:{addTrustedTab:(url,opts)=>{opened.push([url,opts]);return {isConnected:true,linkedBrowser:{currentURI:{spec:url}}};}},setInterval:(cb,ms)=>{timers.push([cb,ms]);return timers.length;},clearInterval(){},gZenFolders:{createFolder:()=>({id:'f'}),setFolderUserIcon(){}}};
  const manager={stateRestored:{promise:Promise.resolve()},registry:new Map([['github',Provider]]),window:win,liveFolders:new Map(),getFolderForLiveFolder:()=>({documentGlobal:win,getAttribute:()=> 'space'}),adoptSyncedFolder:async(id,data)=>{created.push(data);manager.liveFolders.set(id,new Provider(data.state));},getFolder:id=>manager.liveFolders.get(id)};
  const document={getElementById:id=>id==='menu_ToolsPopup'?{appendChild:el=>items.push(el)}:null,createXULElement:()=>({setAttribute(){},addEventListener(type,fn){this.handler=fn;}})};
  const Services={wm:{getMostRecentWindow:()=>win},prompt:{prompt:(w,t,m,v)=>{v.value=origin;return true;},alert:(w,t,m)=>alerts.push(m)}};
  vm.runInNewContext(source,{ChromeUtils:{importESModule:url=>url.includes('Manager')?{ZenLiveFoldersManager:manager}:{nsGithubLiveFolderProvider:Provider}},Services,document,DOMParser,URL,console:{warn(){}}});
  const state={type:'pull-requests',enterpriseOrigin:origin,enterpriseUsername:'alice',options:{authorMe:true,assignedMe:true,reviewRequested:true,includeDrafts:false,repoExcludes:new Set(['x/y'])}};
  return {Provider,state,requests,opened,items,alerts,timers,created,manager};
}
const ERR='zen-live-folder-failed-fetch', AUTH='zen-live-folder-github-no-auth';
test('native provider unchanged',async()=>{const f=fixture(()=>{throw Error()});assert.equal(await new f.Provider({type:'pull-requests'}).fetchItems(),'native');});
test('session filters and deduplication preserve previous IDs; no credential headers',async()=>{const f=fixture((u,o,res)=>res(dashboard({prs:u.searchParams.get('q').includes('author:')?[pr(1),pr(2)]:[pr(2),pr(3)]})));const rows=await new f.Provider(f.state).fetchItems();assert.equal(rows.length,3);assert.equal(rows[0].id,`${origin}/a/b#1`);assert.equal(f.requests.length,3);for(const [u,o] of f.requests){assert.equal(u.origin,origin);assert.equal(u.pathname,'/pulls');assert.match(u.searchParams.get('q'),/draft:false -repo:x\/y/);assert.equal(o.headers.Authorization,undefined);assert.equal(o.headers.Accept,'text/html');}assert.match(f.requests[2][0].searchParams.get('q'),/review-requested:@me/);});
test('known authenticated empty dashboard returns empty list',async()=>{const f=fixture((u,o,res)=>res(dashboard({empty:true})));assert.equal((await new f.Provider(f.state).fetchItems()).length,0);});
test('unknown markup, network errors, foreign URLs fail closed',async()=>{for(const handler of [(u,o,res)=>res(dashboard()),()=>({status:503}), (u,o,res)=>res(dashboard({prs:[{...pr(1),href:'https://evil.example/a/b/pull/1'}]}))]){const f=fixture(handler);assert.equal(await new f.Provider(f.state).fetchItems(),ERR);}});
test('logged out and different accounts preserve tabs and return auth error',async()=>{for(const handler of [(u,o,res)=>res(dashboard({username:null,login:true})),(u,o,res)=>res(dashboard({username:'bob',prs:[pr(1)]})),()=>({status:404})]){const f=fixture(handler);assert.equal(await new f.Provider(f.state).fetchItems(),AUTH);}});
test('no filter makes no requests',async()=>{const f=fixture(()=>{throw Error()});f.state.options={assignedMe:false};assert.equal(await new f.Provider(f.state).fetchItems(),'zen-live-folder-github-no-filter');assert.equal(f.requests.length,0);});
test('same origin pagination',async()=>{const f=fixture((u,o,res)=>{if(u.searchParams.has('page'))return res(dashboard({prs:[pr(2)]}));u.searchParams.set('page','2');return res(dashboard({prs:[pr(1)],next:u.href}));});f.state.options={authorMe:true,assignedMe:false};assert.equal((await new f.Provider(f.state).fetchItems()).length,2);assert.equal(f.requests.length,2);});
test('reject cross-origin and changed-query pagination',async()=>{for(const next of ['https://evil.example/pulls?page=2',`${origin}/pulls?q=wrong&page=2`]){const f=fixture((u,o,res)=>res(dashboard({prs:[pr(1)],next})));assert.equal(await new f.Provider(f.state).fetchItems(),ERR);assert.equal(f.requests.length,1);}});
test('embedded dashboard only accepts explicitly complete results',async()=>{const payload={payload:{pullsDashboardSurfaceContentRoute:{totalCount:1,results:[{permalink:'/a/b/pull/1',repoNameWithOwner:'a/b',number:1,title:'PR 1',author:{displayLogin:'alice'}}]}}};const f=fixture((u,o,res)=>res(dashboard({embedded:payload})));assert.equal((await new f.Provider(f.state).fetchItems()).length,1);payload.payload.pullsDashboardSurfaceContentRoute.totalCount=2;assert.equal(await new f.Provider(f.state).fetchItems(),ERR);});
test('new folder opens server in the correct workspace container, without token prompt',async()=>{const f=fixture((u,o,res)=>res(dashboard({prs:[pr(1)]})));await f.items[0].handler();assert.equal(f.alerts.length,0);assert.equal(f.created.length,1);assert.equal(f.created[0].state.enterpriseAuth,'session');assert.equal(f.created[0].state.enterpriseUsername,undefined);assert.equal(f.opened[0][0],`${origin}/pulls`);assert.equal(f.opened[0][1].userContextId,7);assert.equal(f.timers[0][1],5000);await f.timers[0][0]();assert.equal(f.manager.getFolder('f').state.enterpriseUsername,'alice');});
test('auth action opens configured server, not github.com',()=>{const f=fixture(()=>{});new f.Provider(f.state).onActionButtonClick(AUTH);assert.equal(f.opened[0][0],`${origin}/pulls`);});
test('existing folder reconnect opens login without creating duplicate',async()=>{const f=fixture(()=>{});f.manager.liveFolders.set('existing',new f.Provider(f.state));await f.items[1].handler();assert.equal(f.created.length,0);assert.equal(f.opened.length,1);});
