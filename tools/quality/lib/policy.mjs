import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ESLint } from './ast.mjs';
import { scriptFiles, sourceFiles } from './files.mjs';
import { atBase, baseRef } from './git.mjs';

const CONFIG = 'eslint.config.js';
const JSCPD = '.jscpd.json';
const TEXT_DATA = 'quality/text-data.json';
const COPIES = 'quality/copies.json';
const THRESHOLDS = new Set([
  'max-lines', 'max-lines-per-function', 'complexity', 'max-depth', 'max-params', 'max-statements',
  'max-nested-callbacks', 'sonarjs/cognitive-complexity', 'sonarjs/no-duplicate-string',
]);
const SAMPLES = 3;

const allowList = () => (process.env.QUALITY_ALLOW ?? '').split(',').map((id) => id.trim()).filter(Boolean);

function unallowedLoosenings(found) {
  const allow = allowList();
  return found.filter(({ id, message }) => {
    if (!allow.includes(id)) return true;
    process.stderr.write(`quality: WARNING ${message}: loosening let through by QUALITY_ALLOW=${id}\n`);
    return false;
  }).map(({ id, message }) => `${message}; tighten it back (the gate's policy only tightens), or QUALITY_ALLOW=${id} if loosening is meant`);
}

export async function eslintSnapshot(cwd, paths) {
  const eslint = new ESLint({ cwd });
  const out = new Map();
  for (const path of paths) {
    const ignored = await eslint.isPathIgnored(path);
    const config = ignored ? undefined : await eslint.calculateConfigForFile(path);
    out.set(path, {
      ignored,
      rules: config?.rules ?? {},
      linterOptions: config?.linterOptions ?? {},
      globals: Object.keys(config?.languageOptions?.globals ?? {}).sort(),
    });
  }
  return out;
}

const severity = (entry) => (Array.isArray(entry) ? entry[0] : entry) ?? 0;

function thresholdAndRest(options) {
  const [first, ...rest] = options;
  if (typeof first === 'number') return [first, rest];
  if (first !== null && typeof first === 'object') {
    const { max, threshold, ...other } = first;
    return [max ?? threshold, [other, ...rest]];
  }
  return [undefined, options];
}

function ruleChange(rule, before, after) {
  const was = severity(before);
  const now = severity(after);
  if (was === 0) return null;
  if (now < was) return `severity ${was} -> ${now}`;
  const [a, b] = [before.slice(1), after.slice(1)];
  if (THRESHOLDS.has(rule)) {
    const [n0, rest0] = thresholdAndRest(a);
    const [n1, rest1] = thresholdAndRest(b);
    if (n0 !== undefined && n1 !== undefined && isDeepStrictEqual(rest0, rest1)) return n1 > n0 ? `threshold ${n0} -> ${n1}` : null;
  }
  return isDeepStrictEqual(a, b) ? null : `options changed ${JSON.stringify(a)} -> ${JSON.stringify(b)}`;
}

function fileLoosenings(path, before, after) {
  if (before.ignored) return [];
  if (after.ignored) return [{ id: path, what: `${path} is ignored, at the base it is linted` }];
  const out = [];
  if (!isDeepStrictEqual(before.linterOptions, after.linterOptions)) out.push({ id: 'linterOptions', what: 'linterOptions changed' });
  for (const [rule, entry] of Object.entries(before.rules)) {
    const change = ruleChange(rule, entry, after.rules[rule] ?? [0]);
    if (change) out.push({ id: rule, what: `${rule}: ${change}` });
  }
  for (const name of after.globals.filter((g) => !before.globals.includes(g))) out.push({ id: `global:${name}`, what: `global ${name} is new` });
  return out;
}

export function eslintPolicyIssues(base, head) {
  if (base === null) return [];
  const groups = new Map();
  for (const [path, after] of head) {
    const before = base.get(path);
    if (!before) continue;
    for (const { id, what } of fileLoosenings(path, before, after)) {
      if (!groups.has(what)) groups.set(what, { id, files: [] });
      groups.get(what).files.push(path);
    }
  }
  return unallowedLoosenings([...groups].map(([what, { id, files }]) => ({
    id, message: `${CONFIG}: ${what} in ${files.length} file(s) (${files.slice(0, SAMPLES).join(', ')}) vs the base`,
  })));
}

const minimumLoosened = (before, after) => before !== undefined && (typeof after !== 'number' || after > before);
const lost = (before = [], after = []) => before.filter((item) => !after.includes(item));
const CHECKED = new Set(['minTokens', 'minLines', 'path', 'format', 'ignore']);

export function jscpdPolicyIssues(base, head) {
  if (base === null) return [];
  const found = [];
  const add = (what) => found.push({ id: JSCPD, message: `${JSCPD}: ${what} vs the base` });
  for (const key of ['minTokens', 'minLines']) if (minimumLoosened(base[key], head[key])) add(`${key} ${base[key]} -> ${head[key]}`);
  for (const key of ['path', 'format']) if (lost(base[key], head[key]).length) add(`${key} lost ${lost(base[key], head[key]).join(', ')}`);
  if (lost(head.ignore, base.ignore).length) add(`ignore gained ${lost(head.ignore, base.ignore).join(', ')}`);
  for (const key of new Set([...Object.keys(base), ...Object.keys(head)])) {
    if (!CHECKED.has(key) && !isDeepStrictEqual(base[key], head[key])) add(`${key} changed`);
  }
  return unallowedLoosenings(found);
}

export function textDataPolicyIssues(base, head) {
  if (base === null) return [];
  return unallowedLoosenings(Object.keys(head).filter((path) => !Object.hasOwn(base, path))
    .map((path) => ({ id: path, message: `${TEXT_DATA}: ${path} is a new entry vs the base (its Cyrillic literals go unchecked)` })));
}

