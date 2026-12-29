import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindingFor, BINDINGS, restoreBinding, processStartMs } from '../binding.js';
import { liveAgents } from '../../patchbay/lib/live.js';
import { hasChatAgent } from '../../patchbay/lib/view.js';
const term = { address: 't1', state: 'live', program: {key:'codex',agent:true}, foreground: { pid: 42, argv: ['codex'] } };
const binding = { pid: 42, boot: 10, id: 'session1', path: '/logs/session1.jsonl' };
test('a manually bound daemon session is live, scoped to address, process and app run', () => {
  const bindings = { t1: binding };
  assert.equal(BINDINGS, 'patchbay.chat.bindings');
  assert.equal(bindingFor(bindings, term, 10), binding);
  assert.equal(bindingFor(bindings, term, 11), null);
  assert.equal(bindingFor(bindings, { ...term, foreground: { pid: 43 } }, 10), null);
  assert.equal(bindingFor(bindings, { ...term, address: 't2' }, 10), null);
  assert.equal(liveAgents([term], { agents: [], spaces: [], pids: {}, bindings, boot: 10 })[0]?.id, 'session1');
});
test('a recognized Codex, Pi, OpenCode or Antigravity can open chat before its session ID has been discovered', () => {
  const agents = [{ address: 't1', tab: 'tab1', app: 'codex' }];
  assert.equal(hasChatAgent('tab1', agents), true);
  assert.equal(hasChatAgent('tab2', agents), false);
  assert.equal(hasChatAgent('tab1', [{ ...agents[0], app: 'pi' }]), true);
  assert.equal(hasChatAgent('tab1', [{ ...agents[0], app: 'opencode' }]), true);
  assert.equal(hasChatAgent('tab1', [{ ...agents[0], app: 'antigravity' }]), true);
  assert.equal(hasChatAgent('tab1', [{ ...agents[0], app: 'nosuchagent' }]), false);
});

import { sessionChoices, LIST_CODEX, LOOKUP_CODEX } from '../agents/codex/sessions.js';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
test('session choices reject malformed data and only retain identifiable rollout paths', () => {
  const row = { id: 'abc-123', path: '/sessions/rollout-abc-123.jsonl', title: 'Fix chat' };
  assert.deepEqual(sessionChoices(JSON.stringify([row, { ...row, path: '/wrong.jsonl' }, { ...row, id: '../bad' } ])), [row]);
  assert.deepEqual(sessionChoices('offline'), []);
});
test('the two isolated mods share the same binding contract', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.equal(read('../binding.js'), read('../../patchbay/lib/binding.js'));
});

