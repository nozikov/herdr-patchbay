#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS } from './checks/index.mjs';
import { duplicatedLines } from './checks/dup.mjs';
import { measure } from './checks/size.mjs';
import { renames } from './lib/git.mjs';
import { bin } from './lib/tools.mjs';
import { shrinkBudget } from '../perf/budget.mjs';

const DEBT = 'quality/debt.json';
const SUPPRESSIONS = 'eslint-suppressions.json';
const SEP = ' / ';

function options(argv) {
  const at = argv.indexOf('--root');
  const root = at === -1 ? join(dirname(fileURLToPath(import.meta.url)), '..', '..') : resolve(argv[at + 1] ?? '.');
  return { root, init: argv.includes('--init') };
}

function shrinkMap(ceilings, facts, label, excess, init) {
  const out = {};
  for (const [key, fact] of Object.entries(facts)) {
    if (fact <= 0) continue;
    const ceiling = ceilings[key];
    if (ceiling === undefined) {
      if (init) out[key] = fact;
      else excess.push(`${label}: ${key} is ${fact}, no ceiling; fix the code (debt is not added)`);
    } else {
      if (fact > ceiling) excess.push(`${label}: ${key} is ${fact} > ceiling ${ceiling}; fix the code (debt is not raised)`);
      out[key] = Math.min(ceiling, fact);
    }
  }
  return out;
}

function findingCounts(root, excess) {
  const counts = {};
  for (const check of CHECKS) {
    for (const f of check.collect(root)) {
      const key = `${f.file}${SEP}${f.check}`;
      if (check.strict) excess.push(`findings: ${key} at line ${f.line} is a strict check; fix the code (it takes no debt)`);
      else counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

const flat = (nested) => Object.fromEntries(Object.entries(nested ?? {})
  .flatMap(([file, checks]) => Object.entries(checks).map(([check, n]) => [`${file}${SEP}${check}`, n])));

function nest(flatMap) {
  const out = {};
  for (const [key, n] of Object.entries(flatMap).sort(([a], [b]) => a.localeCompare(b))) {
    const [file, check] = key.split(SEP);
    out[file] ??= {};
    out[file][check] = n;
  }
  return out;
}

const sorted = (map) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));

function movesSinceBase(root) {
  try { return renames(root); } catch { return new Map(); }
}

function underNewPaths(map, moved, fileOfKey = (key) => key) {
  const back = new Map([...moved].map(([to, from]) => [from, to]));
  return Object.fromEntries(Object.entries(map ?? {}).map(([key, value]) => {
    const to = back.get(fileOfKey(key));
    return [to === undefined ? key : `${to}${key.slice(fileOfKey(key).length)}`, value];
  }));
}

function shrinkDebt(root, debt, init, moved) {
  const excess = [];
  const files = shrinkMap(underNewPaths(debt.files, moved), measure(root), 'file-size', excess, init);
  const findings = shrinkMap(underNewPaths(flat(debt.findings), moved, (key) => key.split(SEP)[0]), findingCounts(root, excess), 'findings', excess, init);
  const dup = duplicatedLines(root).lines;
  const dupCeiling = debt.duplication?.lines ?? (init ? dup : 0);
  if (dup > dupCeiling) excess.push(`duplication: ${dup} duplicated lines > ceiling ${dupCeiling}; fix the code (debt is not raised)`);
  const next = {
    ...debt,
    files: sorted(files),
    duplication: { ...debt.duplication, lines: Math.min(dupCeiling, dup) },
    findings: nest(findings),
  };
  return { next, excess };
}

function pruneSuppressions(root) {
  const run = spawnSync(bin(root, 'eslint'), ['.', '--prune-suppressions'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) process.stderr.write(`${run.stdout}${run.stderr}debt:shrink: eslint still reports violations; fix them\n`);
  return run.status === 0;
}

function saveIfChanged(path, before, next) {
  const after = `${JSON.stringify(next, null, 2)}\n`;
  if (after !== before) writeFileSync(path, after);
}

function moveSuppressions(root, moved) {
  const path = join(root, SUPPRESSIONS);
  if (moved.size === 0 || !existsSync(path)) return;
  const before = readFileSync(path, 'utf8');
  saveIfChanged(path, before, underNewPaths(JSON.parse(before), moved));
}

function main() {
  const { root, init } = options(process.argv.slice(2));
  const path = join(root, DEBT);
  const moved = movesSinceBase(root);
  const before = readFileSync(path, 'utf8');
  const { next, excess } = shrinkDebt(root, JSON.parse(before), init, moved);
  saveIfChanged(path, before, next);
  moveSuppressions(root, moved);
  excess.push(...shrinkBudget(root, init));
  for (const line of excess) process.stderr.write(`debt:shrink: ${line}\n`);
  const pruned = pruneSuppressions(root);
  process.exitCode = excess.length === 0 && pruned ? 0 : 1;
}

main();
