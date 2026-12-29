import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atBase } from '../../tools/quality/lib/git.mjs';
import { growthIssues } from '../../tools/quality/lib/ratchet.mjs';
import { duplicatedLines, duplicationIssues } from '../../tools/quality/checks/dup.mjs';
import { strayMarkers } from '../../tools/quality/checks/copies.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const debt = JSON.parse(readFileSync(join(root, 'quality/debt.json'), 'utf8'));

const BODY = Array.from({ length: 40 }, (_, i) => `const value${i} = compute(${i}, 'label${i}') + other(${i});`);

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'dup-'));
  mkdirSync(join(dir, 'node_modules'), { recursive: true });
  symlinkSync(join(root, 'node_modules/.bin'), join(dir, 'node_modules/.bin'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  return dir;
}

fixture('duplicatedLines: two identical 40-line files are counted, with both places', () => {
  const dir = repo({ 'mods/a/x.js': `${BODY.join('\n')}\n`, 'mods/b/y.js': `${BODY.join('\n')}\n` });
  const { lines, clones } = duplicatedLines(dir);
  assert.ok(lines >= 39, `lines ${lines}`);
  assert.equal(clones.length, 1);
  assert.match(`${clones[0].a} ${clones[0].b}`, /^mods\/[ab]\/[xy]\.js:\d+-\d+ mods\/[ab]\/[xy]\.js:\d+-\d+$/);
});

fixture('duplicatedLines: tests are left out', () => {
  const inTests = repo({ 'mods/a/x.js': `${BODY.join('\n')}\n`, 'mods/a/test/y.test.js': `${BODY.join('\n')}\n` });
  assert.equal(duplicatedLines(inTests).lines, 0);
});

const fn = (name) => `export function ${name}() {\n${BODY.map((line) => `  ${line}`).join('\n')}\n  return value0;\n}\n`;
const registry = (entries) => JSON.stringify(entries);
const half = (name, from) => `export const ${name} = Object.freeze([\n${BODY.slice(from, from + 20).map((line) => `  ${line.replace(/^const \w+ = /, '').replace(/;$/, ',')}`).join('\n')}\n]);\n`;
const NAMED = { id: 'f', original: 'mods/a/x.js', names: ['f'], copies: ['mods/b/y.js'] };

fixture('duplicatedLines: a clone with one side inside a registered copy declaration is dropped, elsewhere it counts', () => {
  const files = { 'mods/a/x.js': fn('f'), 'mods/b/y.js': fn('f') };
  assert.equal(duplicatedLines(repo({ ...files, 'quality/copies.json': registry([NAMED]) })).lines, 0);
  const unregistered = duplicatedLines(repo(files));
  assert.ok(unregistered.lines >= 39, `lines ${unregistered.lines}`);
  assert.equal(unregistered.clones.length, 1);
  const otherNames = repo({ ...files, 'quality/copies.json': registry([{ ...NAMED, copies: [{ path: 'mods/b/y.js', names: ['g'] }] }]) });
  assert.ok(duplicatedLines(otherNames).lines >= 39, 'a copy that does not declare its names hides nothing');
  const third = repo({ ...files, 'mods/c/z.js': fn('h'), 'quality/copies.json': registry([NAMED]) });
  const left = duplicatedLines(third);
  assert.ok(left.lines >= 39, 'a clone between the original and an unregistered place still counts');
  assert.ok(left.clones.every((c) => !`${c.a} ${c.b}`.includes('mods/b/y.js')));
});

fixture('duplicatedLines: a hidden copy that jscpd sees first still lets the original count against a third place', () => {
  const entry = { id: 'f', original: 'mods/b/orig.js', names: ['f'], copies: ['mods/a/copy.js'] };
  const files = { 'mods/a/copy.js': fn('f'), 'mods/b/orig.js': fn('f'), 'quality/copies.json': registry([entry]) };
  assert.equal(duplicatedLines(repo(files)).lines, 0);
  const third = duplicatedLines(repo({ ...files, 'mods/c/other.js': fn('h') }));
  assert.ok(third.lines >= 39, `lines ${third.lines}`);
  assert.deepEqual(third.clones.map((c) => [c.a, c.b].map((at) => at.split(':')[0]).sort()), [['mods/b/orig.js', 'mods/c/other.js']]);
  assert.match(third.clones[0].a, /^mods\/[bc]\/\w+\.js:\d+-\d+$/, 'paths are the repo\'s, not the temporary tree\'s');
});

fixture('duplicatedLines: a clone that runs past the copy declaration, or lies in the original only, still counts', () => {
  const tail = `${BODY.join('\n')}\n`;
  const files = { 'mods/a/x.js': `${fn('f')}${tail}`, 'mods/b/y.js': `${fn('f')}${tail}`, 'quality/copies.json': registry([NAMED]) };
  assert.ok(duplicatedLines(repo(files)).lines >= 39);
});

fixture('duplicatedLines: the line right after a copy declaration is not blanked: a clone of 6 lines there counts, 5 are under the threshold', () => {
  const rows = (count) => `${Array.from({ length: count }, (_, i) => `const row${i} = place(${i}, 'row${i}') * unit(${i});`).join('\n')}\n`;
  const after = (count) => ({ 'mods/a/x.js': `${fn('f')}${rows(count)}`, 'mods/b/y.js': `${fn('f')}${rows(count)}`, 'quality/copies.json': registry([NAMED]) });
  assert.equal(duplicatedLines(repo(after(5))).lines, 0);
  const six = duplicatedLines(repo(after(6)));
  assert.equal(six.lines, 6);
  assert.match(six.clones[0].b, /^mods\/[ab]\/[xy]\.js:\d+-\d+$/);
});

fixture('duplicatedLines: a copy listed with ./ in front of its path is hidden all the same', () => {
  const files = { 'mods/a/x.js': fn('f'), 'mods/b/y.js': fn('f') };
  const listed = repo({ ...files, 'quality/copies.json': registry([{ ...NAMED, copies: ['./mods/b/y.js'] }]) });
  assert.equal(duplicatedLines(listed).lines, 0);
});

fixture('duplicatedLines: a clone across adjacent declarations of one registered copy is dropped, not across other code', () => {
  const pair = (between) => `${half('A', 0)}${between}${half('B', 20)}`;
  const entry = { id: 'ab', original: 'mods/a/x.js', names: ['A', 'B'], copies: ['mods/b/y.js'] };
  const files = (between) => ({ 'mods/a/x.js': pair(between), 'mods/b/y.js': pair(between), 'quality/copies.json': registry([entry]) });
  const across = duplicatedLines(repo(files('\n')));
  assert.equal(across.lines, 0, across.clones.map((c) => `${c.a} ${c.b}`).join(', '));
  assert.ok(duplicatedLines(repo(files(`${BODY.slice(0, 10).join('\n')}\n`))).lines > 0, 'code between them is not part of the copy');
});

fixture('duplicatedLines: a clone across adjacent declarations of two registered copies in one file is dropped', () => {
  const pair = `${half('A', 0)}\n${half('B', 20)}`;
  const entry = (id, name) => ({ id, original: 'mods/a/x.js', names: [name], copies: ['mods/b/y.js'] });
  const files = (entries) => ({ 'mods/a/x.js': pair, 'mods/b/y.js': pair, 'quality/copies.json': registry(entries) });
  const both = duplicatedLines(repo(files([entry('a', 'A'), entry('b', 'B')])));
  assert.equal(both.lines, 0, both.clones.map((c) => `${c.a} ${c.b}`).join(', '));
  assert.ok(duplicatedLines(repo(files([entry('a', 'A')]))).lines > 0, 'one of the two is not a registered copy');
});

fixture('duplicatedLines: a clone inside the FALLBACK declaration of a mods/*/lib.js is dropped, not in another file', () => {
  const palette = (name) => `export const ${name} = Object.freeze({\n${BODY.map((_, i) => `  key${i}: compute(${i}, 'label${i}'),`).join('\n')}\n});\n`;
  assert.equal(duplicatedLines(repo({ 'mods/a/tokens.js': palette('DARK'), 'mods/x/lib.js': palette('FALLBACK') })).lines, 0);
  assert.ok(duplicatedLines(repo({ 'mods/a/tokens.js': palette('DARK'), 'mods/x/other.js': palette('FALLBACK') })).lines >= 39);
  assert.ok(duplicatedLines(repo({ 'mods/a/tokens.js': palette('DARK'), 'mods/x/lib.js': palette('PALETTE') })).lines >= 39);
  const shaped = (text) => duplicatedLines(repo({ 'mods/a/tokens.js': palette('DARK'), 'mods/x/lib.js': text })).lines;
  assert.ok(shaped(palette('FALLBACK').replace('export const', 'export let')) >= 39, 'a let FALLBACK is not the palette');
  assert.ok(shaped(palette('FALLBACK').replace('Object.freeze(', 'freeze(')) >= 39, 'nor one built another way');
});

fixture('duplicatedLines: jscpd scans the files every other check sees, not an ignored or nested folder on disk', () => {
  const body = `${BODY.join('\n')}\n`;
  const dir = repo({ '.gitignore': 'tools/gen/\n', 'mods/a/x.js': body, 'tools/gen/y.js': body, '.claude/z/mods/q.js': body });
  assert.equal(duplicatedLines(dir).lines, 0);
  writeFileSync(join(dir, 'tools/fresh.js'), body);
  assert.ok(duplicatedLines(dir).lines >= 39, 'an untracked, not-ignored copy counts');
});

fixture('duplicatedLines: a node script without an extension is scanned as JavaScript', () => {
  const dir = repo({ 'mods/a/x.js': `${BODY.join('\n')}\n`, 'mods/a/bin/tool': `#!/usr/bin/env node\n${BODY.join('\n')}\n` });
  assert.ok(duplicatedLines(dir).lines >= 39);
});

fixture('duplicatedLines without node_modules says run npm ci, once and plainly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dup-bare-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  assert.throws(() => duplicatedLines(dir), { message: 'quality: jscpd is missing, run npm ci' });
});