import './stubs/hooks.mjs';
import { state } from './stubs/ui.mjs';
const { default: Chat } = await import('../main.js');
test('choosing a daemon conversation publishes a process-scoped binding and wakes discovery', () => {
  state.shared = { 'patchbay.sessions': { boot: 10 } }; state.sets = [];
  const row = { id: 's1', path: '/s1.jsonl', title: 'Chat' };
  const c = Object.create(Chat.prototype);
  let woke = false;
  Object.assign(c, { addr: 't1', t: term, choices: [row], wakeUp: () => { woke = true; }, set: (p) => { c.phase = p; } });
  c.chooseConversation(row, { notify() {} });
  assert.equal(state.shared[BINDINGS].t1.id, 's1');
  assert.equal(state.shared[BINDINGS].t1.pid, 42);
  assert.equal(c.phase, 'finding');
  assert.equal(woke, true);
  c.tail = { open: (path) => { assert.equal(path, null); } };
  c.changeConversation({ notify() {} });
  assert.equal(state.shared[BINDINGS].t1, undefined);
  assert.equal(c.conv, null);
  assert.equal(c.phase, 'none');
});

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { adapterFor } from '../agents/index.js';
test('Codex index: exact parameterized lookup, project-scoped choices, read-only database; FIND asks the process, then, when it holds nothing, all its descendants (ps names them) in one lsof (an lsof each took half a minute), a rollout before a writer lock', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-codex-'));
  try {
    const path = join(dir, 'rollout-session1.jsonl'); writeFileSync(path, '');
    const db = join(dir, 'state_5.sqlite');
    const run = (script, args = []) => {
      const r = spawnSync('python3', ['-I', '-c', script, ...args], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: dir } });
      assert.equal(r.status, 0, r.stderr); return r.stdout.trim();
    };
    run('import sqlite3,sys; d=sqlite3.connect(sys.argv[1]); d.execute("CREATE TABLE threads (id, rollout_path, title, cwd, archived, updated_at)"); d.execute("INSERT INTO threads VALUES (?, ?, ?, ?, 0, 1)", ("session1",sys.argv[2],"Fix chat","/repo")); d.commit()', [db, path]);
    assert.equal(run(LOOKUP_CODEX, ['session1']), path);
    assert.equal(run(LOOKUP_CODEX, ["' OR 1=1 --"]), '');
    assert.equal(sessionChoices(run(LIST_CODEX, ['/repo']))[0].id, 'session1');
    assert.deepEqual(sessionChoices(run(LIST_CODEX, ['/other'])), []);
    const forked = join(dir, 'rollout-session2.jsonl');
    writeFileSync(forked, '{"type":"session_meta","payload":{"id":"session2","forked_from_id":"session1"}}\n{"type":"x"}\n');
    const plain = join(dir, 'rollout-session3.jsonl');
    writeFileSync(plain, '{"type":"session_meta","payload":{"id":"session3"}}\n');
    run('import sqlite3,sys; d=sqlite3.connect(sys.argv[1]); d.execute("INSERT INTO threads VALUES (?, ?, ?, ?, 0, 3)", ("session2",sys.argv[2],"A branch","/repo")); d.execute("INSERT INTO threads VALUES (?, ?, ?, ?, 0, 2)", ("session3",sys.argv[3],"Plain","/repo")); d.commit()', [db, forked, plain]);
    assert.deepEqual(sessionChoices(run(LIST_CODEX, ['/repo'])).map((r) => r.id), ['session3', 'session1'], 'a fork (a side branch) is not offered');
    const bin = join(dir, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'pgrep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(bin, 'lsof'), '#!/bin/sh\necho n/codex/thread-writer-locks/session1.lock\n', { mode: 0o755 });
    const found = spawnSync('sh', ['-c', adapterFor('codex').find, 'chat', '99999999'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(found.stdout.trim(), 'id:session1');
    writeFileSync(join(bin, 'ps'), '#!/bin/sh\necho "101 99999999"; echo "102 101"; echo "7 1"\n', { mode: 0o755 });
    writeFileSync(join(bin, 'lsof'), `#!/bin/sh\necho "$3" >> ${join(dir, 'asked')}\n[ "$3" = "101,102" ] && { echo n/codex/thread-writer-locks/kid.lock; echo n/codex/sessions/rollout-kid.jsonl; }\ntrue\n`, { mode: 0o755 });
    const deep = spawnSync('sh', ['-c', adapterFor('codex').find, 'chat', '99999999'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(deep.stdout.trim(), '/codex/sessions/rollout-kid.jsonl');
    assert.equal(readFileSync(join(dir, 'asked'), 'utf8'), '99999999\n101,102\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a mod reload restores the same live process, but never a reused PID', () => {
  const started = Date.UTC(2026, 10, 12, 16, 12, 19);
  const old = { ...binding, boot: started + 60000 };
  assert.equal(processStartMs('Thu Nov 12 16:12:19 2026\n'), started);
  assert.equal(restoreBinding({ t1: old }, term, started), old);
  assert.equal(restoreBinding({ t1: old }, term, started + 120000), null);
  assert.equal(restoreBinding({ t1: old }, term, NaN), null);
  assert.equal(restoreBinding({ t1: old }, { ...term, foreground: { pid: 43 } }, started), null);
  assert.equal(restoreBinding({ t1: { ...old, startedAt: started } }, term, started - 1000), null);
});
