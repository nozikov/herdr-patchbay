import './stubs/hooks.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { pidSessions } = await import('../io.js');
import { liveAgents, liveSessions } from '../lib/live.js';
import { parseCodexLog } from '../lib/codex-log.js';
import { parseConfig } from '../lib/config.js';
import { tabsShare } from '../lib/tabs.js';
import { stateOfTab } from '../../patchbay-tabs/lib.js';

test('after a reinstall, a Codex\'s old shared binding holds while ps shows the process started no later than the binding, so it stays in its project and completed turns settle a stale tab spinner; a reused pid loses it', async () => {
  const term = { address: 't63', state: 'live', program: {key:'codex',agent:true}, foreground: { pid: 58875, argv: ['codex'], cwd: '/repo' },
    labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tb1' } };
  const oldBoot = Date.UTC(2026, 10, 12, 16, 20);
  const binding = { pid: 58875, boot: oldBoot, id: 's1', path: '/rollout-s1.jsonl', manual: true };
  const bindings = { t63: binding };
  const run = async (cmd, args) => {
    assert.equal(cmd, 'env'); assert.ok(args.includes('TZ=UTC'));
    return { code: 0, stdout: 'Thu Nov 12 16:12:19 2026\n' };
  };
  const pids = await pidSessions({ terms: [term], bindings, run });
  assert.deepEqual(pids, { 58875: 's1' });
  const agents = [{ address: 't63', status: 'working', tab: 'tb1' }];
  const spaces = [{ id: 'sp1', name: 'project', active: true, tabs: [{ id: 'tb1', name: 'Codex', active: true }] }];
  const config = parseConfig(JSON.stringify({ worlds: [{ id: 'w', name: 'Herdr', hue: 210, projects: [{ id: 'p', name: 'project', folder: '/repo', repos: [] }] }], sidebar: {} }), '/home');
  const p = parseCodexLog([
    { type: 'session_meta', payload: { id: 's1', cwd: '/repo' } },
    { type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn1' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } },
    { type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn1' } },
  ].map((r, i) => JSON.stringify({ timestamp: `2026-11-12T16:20:0${i}Z`, ...r })).join('\n'));
  for (const boot of [oldBoot + 1000, oldBoot + 60000]) {
    const live = liveAgents([term], { agents, spaces, pids, bindings, boot });
    const rows = liveSessions(live, { s1: p }, { records: { s1: { seenAt: oldBoot + 10000 } } }, { config, exists: () => true, now: oldBoot + 60000 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].projectId, 'p');
    assert.equal(rows[0].state, 'idle');
    const tabs = tabsShare(rows, config, () => '#000');
    assert.equal(stateOfTab({ status: 'working' }, tabs.tb1), 'idle');
  }
  const reused = await pidSessions({ terms: [term], bindings,
    run: async () => ({ stdout: 'Fri Nov 13 16:12:19 2026' }) });
  assert.deepEqual(reused, {});
});
