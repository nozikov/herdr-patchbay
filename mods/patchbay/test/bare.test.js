import './stubs/hooks.mjs';
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {liveAgents, bareId, isBareId, isSessionId, addressIds, idChanges, liveSessions, liveShells} from '../lib/live.js';
import { relink, parseStore, stampBare } from '../lib/store.js';
import {matchPending} from '../lib/new-session.js';
import {parseConfig} from '../lib/config.js';
import {H, resetHost} from './stubs/ui.mjs';
const {default: Patchbay} = await import('../main.js');
const config = parseConfig('{}', '/h');
const term = (address='t6m', key='opencode', pid=16397) => ({address,state:'live',program:{key,name:key==='opencode'?'OpenCode':'Codex',icon:`icons/${key}.svg`,agent:true},foreground:{pid,argv:[key],cwd:'/repo'},labels:{'herdr.tab':address}});
const live = (terms, bindings={}) => liveAgents(terms, { agents: [], spaces: [], pids: {}, bindings });
beforeEach(()=>resetHost());
test('an agent with no id is a session; remote ids are safe and hyphens recognized',()=>{
 const [a]=live([term()]); assert.equal(a.id,'t-t6m-16397'); assert.equal(a.bare,true);assert.equal(a.agent,'opencode');assert.equal(a.status,'idle');assert.equal(a.program.name,'OpenCode');
 assert.equal(bareId('vps/t7',12),'t-vps_t7-12'); assert.ok(isSessionId(bareId('vps/t7',12)));assert.ok(isBareId(bareId('vps/my-term',12)));
 assert.equal(live([{...term(),foreground:{argv:['opencode']}}]).length,0);
});
test('Codex moves from bare to a real id even when resuming an existing record',()=>{
 const t=term('t6s','codex',46179);const prev=addressIds(live([t]));t.labels['revive.session']='real';const next=live([t]);
 assert.equal(next[0].bare,false);
 for(const records of [{},{real:{name:'existing'}}])assert.deepEqual(idChanges(prev,next,records),[['t-t6s-46179','real']]);
 const s=relink({records:{'t-t6s-46179':{name:'new',task:'task'},real:{name:'existing'}}},'t-t6s-46179','real');assert.deepEqual(s.records,{real:{name:'existing',task:'task'}});
});
test('two bare agents in a folder each claim their own pending name',()=>{
 const ls=live([term('a'),term('b')]);assert.notEqual(ls[0].id,ls[1].id);
 const {claims}=matchPending([{tab:'b',name:'B'},{tab:'a',name:'A'}],ls,[],0);
 assert.deepEqual(claims.map(c=>[c.entry.name,c.sessionId]),[['B',ls[1].id],['A',ls[0].id]]);
});
function sidebar(){const p=Object.create(Patchbay.prototype);Object.assign(p,{store:{version:1,records:{}},config,knownKeys:new Set(),logs:new Map(),due:new Map(),last:new Map(),dirty:false});p.flush=async()=>{};return p;}
test('bare ids never schedule or look up logs, and dead records are removed after relinking',async()=>{
 const p=sidebar();p.live=live([term()]);const id=p.live[0].id;
 p.request(id);assert.equal(p.due.size,0);await p.refresh({},id);assert.equal(H.execs.length,0);assert.equal(p.logs.size,0);
 p.store.records[id]={name:'saved'};p.dropBare([]);assert.equal(p.store.records[id],undefined);
 const shell={...term(),program:{key:'zsh',shell:true},foreground:{pid:1,argv:['zsh']}};
 assert.equal(live([shell]).length,0);assert.equal(liveShells([shell],[]).length,1);
});
test('reload preserves the bare session record name',()=>{
 const [a]=live([term()]);const store=parseStore(JSON.stringify({version:1,records:{[a.id]:{name:'saved',task:'T',firstSeenAt:123}}}));
 assert.equal(liveSessions([a], {}, store, { config, exists: ()=>true, now: 999 })[0].name,'saved');
});
test('a restarted process gets a new record rather than inheriting the dead process',()=>{
 assert.deepEqual(idChanges(addressIds(live([term()])),live([term('t6m','opencode',20000)]),{}),[]);
});
import {buildStatus} from '../lib/tree.js';
import {wantedView} from '../lib/view.js';
import {sessionRows} from '../lib/jump.js';
import {chatty} from '../../patchbay-pane/lib.js';
test('bare state and age persist across ticks and reload, including a finished one opened: seen, not idle; time passing alone never changes the age',()=>{
 let store={version:1,records:{}};let a=live([term()])[0];
 for(const [word,expected,at] of [['idle','idle',100],['working','working',200],['blocked','waiting',300],['done','done',400]]){
  a={...a,status:word};store=stampBare(store,[a],at);
  const s=liveSessions([a], {}, store, { config, exists: ()=>true, now: at })[0];assert.equal(s.state,expected);assert.equal(s.lastAt,at);assert.equal(s.bare,true);assert.equal(s.program.name,'OpenCode');
  assert.equal(stampBare(store,[a],at+10),store);
 }
 store=parseStore(JSON.stringify(store));assert.equal(store.records[a.id].statusAt,400);store.records[a.id].seenAt=500;
 assert.equal(liveSessions([a], {}, store, { config, exists: ()=>true, now: 600 })[0].state,'seen');
});
test('bare Status second line names the program, never asks permission; identical names omit it',()=>{
 const a={...live([term()])[0],status:'blocked'};const store=stampBare({records:{}},[a],100);store.records[a.id].name='Ревью !1260';
 const rows=()=>buildStatus(liveSessions([a], {}, store, { config, exists: ()=>true, now: 200 }),config).groups.flatMap(g=>g.rows??[]);
 assert.equal(rows()[0].lineKind,'program');assert.equal(rows()[0].line,'OpenCode');store.records[a.id].name='OpenCode';assert.equal(rows()[0].line,null);
});
test('a bare Codex has a chat in the view and the pane (it starts empty); a bare agent the chat does not read has none',()=>{
 const a={...live([term('a','codex')])[0],tab:'tab'};const row=sessionRows(liveSessions([a], {}, {records:{}}, { config, exists: ()=>true, now: 1 }),[a],config)[0];
 assert.equal(row.bare,true);assert.equal(wantedView(row,new Map([[row.id,'chat']]),'chat'),'chat');assert.equal(wantedView(row,new Map(),'chat'),'chat');
 assert.equal(wantedView({...row,agent:'nosuchagent'},new Map([[row.id,'chat']]),'chat'),'terminal');
 assert.equal(wantedView({...row,agent:'pi'},new Map([[row.id,'chat']]),'chat'),'chat');
 const p={terminal:'a',program:{key:'codex'}};assert.equal(chatty(p),true);assert.equal(chatty({terminal:'a',program:{key:'pi'}}),true);assert.equal(chatty({terminal:'a',program:{key:'nosuchagent'}}),false);
 assert.equal(wantedView({...row,bare:false},new Map(),'chat'),'chat');
});
test('sidebar snapshots include legacy OpenCode from knownAgents, retaining the last list on failure',async()=>{
 const p=sidebar();H.programs=[{key:'opencode',run:['opencode']}];H.terminals=[{...term(),program:{key:'opencode',name:'OpenCode',agent:false,shell:false}}];
 await p.loadKnown();assert.equal(p.snapshot()[0].id,'t-t6m-16397');H.programs=null;await p.loadKnown();assert.equal(p.snapshot()[0].agent,'opencode');
});
test('binding a real id retains the bare row age while its log is still loading',()=>{
 const t=term('a','codex');const [a]=live([t]);let store=stampBare({records:{}},[a],1000);store.records[a.id].name='New name';
 const before=liveSessions([a], {}, store, { config, exists: ()=>true, now: 1001 })[0];t.labels['revive.session']='real';const [real]=live([t]);store=relink(store,a.id,real.id);
 const after=liveSessions([real], {}, store, { config, exists: ()=>true, now: 1002 })[0];assert.equal(after.lastAt,before.lastAt);assert.equal(after.name,before.name);
});
test('reload reconciles a persisted temporary record when the same process already has its real id',()=>{
 const p=sidebar(),t=term('a','codex',100),id=bareId('a',100);t.labels['revive.session']='real';p.addressIds=null;
 p.store.records[id]={name:'Saved',task:'T',projectId:'p',statusAt:123};p.store.records.real={name:'Resumed'};
 const ls=live([t]);p.followIds(ls);p.dropBare(ls);
 assert.deepEqual(p.store.records,{real:{name:'Resumed',task:'T',projectId:'p',statusAt:123,formerIds:[id]}});
});
test('losing a real id never moves its persistent record onto an ephemeral bare id',()=>{
 const t=term('a','claude',100);t.labels['revive.session']='real';const prev=addressIds(live([t]));delete t.labels['revive.session'];
 assert.deepEqual(idChanges(prev,live([t]),{real:{name:'Saved'}}),[]);
});
test('cold keys config loading recognizes legacy agents before reading command rows',async()=>{
 const p=sidebar();p.tasksConfigRead=()=>{};p.keysStart=Date.now();H.programs=[{key:'opencode',run:['opencode']}];
 H.terminals=[{...term(),program:{key:'opencode',agent:false,shell:false}}];H.shared={};
 await p.keysConfigRead({});assert.equal(p.keysRows().rows[0]?.agent,'opencode');
});
test('a discovery gap followed by process exit preserves the permanent record end to end',()=>{
 const p=sidebar(), t=term('a','claude',100);t.labels['revive.session']='real';p.store.records.real={name:'Saved',task:'T',projectId:'p'};
 p.followIds(live([t]));delete t.labels['revive.session'];const bare=live([t]);p.followIds(bare);p.dropBare(bare);
 p.dropBare([]);assert.deepEqual(p.store.records,{real:{name:'Saved',task:'T',projectId:'p'}});
});
const PENDING='patchbay.pending';
const behindShell=(pid=100)=>({...term('a','antigravity',pid),foreground:{pid,argv:['/bin/zsh','-lic','"$@"','/bin/zsh','agy'],cwd:'/repo'}});
function started(){
 const p=sidebar();H.shared={[PENDING]:[{at:Date.now(),tab:'a',name:'Child',startedBy:'w',startedFrom:'parent'}]};H.spaces=[{id:'s',tabs:[{id:'a'}]}];
 p.statuses=new Map();p.pids={};p.pidsTried=new Set();p.counts={ticks:0,statusChanges:0};p.loaded=true;p.publish=()=>{};p.request=()=>{};
 return p;
}
const tickWith=(p,t)=>{H.terminals=[t];p.tick();};
test('an agent seen while the launching shell is still in front keeps its name and its parent once its own process is in front',()=>{
 const p=started();tickWith(p,behindShell());assert.equal(p.store.records[bareId('a',100)].startedFrom,'parent');
 tickWith(p,term('a','antigravity',200));
 assert.deepEqual(Object.keys(p.store.records),[bareId('a',200)]);
 const {name,startedBy,startedFrom}=p.store.records[bareId('a',200)];assert.deepEqual({name,startedBy,startedFrom},{name:'Child',startedBy:'w',startedFrom:'parent'});
 tickWith(p,term('a','antigravity',300));
 assert.equal(p.store.records[bareId('a',300)].startedFrom,undefined,'a restarted agent is a new session');
});
