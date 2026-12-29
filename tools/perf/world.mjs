import { readFileSync } from 'node:fs';
import { world } from './host.mjs';

export const NOW = Date.UTC(2026, 11, 18, 6, 0);
const HOUR = 3600 * 1000;
const FIRST_PID = 1000;
const CLAUDE = { key: 'claude', name: 'claude' };
const REPORTED_APP = 'claude-code';
const HOME = '/home/owner';
const APP_HOME = '/home/owner/.config/herdr-app';
const WORLDS = [
  { id: 'north', name: 'North', hue: 305, projects: ['ledger', 'patrons'] },
  { id: 'atlas', name: 'Atlas', hue: 250, projects: ['maps', 'routes'] },
  { id: 'meadow', name: 'Meadow', hue: 140, projects: ['herbs', 'orchid'] },
];
const PROJECTS = WORLDS.flatMap((w) => w.projects);
const LAST_ANSWER_LETTERS = 900;
const CYRILLIC_A = 0x430, CYRILLIC_LETTERS = 32, WORD = 7;
const ISSUER = `${APP_HOME}/data/patchbay/secrets/bin/Patchbay.app/Contents/MacOS/patchbay-secret`;
const NO_ASKS = JSON.stringify({ ok: true, asks: [] });
const CHAT_LOOKS_FOR_A_LOG = 'chat';
const CHAT_READS_A_LOG = 'log';
const LAYOUT = new URL('../../layouts/patchbay.json', import.meta.url);

const folderOf = (project) => `${HOME}/work/${project}`;
const projectOf = (n) => PROJECTS[n % PROJECTS.length];
const idOf = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const logOf = (n) => `${HOME}/.claude/projects/${folderOf(projectOf(n)).replaceAll('/', '-')}/${idOf(n)}.jsonl`;

const logOfPid = (pid) => (world.terminals.some((t) => t.foreground.pid === pid) ? logOf(pid - FIRST_PID) : null);

function russianLikeAnswer(letters) {
  let text = '';
  for (let i = 0; i < letters; i++) text += i % WORD === WORD - 1 ? ' ' : String.fromCharCode(CYRILLIC_A + (i * WORD) % CYRILLIC_LETTERS);
  return text;
}

function finishedTurn(n) {
  const base = { timestamp: new Date(NOW - HOUR).toISOString(), cwd: folderOf(projectOf(n)), sessionId: idOf(n) };
  const asked = { ...base, type: 'user', message: { role: 'user', content: 'Check the build' } };
  const answered = { ...base, type: 'assistant', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: russianLikeAnswer(LAST_ANSWER_LETTERS) }] } };
  return `${JSON.stringify(asked)}\n${JSON.stringify(answered)}\n`;
}

function terminal(n) {
  const cwd = folderOf(projectOf(n));
  return { address: `t${n}`, state: 'live', parent: null, title: `session ${n}`, program: { ...CLAUDE, agent: true },
    foreground: { argv: [CLAUDE.key], pid: FIRST_PID + n, cwd }, cwd, reported: true, status: 'idle', status_ms: NOW - HOUR,
    labels: { 'herdr.space': `space-${projectOf(n)}`, 'herdr.tab': `tab-${n}`, 'revive.session': idOf(n) } };
}

function tab(n, index) {
  return { id: `tab-${n}`, index, name: `session ${n}`, named: true, active: index === 1, status: 'idle', panes: 1, zoomed: false,
    settled: false, settled_at: null, changed_at: null, working_since: null };
}

function space(project, index, sessions) {
  const mine = sessions.filter((n) => projectOf(n) === project);
  return { id: `space-${project}`, index, name: project, named: true, folder: folderOf(project), machine: null, branch: 'main',
    active: index === 1, status: 'idle', tabs: mine.map((n, at) => tab(n, at + 1)) };
}

function agent(n) {
  return { address: `t${n}`, pane: `pane-${n}`, space: `space-${projectOf(n)}`, space_name: projectOf(n), tab: `tab-${n}`, tab_index: 1,
    tab_name: `session ${n}`, status: 'idle', since: NOW - HOUR, app: REPORTED_APP, program: CLAUDE,
    title: `session ${n}`, pane_name: null, seq: n, pinned: false, focused: n === 0 };
}

function pane(n) {
  return { pane: `pane-${n}`, terminal: `t${n}`, tab: `tab-${n}`, title: `session ${n}`, name: null, cwd: folderOf(projectOf(n)), branch: 'main',
    status: 'idle', app: REPORTED_APP, program: CLAUDE, focused: n === 0, zoomed: false, movable: false,
    scroll: null, program_background: null };
}

