import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SEP } from './host.mjs';

export const BUDGET = 'quality/load-budget.json';
export const MANY_SESSIONS = 30;
export const FEW_SESSIONS = 10;
export const AT_WORK = 'at-work';
const MEASURE = 'tools/perf/measure.mjs';
const KILOBYTE = 1024;
const HUNDREDTHS = 100;
const PER_SECOND = 'second', PER_MINUTE = 'minute';

const rounded = (value) => Math.round(value * HUNDREDTHS) / HUNDREDTHS;
const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
const kilobytes = (bytes) => Math.ceil(bytes / KILOBYTE);

export function measureRun(root, sessions) {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const out = execFileSync(process.execPath, [join(root, MEASURE), String(sessions)], { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * KILOBYTE * KILOBYTE });
  return JSON.parse(out);
}

export const measure = (root) => ({ many: measureRun(root, MANY_SESSIONS), few: measureRun(root, FEW_SESSIONS), atWork: measureRun(root, AT_WORK) });
export const failuresOf = (runs) => Object.values(runs).flatMap((run) => run.failures);

export function breakdown(run) {
  const kinds = {};
  for (const [key, n] of Object.entries(run.counts)) {
    const [kind, owner, name] = key.split(SEP);
    kinds[kind] ??= {};
    kinds[kind][owner] ??= {};
    kinds[kind][owner][name] = n;
  }
  return kinds;
}

function rate(run, kind, per) {
  const total = sum(Object.entries(run.counts).filter(([key]) => key.startsWith(`${kind}${SEP}`)).map(([, n]) => n));
  return rounded(total / (per === PER_SECOND ? run.seconds : run.seconds / 60));
}

function timersOfEachView(run) {
  const owners = Object.entries(breakdown(run).timer ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(owners.map(([owner, names]) => [owner, rounded(sum(Object.values(names)) / run.seconds)]));
}

function hostCalls(run) {
  const byName = {};
  for (const owners of Object.values(breakdown(run).host ?? {})) {
    for (const [name, n] of Object.entries(owners)) byName[name] = (byName[name] ?? 0) + n;
  }
  return Object.fromEntries(Object.entries(byName).sort(([a], [b]) => a.localeCompare(b)).map(([name, n]) => [name, rounded(n / run.seconds)]));
}

export function facts({ many, few, atWork }) {
  const sizes = Object.values(many.sharedBytes);
  const processes = rate(many, 'process', PER_MINUTE);
  return {
    'timers per second': { 'all views': rate(many, 'timer', PER_SECOND), ...timersOfEachView(many) },
    'sleep wakes per second': rate(many, 'wake', PER_SECOND),
    'redraws per second': rate(many, 'render', PER_SECOND),
    'animation frames per second': { 'quiet sessions': rate(many, 'frame', PER_SECOND), 'sessions at work': atWork ? rate(atWork, 'frame', PER_SECOND) : 0 },
    'host calls per second': hostCalls(many),
    'processes per minute': processes,
    'processes per minute for each session more': rounded((processes - rate(few, 'process', PER_MINUTE)) / (many.sessions - few.sessions)),
    'file operations per minute': rate(many, 'file', PER_MINUTE),
    'setShared per minute': rate(many, 'setShared', PER_MINUTE),
    'shared kilobytes published per minute': { 'sessions at work': atWork ? rounded(rate(atWork, 'setSharedBytes', PER_MINUTE) / KILOBYTE) : 0 },
    'shared keys written': sizes.length,
    'shared kilobytes': { 'all keys': kilobytes(sum(sizes)), 'largest key': kilobytes(Math.max(0, ...sizes)) },
  };
}

export function flat(node, path = []) {
  if (typeof node === 'number') return { [path.join(SEP)]: node };
  return Object.assign({}, ...Object.entries(node ?? {}).map(([key, child]) => flat(child, [...path, key])));
}

function nested(flatMap) {
  const out = {};
  for (const [name, value] of Object.entries(flatMap)) {
    const path = name.split(SEP);
    let at = out;
    for (const key of path.slice(0, -1)) at = at[key] ??= {};
    at[path.at(-1)] = value;
  }
  return out;
}

export function ceilingIssues(ceilings, actual) {
  const limits = flat(ceilings), now = flat(actual);
  const issues = [];
  for (const [name, value] of Object.entries(now)) {
    const ceiling = limits[name];
    if (ceiling === undefined) { if (value > 0) issues.push(`load: ${name} is ${value} and has no ceiling; new load is not added, make the code quieter`); }
    else if (value > ceiling) issues.push(`load: ${name} grew: ${value} > ceiling ${ceiling}; make the code quieter instead of raising the budget`);
    else if (value < ceiling) issues.push(`load: ${name} is down to ${value}, lower the ceiling to ${value} (npm run debt:shrink)`);
  }
  for (const name of Object.keys(limits)) if (!(name in now)) issues.push(`load: ${name} is gone, remove the entry (npm run debt:shrink)`);
  return issues;
}

const allowList = () => (process.env.QUALITY_ALLOW ?? '').split(',').map((id) => id.trim()).filter(Boolean);

export function growthIssues(base, ceilings) {
  if (base === null) return [];
  const before = flat(base), allow = allowList();
  const issues = [];
  for (const [name, value] of Object.entries(flat(ceilings))) {
    if (before[name] !== undefined && value <= before[name]) continue;
    const id = `load:${name}`;
    const what = `load: the ceiling of ${name} is ${value} (${before[name] === undefined ? 'new entry' : `was ${before[name]}`})`;
    if (allow.includes(id)) process.stderr.write(`quality: WARNING ${what}: raise let through by QUALITY_ALLOW=${id}\n`);
    else issues.push(`${what}, the load budget only shrinks; make the code quieter, or QUALITY_ALLOW=${id} if the raise is meant`);
  }
  return issues;
}

export function shrunk(ceilings, actual, { init = false, raise = [] } = {}) {
  const limits = flat(ceilings), excess = [], next = {};
  for (const [name, value] of Object.entries(flat(actual))) {
    const ceiling = limits[name];
    const free = raise.includes(`load:${name}`) || (ceiling === undefined && init);
    if (free) next[name] = value;
    else if (ceiling === undefined) { if (value > 0) excess.push(`load: ${name} is ${value}, no ceiling; make the code quieter (the budget is not raised)`); }
    else {
      if (value > ceiling) excess.push(`load: ${name} is ${value} > ceiling ${ceiling}; make the code quieter (the budget is not raised)`);
      next[name] = Math.min(ceiling, value);
    }
  }
  return { next: nested(next), excess };
}

export function shrinkBudget(root, init) {
  const path = join(root, BUDGET);
  if (!existsSync(path)) return [];
  const before = readFileSync(path, 'utf8');
  const runs = measure(root);
  const broken = failuresOf(runs).map((failure) => `load: the measuring stand broke: ${failure.split('\n')[0]}`);
  if (broken.length > 0) return broken;
  const { next, excess } = shrunk(JSON.parse(before), facts(runs), { init, raise: allowList() });
  const after = `${JSON.stringify(next, null, 2)}\n`;
  if (after !== before) writeFileSync(path, after);
  return excess;
}
