const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(`${__dirname}/enterprise-pr.uc.js`, 'utf8');
const origin = 'https://git.example.test';
function fixture(handler) {
  const requests = [];
  class Provider { constructor(state) { this.state = state; } fetchItems() { return 'native'; } onActionButtonClick() {} }
  const manager = {stateRestored:{promise:Promise.resolve()},registry:new Map([['github',Provider]])};
  const window = {fetch: async (url, opts) => {const u = new URL(url); requests.push([u,opts]); return handler(u,opts);}};
  vm.runInNewContext(source, {ChromeUtils:{importESModule: url => url.includes('Manager') ? {ZenLiveFoldersManager:manager} : {nsGithubLiveFolderProvider:Provider}}, Services:{wm:{getMostRecentWindow:()=>window},logins:{searchLoginsAsync:async()=>[{origin,httpRealm:'Zen GitHub Enterprise Live Folder PAT',username:'alice',password:'test-token'}]}}, document:{getElementById:()=>null}, URL,AbortSignal,console:{warn(){}}});
  const state = {type:'pull-requests',enterpriseOrigin:origin,enterpriseUsername:'alice',options:{authorMe:true,assignedMe:true,reviewRequested:true,includeDrafts:false,repoExcludes:new Set(['x/y'])}};
  return {Provider,state,requests};
}
function pr(n) {return {html_url:`${origin}/a/b/pull/${n}`,title:`PR ${n}`,user:{login:'alice'},state:'open',pull_request:{},updated_at:`2026-01-${String(n).padStart(2,'0')}T00:00:00Z`};}
const result = items => ({ok:true,json:async()=>({incomplete_results:false,total_count:items.length,items})});
test('native provider remains unchanged', async()=> {const {Provider}=fixture(()=>{throw Error()}); assert.equal(await new Provider({type:'pull-requests'}).fetchItems(),'native');});
test('OR filters, deduplication, sorted, origin restricted, no cookies or redirects',async()=>{const {Provider,state,requests}=fixture(u=>result(u.searchParams.get('q').includes('author:')?[pr(1),pr(2)]:[pr(2),pr(3)])); const folder=new Provider(state);const rows=await folder.fetchItems(); assert.equal(rows.length,3);assert.equal(rows[0].title,'PR 3');assert.equal(requests.length,3);for(const [u,o] of requests){assert.equal(u.origin,origin);assert.match(u.searchParams.get('q'),/draft:false -repo:x\/y/);assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');assert.equal(o.headers.Authorization,'Bearer test-token');}});
test('error, incomplete search, foreign URL preserve existing result',async()=>{for(const handler of [()=>({ok:false,status:403}),()=>({ok:true,json:async()=>({incomplete_results:true,items:[],total_count:0})}),()=>result([{...pr(1),html_url:'https://evil.example/a/b/pull/1'}])]){const {Provider,state}=fixture(handler);assert.equal(await new Provider(state).fetchItems(),'zen-live-folder-failed-fetch');}});
test('successful empty result removes closed PRs via native sync',async()=>{const {Provider,state}=fixture(()=>result([]));assert.equal((await new Provider(state).fetchItems()).length,0);});
test('no filter returns native error',async()=>{const {Provider,state,requests}=fixture(()=>result([]));state.options={assignedMe:false};assert.equal(await new Provider(state).fetchItems(),'zen-live-folder-github-no-filter');assert.equal(requests.length,0);});
test('pagination',async()=>{const {Provider,state,requests}=fixture(u=>({ok:true,json:async()=>({incomplete_results:false,total_count:101,items:u.searchParams.get('page')==='1'?Array.from({length:100},(_,i)=>pr(i+1)):[pr(101)]})}));state.options={authorMe:true,assignedMe:false};assert.equal((await new Provider(state).fetchItems()).length,101);assert.equal(requests.length,2);});