export function copiesPolicyIssues(base, head) {
  if (base === null) return [];
  const known = new Map(base.map((e) => [e.id, new Set((e.normalize ?? []).map((pair) => JSON.stringify(pair)))]));
  const found = [];
  for (const entry of head) {
    const fresh = (entry.normalize ?? []).filter((pair) => !known.get(entry.id)?.has(JSON.stringify(pair)));
    if (fresh.length) found.push({ id: entry.id, message: `${COPIES}: ${entry.id} has new normalize pairs vs the base ${JSON.stringify(fresh)}` });
  }
  return unallowedLoosenings(found);
}

export function baseTreeStep(command, args, options, ref) {
  try {
    return execFileSync(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    const said = String(error.stderr ?? '').trim() || error.message;
    throw new Error(`quality: ${command} ${args.join(' ')} failed for the base ${ref}: ${said}`, { cause: error });
  }
}

async function withBaseTree(root, fn) {
  if (atBase(root, CONFIG) === null) return fn(null);
  const dir = mkdtempSync(join(tmpdir(), 'quality-base-'));
  try {
    const ref = baseRef(root);
    const tar = baseTreeStep('git', ['archive', '--format=tar', ref], { cwd: root, maxBuffer: 1024 * 1024 * 1024 }, ref);
    baseTreeStep('tar', ['-x', '-C', dir], { input: tar }, ref);
    symlinkSync(realpathSync(join(root, 'node_modules')), join(dir, 'node_modules'));
    return await fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const RANK = { exempt: 0, test: 1, code: 2 };
const FILES = 'tools/quality/lib/files.mjs';

export function fileListIssues(base, head) {
  if (base === null) return [];
  const now = new Map(head.map((f) => [f.path, f.kind]));
  return unallowedLoosenings(base.filter((f) => !now.has(f.path) || RANK[now.get(f.path)] < RANK[f.kind]).map((f) => ({
    id: f.path,
    message: now.has(f.path) ? `${FILES}: ${f.path} is ${now.get(f.path)}, at the base ${f.kind}`
      : `${FILES}: ${f.path} is no longer checked, at the base it is`,
  })));
}

export function scriptListIssues(base, head) {
  if (base === null) return [];
  const now = new Map(head.map((f) => [f.path, f.lang]));
  return unallowedLoosenings(base.filter((f) => now.get(f.path) !== f.lang).map((f) => ({
    id: f.path,
    message: now.has(f.path) ? `${FILES}: ${f.path} is read as ${now.get(f.path)}, at the base ${f.lang}`
      : `${FILES}: ${f.path} is no longer read for comments, at the base it is`,
  })));
}

const CHECKS_INDEX = 'tools/quality/checks/index.mjs';

export function checksPolicyIssues(base, head) {
  if (base === null) return [];
  const now = new Map(head.map((c) => [c.id, c.strict]));
  const loosened = ({ id, strict }) => {
    if (!now.has(id)) return 'is no longer run, at the base it is';
    return strict && !now.get(id) ? 'is no longer strict, at the base it is' : null;
  };
  return unallowedLoosenings(base.filter((c) => loosened(c) !== null)
    .map((c) => ({ id: `check:${c.id}`, message: `${CHECKS_INDEX}: check:${c.id} ${loosened(c)}` })));
}

const moduleIn = async (dir, file) => (existsSync(join(dir, file)) ? import(pathToFileURL(join(dir, file)).href) : null);

async function checksIn(dir) {
  const index = await moduleIn(dir, CHECKS_INDEX);
  return index === null ? null : index.CHECKS.map(({ id, strict }) => ({ id, strict: strict === true }));
}

const cache = new Map();

async function loadBase(root, dir) {
  const current = sourceFiles(root).map((f) => f.path);
  if (dir === null) return { files: null, scripts: null, checks: null, snapshot: null, paths: current };
  const lister = await moduleIn(dir, FILES);
  const files = lister === null ? null : lister.sourceFiles(root);
  const scripts = typeof lister?.scriptFiles === 'function' ? lister.scriptFiles(root) : null;
  const paths = [...new Set([...current, ...(files ?? []).map((f) => f.path)])];
  return { files, scripts, checks: await checksIn(dir), snapshot: await eslintSnapshot(dir, paths), paths };
}

export function baseGate(root) {
  if (!cache.has(root)) cache.set(root, withBaseTree(root, (dir) => loadBase(root, dir)));
  return cache.get(root);
}

export function enabledRules(snapshot) {
  if (snapshot === null) return new Set();
  return new Set([...snapshot.values()].flatMap((file) => Object.entries(file.rules)
    .filter(([, entry]) => severity(entry) > 0).map(([rule]) => rule)));
}

const parse = (text) => (text === null ? null : JSON.parse(text));
const current = (root, file, empty) => (existsSync(join(root, file)) ? JSON.parse(readFileSync(join(root, file), 'utf8')) : empty);

export async function policyIssues(root) {
  const base = await baseGate(root);
  return [
    ...fileListIssues(base.files, sourceFiles(root)),
    ...scriptListIssues(base.scripts, scriptFiles(root)),
    ...checksPolicyIssues(base.checks, (await checksIn(root)) ?? []),
    ...eslintPolicyIssues(base.snapshot, await eslintSnapshot(root, base.paths)),
    ...jscpdPolicyIssues(parse(atBase(root, JSCPD)), current(root, JSCPD, {})),
    ...textDataPolicyIssues(parse(atBase(root, TEXT_DATA)), current(root, TEXT_DATA, {})),
    ...copiesPolicyIssues(parse(atBase(root, COPIES)), current(root, COPIES, [])),
  ];
}
