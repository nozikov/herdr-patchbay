import { AsyncLocalStorage } from 'node:async_hooks';
import { basename } from 'node:path';

export const SEP = ' / ';
export const scope = new AsyncLocalStorage();
export const world = {};
export const counts = new Map();
export const sharedKeys = { read: new Set(), written: new Set(), bytes: new Map() };

const NOBODY = 'nobody';
const SHELLS = new Set(['sh', 'bash', 'zsh']);
const SCRIPT_FLAG = /^-\w*c$/;
const FIRST_WORD = /[A-Za-z_][\w.-]*/;
const PROGRAM_IN_A_SCRIPT = /\b(pgrep|lsof|jq|find|ps|tail|head|wc|awk|git|stat|python3|osascript|brew)\b/;
const NEVER = new Promise(() => {});

export const ownerNow = () => scope.getStore()?.owner ?? NOBODY;

export function count(kind, name, by = 1) {
  if (!world.counting) return;
  const key = [kind, ownerNow(), name].join(SEP);
  counts.set(key, (counts.get(key) ?? 0) + by);
}

export function resetWorld(over = {}) {
  for (const key of Object.keys(world)) delete world[key];
  Object.assign(world, {
    counting: false, redraw: false, shared: {}, files: new Map(), tree: null, terminals: [], agents: [], spaces: [], panes: [],
    focused: null, settings: { dark: true, zoom: 1 }, window: null, home: '/home', appHome: '/app', programs: [], machines: [],
    runs: [], toasts: [], failures: [], exec: null, hc: null, open: null, close: null,
  }, over);
  counts.clear();
  sharedKeys.read.clear();
  sharedKeys.written.clear();
  sharedKeys.bytes.clear();
}
resetWorld();

const reading = (name, value) => () => { count('host', name); return value(); };

export const layout = reading('layout', () => world.tree);
export const terminals = reading('terminals', () => world.terminals);
export const agents = reading('agents', () => world.agents);
export const spaces = reading('spaces', () => world.spaces);
export const panes = reading('panes', () => world.panes);
export const focused = reading('focused', () => world.focused);
export const settings = reading('settings', () => world.settings);
export const window = reading('window', () => world.window);
export const machines = reading('machines', () => world.machines);
export const theme = reading('theme', () => world.theme ?? null);
export const keys = reading('keys', () => []);

export const checking = () => false;
export const props = () => scope.getStore()?.props ?? {};
export const home = () => world.home;
export const appHome = () => world.appHome;

export function shared(key) {
  count('host', 'shared');
  sharedKeys.read.add(key);
  return world.shared[key] ?? null;
}

export const utf8Bytes = (value) => Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');

export function setShared(key, value) {
  const bytes = utf8Bytes(value);
  count('setShared', key);
  count('setSharedBytes', key, bytes);
  sharedKeys.written.add(key);
  sharedKeys.bytes.set(key, Math.max(sharedKeys.bytes.get(key) ?? 0, bytes));
  if (value == null) delete world.shared[key];
  else world.shared[key] = value;
  world.redraw = true;
}

function scriptWord(args) {
  const at = (args ?? []).findIndex((arg) => SCRIPT_FLAG.test(arg));
  if (at === -1) return null;
  const script = String(args[at + 1] ?? '');
  return PROGRAM_IN_A_SCRIPT.exec(script)?.[0] ?? FIRST_WORD.exec(script)?.[0] ?? null;
}

export function processName(command, args) {
  const name = basename(String(command));
  const word = SHELLS.has(name) ? scriptWord(args) : null;
  return word ? `${name} ${word}` : name;
}

const FAILED = { code: 1, stdout: '', stderr: '' };

export async function exec(command, args, options) {
  count('process', processName(command, args));
  return (await world.exec?.(command, args ?? [], options)) ?? FAILED;
}

export async function hc(args) {
  count('process', `hc ${(args ?? []).slice(0, 1).join(' ')}`);
  return (await world.hc?.(args ?? [])) ?? { code: 0, stdout: '', stderr: '' };
}

export async function knownAgents() {
  count('process', 'knownAgents');
  return world.programs;
}

export function run(name, args) {
  count('host', 'run');
  world.runs.push([name, args]);
  return null;
}

export function notify(toast) {
  count('host', 'notify');
  world.toasts.push(toast);
  return null;
}

export const openOverlay = (spec) => world.open?.(spec) ?? null;
export const closeOverlay = (id) => world.close?.(id) ?? null;

export function watchFolder() {
  count('host', 'watchFolder');
  return NEVER;
}

export function nextCommand() {
  count('host', 'nextCommand');
  return NEVER;
}

export async function readTextFile(path) {
  count('file', 'read');
  return world.files.get(path) ?? null;
}

export async function writeTextFile(path, text, expected) {
  count('file', 'write');
  if (expected !== undefined && (world.files.get(path) ?? null) !== expected) throw new Error('changed');
  world.files.set(path, text);
  return null;
}

export const pickFolder = async () => null;
export const pickFiles = async () => null;
export const playSound = () => null;

function memoryStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem(key, text) { items.set(key, String(text)); }, removeItem(key) { items.delete(key); } };
}

export function installLocalStorage() {
  Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true, writable: true });
}
