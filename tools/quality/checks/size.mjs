import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isVendored, sourceFiles } from '../lib/files.mjs';
import { ceilingIssues } from '../lib/ratchet.mjs';

const LIMITS = { code: 300, test: 600, exempt: null };

export function countLines(text) {
  if (text === '') return 0;
  const lines = text.split(/\r?\n/);
  return text.endsWith('\n') ? lines.length - 1 : lines.length;
}

export function limitFor(kind) {
  return LIMITS[kind];
}

function filesOverLimit(root) {
  const lines = {};
  const limits = {};
  for (const { path, kind } of sourceFiles(root)) {
    const limit = limitFor(kind);
    if (limit === null || isVendored(path)) continue;
    const count = countLines(readFileSync(join(root, path), 'utf8'));
    if (count <= limit) continue;
    lines[path] = count;
    limits[path] = limit;
  }
  return { lines, limits };
}

export function measure(root) {
  return filesOverLimit(root).lines;
}

export function sizeIssues(root, ceilings) {
  const { lines, limits } = filesOverLimit(root);
  const uncapped = Object.keys(lines).filter((path) => ceilings[path] === undefined)
    .map((path) => `${path} has ${lines[path]} lines, limit ${limits[path]}: split it`);
  return [...uncapped, ...ceilingIssues(ceilings, lines, 'file-size')];
}