const config = () => JSON.stringify({ version: 1, language: 'en', theme: 'dark', defaultAgent: 'claude',
  worlds: WORLDS.map((w) => ({ id: w.id, name: w.name, hue: w.hue, projects: w.projects.map((p) => ({ id: p, name: p, folder: folderOf(p) })) })) });

const ok = (stdout) => ({ code: 0, stdout, stderr: '' });
const bytesOf = (path) => Buffer.from(world.files.get(path) ?? '', 'utf8');

function chatReadOfAQuietLog([ask, path, from]) {
  if (!world.files.has(path)) return ok('gone\n');
  const size = bytesOf(path).length;
  if (ask === 'newest') return ok(`log ${size}\n@0 ${size}\n`);
  return ask === 'since' ? ok(`log ${size}\n@${from} ${size}\n`) : null;
}

function sidebarReadOfALog(command, args) {
  const path = args.at(-1);
  if (!world.files.has(path)) return null;
  if (command === 'stat') return ok(`${bytesOf(path).length}\n`);
  if (command === 'tail') return ok(bytesOf(path).subarray(Number(args[1]) - 1).toString('utf8'));
  if (command === 'sh' && String(args[1]).startsWith('tail')) {
    const from = Number(args[3]) - 1;
    return ok(bytesOf(path).subarray(from, from + Number(args[4])).toString('utf8'));
  }
  return null;
}

const DISK_WITH_ROOM = 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk1 482797652 340400668 109402668 76% /\n';

function answerOfTheMachine(command, args) {
  const path = args.at(-1);
  if (command === 'sh' && args[2] === CHAT_READS_A_LOG) return chatReadOfAQuietLog(args.slice(3));
  if (command === ISSUER && args[0] === 'asks') return ok(NO_ASKS);
  if (command === 'sh' && args[2] === CHAT_LOOKS_FOR_A_LOG) return ok(`${logOfPid(Number(args[3])) ?? ''}\n`);
  if (command === 'df') return ok(DISK_WITH_ROOM);
  if (command === 'find') return ok([...world.files.keys()].filter((file) => file.startsWith(args[0]) && file.endsWith(String(path).replace('*', ''))).join('\n'));
  return sidebarReadOfALog(command, args);
}

function answerOfHerdr(args) {
  const found = args[0] === 'get' ? world.terminals.find((t) => t.address === args[1]) : null;
  return found ? ok(JSON.stringify({ ...found, status: { app: REPORTED_APP, state: 'idle' } })) : null;
}

export function quietSessions(howMany) {
  const sessions = Array.from({ length: howMany }, (_, n) => n);
  const files = new Map([[`${APP_HOME}/data/patchbay/config.json`, config()], [ISSUER, '']]);
  for (const n of sessions) files.set(logOf(n), finishedTurn(n));
  return {
    home: HOME, appHome: APP_HOME, files,
    tree: JSON.parse(readFileSync(LAYOUT, 'utf8')),
    terminals: sessions.map(terminal), agents: sessions.map(agent), panes: sessions.map(pane),
    spaces: PROJECTS.map((project, at) => space(project, at + 1, sessions)),
    focused: { space: `space-${projectOf(0)}`, tab: 'tab-0', pane: 'pane-0', terminal: 't0', shown: 't0', agent: 't0', cwd: folderOf(projectOf(0)) },
    window: { platform: 'macos', titlebar: 'none', buttons: false, maximized: false, fullscreen: false, active: false, visible: true },
    programs: [{ ...CLAUDE, run: [CLAUDE.key], installed: true }],
    machines: [{ name: null, layout: 'ready' }],
    exec: async (command, args) => answerOfTheMachine(command, args),
    hc: async (args) => answerOfHerdr(args),
  };
}

const AT_WORK_SESSIONS = 4;
const WORKING = 0, WAITING = 1;
const TURN_AFTER_MS = 60 * 1000;

function setStatus(n, status) {
  world.agents[n].status = status;
  world.terminals[n].status = status;
  world.panes[n].status = status;
}

export const sessionsAtWork = {
  count: AT_WORK_SESSIONS,
  turnAfter: TURN_AFTER_MS,
  world() {
    const machine = quietSessions(AT_WORK_SESSIONS);
    machine.agents[WORKING].status = 'working';
    machine.agents[WAITING].status = 'blocked';
    return machine;
  },
  turn() { setStatus(WORKING, 'blocked'); },
};
