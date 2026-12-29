#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFiles } from '../quality/lib/files.mjs';
import { utf8Bytes } from './host.mjs';
import { DEAD_SHARED_KEYS } from '../../mods/patchbay/lib/dead-shared-keys.js';

const DOTTED_NAME = /["'`]([a-z][\w-]*(?:\.[\w-]+)+)["'`]/g;
const NAME_WITH_A_TAIL = /`([a-z][\w-]*(?:\.[\w-]+)*\.)\$\{/g;
const TAIL_AFTER_A_NAME = /\$\{[^}]+\}((?:\.[\w-]+)+)`/g;
const PATCHBAY_KEY = /^(patchbay|pb)(\.|$)/;
const MOD_CODE = /^mods\/[^/]+\/(?!test\/)/;
const DEAD_LIST = 'mods/patchbay/lib/dead-shared-keys.js';
export const DEAD = new Set(DEAD_SHARED_KEYS);
const LIVE_SHARED = '.config/herdr-app/shared.json';
const WIDTH = 44;

export function namesInCode(root) {
  const exact = new Set(), heads = new Set(), tails = new Set();
  for (const file of sourceFiles(root)) {
    if (file.kind !== 'code' || !MOD_CODE.test(file.path) || file.path === DEAD_LIST) continue;
    const text = readFileSync(join(root, file.path), 'utf8');
    for (const found of text.matchAll(DOTTED_NAME)) exact.add(found[1]);
    for (const found of text.matchAll(NAME_WITH_A_TAIL)) heads.add(found[1]);
    for (const found of text.matchAll(TAIL_AFTER_A_NAME)) tails.add(found[1]);
  }
  return { exact, heads, tails };
}

export function hasOwner(key, { exact, heads, tails }) {
  if (exact.has(key)) return true;
  if ([...heads].some((head) => key.startsWith(head))) return true;
  return [...tails].some((tail) => key.endsWith(tail) && exact.has(key.slice(0, -tail.length)));
}

export function sharedSizes(state, names) {
  return Object.entries(state).map(([key, value]) => ({ key, bytes: utf8Bytes(value), ownerless: PATCHBAY_KEY.test(key) && !hasOwner(key, names), dead: DEAD.has(key) }))
    .sort((a, b) => b.bytes - a.bytes);
}

function markOf(row) {
  if (row.dead) return '  dead, cleared by the sidebar';
  return row.ownerless ? '  no owner in the code' : '';
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const path = process.argv[2] ?? join(homedir(), LIVE_SHARED);
  const rows = sharedSizes(JSON.parse(readFileSync(path, 'utf8')), namesInCode(root));
  const ours = rows.filter((row) => PATCHBAY_KEY.test(row.key));
  const total = (list) => list.reduce((sum, row) => sum + row.bytes, 0);
  for (const row of ours) process.stdout.write(`${row.key.padEnd(WIDTH)} ${String(row.bytes).padStart(8)}${markOf(row)}\n`);
  process.stdout.write(`\nPatchbay keys: ${ours.length}, ${total(ours)} bytes of ${total(rows)} in ${rows.length} keys\n`);
  process.stdout.write(`without an owner in the code: ${ours.filter((row) => row.ownerless).length} keys, ${total(ours.filter((row) => row.ownerless))} bytes\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
