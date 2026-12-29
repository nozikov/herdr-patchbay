#!/usr/bin/env node
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { breakdown, facts, failuresOf, flat, measure } from './budget.mjs';

const SECONDS_IN_A_MINUTE = 60;
const KINDS = [['timer', 'timers per second', 1], ['wake', 'sleep wakes per second', 1], ['render', 'redraws per second', 1],
  ['host', 'host calls per second', 1], ['process', 'processes per minute', SECONDS_IN_A_MINUTE], ['file', 'file operations per minute', SECONDS_IN_A_MINUTE],
  ['setShared', 'setShared per minute', SECONDS_IN_A_MINUTE]];
const DIGITS = 2;

function lines(run) {
  const kinds = breakdown(run);
  const out = [];
  for (const [kind, title, unit] of KINDS) {
    out.push(`${title} (${run.sessions} sessions)`);
    for (const [owner, names] of Object.entries(kinds[kind] ?? {})) {
      const parts = Object.entries(names).map(([name, n]) => `${name} ${(n * unit / run.seconds).toFixed(DIGITS)}`);
      out.push(`  ${owner}: ${parts.join(', ')}`);
    }
  }
  out.push('shared keys, bytes of UTF-8');
  for (const [key, bytes] of Object.entries(run.sharedBytes).sort(([, a], [, b]) => b - a)) out.push(`  ${key}: ${bytes}`);
  return out;
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const runs = measure(root);
const totals = Object.entries(flat(facts(runs))).map(([name, value]) => `  ${name}: ${value}`);
process.stdout.write(`${['the budget', ...totals, '', ...lines(runs.many), '', ...failuresOf(runs)].join('\n')}\n`);
