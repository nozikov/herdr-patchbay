import './stubs/hooks.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import {state,reset,InputState} from './stubs/ui.mjs';import {tokens} from '../lib/tokens.js';
import {tabsShare} from '../lib/tabs.js';import {jumpRows,sessionRows} from '../lib/jump.js';import {groupRows} from '../lib/worktrees.js';
const {findView}=await import('../ui/find.js');const {sessionRow}=await import('../roles/find.js');const {taskCard}=await import('../ui/tasks.js');const {worktreesView}=await import('../ui/worktrees.js');
const tk=tokens(true), program={key:'pi',name:'Pi',icon:'icons/pi.svg'}, config={worlds:[]};
const s={id:'s',tab:'tab',state:'working',name:'Review',program,bare:true};const h=new Proxy({},{get:()=>()=>{}});
test('published tab and command rows carry the session glyph',()=>{
 assert.equal(tabsShare([s],config,()=>null).tab.glyph,program.icon);
 assert.equal(jumpRows([s],config)[0].glyph,program.icon);assert.equal(sessionRows([s],[],config)[0].glyph,program.icon);
});
test('Search everywhere, board card and busy worktree use session glyphs',()=>{
 reset();const found=jumpRows([s],config).map((r)=>sessionRow(r));findView(found,{tab:'sessions',wide:false,input:InputState.new(),scroll:null,current:s.id,selected:found[0],empty:''},tk,'en',h);assert.ok(state.svgs.includes(program.icon));
 reset();taskCard({id:'c',key:'T-1',title:'Review',state:'working',program,meta:null,note:null},tk,k=>k,h);assert.ok(state.svgs.includes(program.icon));
 reset();taskCard({id:'idle',key:'T-2',title:'Idle',state:null,program,meta:null,note:null},tk,k=>k,h);assert.ok(state.svgs.includes(program.icon));
 reset();const groups=groupRows([{id:'wt',name:'wt',busy:s}]);worktreesView({project:'p',groups,loading:false},tk,'en',h);assert.ok(state.svgs.includes(program.icon));
});
test('the board receives the program through the published row and tasks window', async()=>{
 const {default:Patchbay}=await import('../main.js');const {H}=await import('./stubs/ui.mjs');
 const rows=sessionRows([s],[{id:s.id,address:'a'}],config);H.shared['patchbay.sessions']={boot:Date.now(),rows};
 const window=Object.create(Patchbay.prototype);window.tw={start:0};assert.deepEqual(window.tasksSessions()[0].program,program);
});
test('pane header uses a bare known agent glyph and keeps the chat switch for a bare Codex',async()=>{
 const {default:Pane}=await import('../../patchbay-pane/main.js');const {H}=await import('./stubs/ui.mjs');
 H.props={pane:'p'};H.panes=[{pane:'p',terminal:'a',program:{key:'codex',name:'Codex',icon:'icons/codex.svg',agent:false},status:'idle'}];
 const pane=new Pane();pane.init();
 H.shared['patchbay.sessions']={rows:[{id:'t-a-1',address:'a',bare:true,agent:'codex',state:'idle'}]};
 reset();pane.render({});assert.ok(state.svgs.includes('mods/patchbay/icons/agent-codex.svg'));assert.ok(state.ids.includes('pph-view-p'));
});

test('pane header draws the coordinator glyph from the sidebar row: Herdr\'s own program knows nothing about coordinators', async () => {
  const {default:Pane}=await import('../../patchbay-pane/main.js');const {H}=await import('./stubs/ui.mjs');
  H.props={pane:'p'};H.panes=[{pane:'p',terminal:'a',program:{key:'claude',name:'Claude',icon:'icons/claude.svg',agent:true},status:'idle'}];
  const pane=new Pane();pane.init();
  H.shared['patchbay.sessions']={rows:[{id:'c',address:'a',agent:'claude',state:'idle',program:{key:'claude',name:'Claude',icon:'icons/claude.svg',coordinator:true}}]};
  reset();pane.render({});assert.ok(state.svgs.includes('mods/patchbay/icons/coordinator.svg'));
});

test('pane header: the Terminal | Chat tabs are viewTabs tabs, no hover; only the inactive one takes a click', async () => {
  const {default:Pane}=await import('../../patchbay-pane/main.js');const {H}=await import('./stubs/ui.mjs');
  H.props={pane:'p'};H.panes=[{pane:'p',terminal:'a',program:{key:'codex',name:'Codex',icon:'icons/codex.svg',agent:true},status:'idle'}];
  H.shared['patchbay.sessions']={rows:[{id:'t-a-1',address:'a',bare:false,agent:'codex',state:'idle'}]};
  const pane=new Pane();pane.init();reset();pane.render({});
  const own=(id)=>{const from=state.calls.findIndex((x)=>x[0]==='id'&&x[1]===id);const next=state.calls.findIndex((x,i)=>i>from&&x[0]==='id');
    assert.ok(from>=0,id);return state.calls.slice(from,next===-1?undefined:next).map((x)=>x[0]);};
  for (const id of ['pph-view-terminal-p','pph-view-chat-p']) assert.ok(!own(id).includes('hover'),`${id}: no hover`);
  assert.ok(own('pph-view-chat-p').includes('cursor_pointer')&&state.clicks['pph-view-chat-p'],'Chat takes the click');
  assert.ok(!state.clicks['pph-view-terminal-p'],'the open Terminal does not');
});
