import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isVendored, sourceFiles } from '../lib/files.mjs';
import { REGISTRY, claimIssues, copyNames, copyPath, hasNames, lookup, originalPath, readRegistry } from './copy-names.mjs';

const REGION_LINE = /^\s*\/\/ (copy-of|end-copy) ([\w-]+)\s*$/;
const IGNORE_TAG = 'jscpd:ignore-';
const IGNORES = new RegExp(`${IGNORE_TAG}(start|end)`, 'g');
const SNIPPET = 60;
const STRAY_FIX = `remove it (a copy is registered by names in ${REGISTRY}, nothing is marked in the code)`;

export function normalize(text, pairs = []) {
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  return pairs.reduce((s, [from, to]) => s.replaceAll(squash(from), squash(to)), squash(text));
}

export const JSCPD_CONFIG = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.jscpd.json');
export const scannedPaths = () => JSON.parse(readFileSync(JSCPD_CONFIG, 'utf8')).path;
export const scannedFiles = (root) => sourceFiles(root).map((f) => f.path)
  .filter((path) => !isVendored(path) && scannedPaths().some((dir) => path.startsWith(`${dir}/`)));
function difference(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const from = Math.max(0, i - SNIPPET / 2);
  return `original «${a.slice(from, from + SNIPPET)}» vs copy «${b.slice(from, from + SNIPPET)}»`;
}

const noCopies = (entry) => `copies: ${entry.id} has no copies; list them or remove the entry from ${REGISTRY}`;

function named(root, path, names, id, issues) {
  if (!existsSync(join(root, path))) { issues.push(`copies: ${path} is missing; fix the path in ${REGISTRY}`); return null; }
  try {
    const { spans, problems } = lookup(path, readFileSync(join(root, path), 'utf8'), names);
    for (const found of problems) issues.push(`copies: ${found} (copy ${id}); declare it once or fix the names in ${REGISTRY}`);
    return problems.length ? null : spans;
  } catch (error) {
    issues.push(`copies: ${error.message.replace(/^quality: /, '')}`);
    return null;
  }
}

const joined = (spans) => spans.map((span) => span.source).join('\n');

function namedCopyIssue(entry, orig, path, spans) {
  const a = normalize(joined(orig));
  const b = normalize(joined(spans), entry.normalize);
  if (a === b) return [];
  return [`copies: ${path}:${spans[0].start} ${entry.id} differs from ${entry.original}:${orig[0].start}, ${difference(a, b)}; `
    + 'bring the copy in line with the original (a change to the original goes to every copy)'];
}

function shapeIssues(entry) {
  if (!hasNames(entry)) return [`copies: ${entry.id} lists no names; name the copied declarations in ${REGISTRY}`];
  const paths = (entry.copies ?? []).map(copyPath);
  const issues = paths.includes(originalPath(entry))
    ? [`copies: ${entry.id} lists its original ${originalPath(entry)} as a copy; a copy is another file`] : [];
  for (const path of new Set(paths)) {
    const count = paths.filter((other) => other === path).length;
    if (count > 1) issues.push(`copies: ${entry.id} lists ${path} ${count} times in copies; list each copy once`);
  }
  return issues;
}

function namedIssues(entry, root) {
  const shape = shapeIssues(entry);
  if (shape.length) return shape;
  const issues = entry.copies?.length ? [] : [noCopies(entry)];
  const orig = named(root, entry.original, entry.names, entry.id, issues);
  for (const copy of entry.copies ?? []) {
    const path = copyPath(copy);
    const names = copyNames(entry, copy) ?? [];
    if (names.length !== entry.names.length) {
      issues.push(`copies: ${path} lists ${names.length} names for ${entry.id}, the original ${entry.names.length}; give one per name, in the same order`);
      continue;
    }
    const spans = named(root, path, names, entry.id, issues);
    if (spans && orig) issues.push(...namedCopyIssue(entry, orig, path, spans));
  }
  return issues;
}

export function copyIssues(root) {
  const entries = readRegistry(root);
  const issues = [...entries.flatMap((entry) => namedIssues(entry, root)), ...claimIssues(entries)];
  return [...new Set(issues)];
}

function strayAt(path, i, text) {
  const found = [...text.matchAll(IGNORES)].map((m) => `copies: ${path}:${i + 1} ${IGNORE_TAG}${m[1]} is stray; ${STRAY_FIX}`);
  const region = REGION_LINE.exec(text);
  if (region) found.push(`copies: ${path}:${i + 1} ${region[1]} ${region[2]} is stray; ${STRAY_FIX}`);
  return found;
}

export function strayMarkers(root) {
  return scannedFiles(root).flatMap((path) => readFileSync(join(root, path), 'utf8').split(/\r?\n/)
    .flatMap((text, i) => strayAt(path, i, text)));
}