fixture('duplicatedLines: writes nothing into the repo', () => {
  const dir = repo({ 'mods/a/x.js': `${BODY.join('\n')}\n`, 'mods/b/y.js': `${BODY.join('\n')}\n` });
  const before = readdirSync(dir).sort();
  duplicatedLines(dir);
  assert.deepEqual(readdirSync(dir).sort(), before);
});

fixture('duplicationIssues: over the ceiling lists the clones and says to extract; under it says to lower', () => {
  const dir = repo({ 'mods/a/x.js': `${BODY.join('\n')}\n`, 'mods/b/y.js': `${BODY.join('\n')}\n` });
  const { lines } = duplicatedLines(dir);
  const over = duplicationIssues(dir, 0).join('\n');
  assert.match(over, /duplication: \d+ duplicated lines > ceiling 0; extract a shared function/);
  assert.match(over, /mods\/a\/x\.js:\d+-\d+ <-> mods\/b\/y\.js:\d+-\d+/);
  assert.deepEqual(duplicationIssues(dir, lines), []);
  assert.match(duplicationIssues(dir, lines + 5)[0], new RegExp(`${lines} duplicated lines, lower the ceiling to ${lines}`));
});

test('duplication gate: the repo has no more duplicated lines than its debt', () => {
  assert.deepEqual(duplicationIssues(root, debt.duplication.lines), []);
});

test('duplication gate: the debt only shrinks against the base; no copy marker is stray', () => {
  const base = atBase(root, 'quality/debt.json');
  const before = base && JSON.parse(base).duplication;
  assert.deepEqual(growthIssues(before ?? null, debt.duplication, 'duplication'), []);
  assert.deepEqual(strayMarkers(root), []);
});
