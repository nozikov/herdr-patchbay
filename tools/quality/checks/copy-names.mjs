import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { program } from '../lib/ast.mjs';

export const REGISTRY = 'quality/copies.json';
export const FALLBACK_LIB = /^mods\/[^/]+\/lib\.js$/;
const NAMED_KINDS = new Set(['FunctionDeclaration', 'ClassDeclaration']);
const BINDINGS = new Set(['const', 'let']);

export const copyPath = (copy) => posix.normalize(typeof copy === 'string' ? copy : copy.path);
export const originalPath = (entry) => posix.normalize(entry.original);
export const copyNames = (entry, copy) => (typeof copy === 'string' ? entry.names : copy.names);

function declared(node) {
  const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
  if (!decl) return null;
  if (NAMED_KINDS.has(decl.type)) return decl.id ? { name: decl.id.name, decl } : null;
  const [only, ...more] = decl.type === 'VariableDeclaration' && BINDINGS.has(decl.kind) ? decl.declarations : [];
  return only && more.length === 0 && only.id.type === 'Identifier' ? { name: only.id.name, decl } : null;
}

function problem(path, name, count) {
  return count === 0 ? `${path} has no top-level declaration ${name}` : `${path} declares ${name} ${count} times at top level`;
}

export function lookup(path, text, names) {
  const { body, text: source } = program(path, text);
  const found = body.map((node) => ({ node, ...declared(node) })).filter((d) => d.name);
  const spans = [];
  const problems = [];
  for (const name of names) {
    const hits = found.filter((d) => d.name === name);
    if (hits.length !== 1) { problems.push(problem(path, name, hits.length)); continue; }
    const [{ node, decl }] = hits;
    spans.push({ name, start: node.loc.start.line, end: node.loc.end.line, source: source.slice(...decl.range), decl });
  }
  return { spans, problems };
}

export function declarationSpans(path, text, names) {
  const { spans, problems } = lookup(path, text, names);
  if (problems.length) throw new Error(problems.join('; '));
  return spans.map(({ name, start, end }) => ({ name, start, end }));
}

export const hasNames = (entry) => Array.isArray(entry.names) && entry.names.length > 0;

export function readRegistry(root) {
  return JSON.parse(readFileSync(join(root, REGISTRY), 'utf8'));
}

function joinAdjacent(spans, lines) {
  return [...spans].sort((x, y) => x.start - y.start).reduce((out, span) => {
    const last = out.at(-1);
    if (last && lines.slice(last.end, span.start - 1).every((line) => line.trim() === '')) {
      last.end = Math.max(last.end, span.end);
      return out;
    }
    return [...out, { start: span.start, end: span.end }];
  }, []);
}

function spansOrNone(root, path, names) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  try { return declarationSpans(path, readFileSync(full, 'utf8'), names); } catch { return []; }
}

const isFrozenObject = (init) => init?.type === 'CallExpression' && init.callee.type === 'MemberExpression'
  && init.callee.object.name === 'Object' && init.callee.property.name === 'freeze'
  && init.arguments[0]?.type === 'ObjectExpression';

function fallbackSpans(root, path) {
  try {
    const { spans } = lookup(path, readFileSync(join(root, path), 'utf8'), ['FALLBACK']);
    return spans.filter(({ decl }) => decl.kind === 'const' && isFrozenObject(decl.declarations[0].init));
  } catch { return []; }
}

function copySpans(root) {
  if (!existsSync(join(root, REGISTRY))) return [];
  return readRegistry(root).filter(hasNames)
    .flatMap((entry) => (entry.copies ?? []).filter((copy) => copyPath(copy) !== originalPath(entry))
      .map((copy) => [copyPath(copy), copyNames(entry, copy)]))
    .map(([path, names]) => [path, spansOrNone(root, path, names)]);
}

export function hiddenSpans(root, paths) {
  const hidden = new Map();
  const add = (path, spans) => hidden.set(path, [...(hidden.get(path) ?? []), ...spans]);
  for (const [path, spans] of copySpans(root)) add(path, spans);
  for (const path of new Set(paths)) if (FALLBACK_LIB.test(path)) add(path, fallbackSpans(root, path));
  const linesOf = (path) => readFileSync(join(root, path), 'utf8').split(/\r?\n/);
  return new Map([...hidden].map(([path, spans]) => [path, spans.length ? joinAdjacent(spans, linesOf(path)) : []]));
}

function claims(entry) {
  const own = [[originalPath(entry), entry.names]];
  return [...own, ...(entry.copies ?? []).map((copy) => [copyPath(copy), copyNames(entry, copy) ?? []])]
    .flatMap(([path, names]) => names.map((name) => `${path} ${name}`));
}

export function claimIssues(entries) {
  const owners = new Map();
  for (const entry of entries.filter(hasNames)) {
    for (const claim of new Set(claims(entry))) owners.set(claim, [...(owners.get(claim) ?? []), entry.id]);
  }
  return [...owners].filter(([, ids]) => ids.length > 1)
    .map(([claim, ids]) => `copies: ${claim} is claimed by ${ids.join(' and ')}; give it to one entry`);
}
