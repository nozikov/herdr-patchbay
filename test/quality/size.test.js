import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atBase, renames } from '../../tools/quality/lib/git.mjs';
import { EXCLUDED, EXEMPT, sourceFiles, TESTS } from '../../tools/quality/lib/files.mjs';
import { growthIssues } from '../../tools/quality/lib/ratchet.mjs';
import { countLines, limitFor, measure, sizeIssues } from '../../tools/quality/checks/size.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const debt = JSON.parse(readFileSync(join(root, 'quality/debt.json'), 'utf8'));

test('countLines: CRLF equals LF, last line without newline counts, empty is 0', () => {
  assert.equal(countLines('a\nb\n'), 2);
  assert.equal(countLines('a\r\nb\r\n'), 2);
  assert.equal(countLines('a\r\nb'), 2);
  assert.equal(countLines('a\nb'), 2);
  assert.equal(countLines(''), 0);
  assert.equal(countLines('\n'), 1);
});

test('limitFor: 300 code, 600 test, none for exempt', () => {
  assert.equal(limitFor('code'), 300);
  assert.equal(limitFor('test'), 600);
  assert.equal(limitFor('exempt'), null);
});

test('pins: only the locales and test fixtures are exempt from the size limit; test/ folders are tests', () => {
  assert.deepEqual(EXEMPT.map(String), ['/^mods\\/patchbay(-ports|-disk|-notices|-code)?\\/lib\\/locales\\/[^/]+\\.js$/', '/(^|\\/)test\\/fixtures\\//']);
  assert.deepEqual(TESTS.map(String), ['/(^|\\/)test\\//']);
  assert.deepEqual(EXCLUDED, ['chat', 'code', 'files', 'disk', 'ports', 'notices', 'usage-limits', 'issues', 'node_modules', '.claude', '.worktrees', '.superpowers']);
});

test('sourceFiles classifies locales and fixtures as exempt, tests as test, the rest as code', () => {
  const kinds = Object.fromEntries(sourceFiles(root).map((f) => [f.path, f.kind]));
  assert.equal(kinds['mods/patchbay/lib/locales/ru.js'], 'exempt');
  assert.equal(kinds['test/quality/size.test.js'], 'test');
  assert.equal(kinds['tools/quality/checks/size.mjs'], 'code');
});

test('file size: no file is over its limit beyond its ceiling', () => {
  assert.deepEqual(sizeIssues(root, debt.files), []);
});

fixture('file size: an over-limit file without a ceiling says to split it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'size-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  mkdirSync(join(dir, 'mods/x'), { recursive: true });
  writeFileSync(join(dir, 'mods/x/big.js'), 'x\n'.repeat(301));
  writeFileSync(join(dir, 'mods/x/ok.js'), 'x\n'.repeat(300));
  git('add', '.');
  assert.deepEqual(measure(dir), { 'mods/x/big.js': 301 });
  assert.deepEqual(sizeIssues(dir, {}), ['mods/x/big.js has 301 lines, limit 300: split it']);
  assert.deepEqual(sizeIssues(dir, { 'mods/x/big.js': 301 }), []);
  assert.match(sizeIssues(dir, { 'mods/x/big.js': 310 })[0], /down to 301/);
});

test('file size: debt ceilings only shrink against the base', () => {
  const base = atBase(root, 'quality/debt.json');
  const before = base && JSON.parse(base).files;
  assert.deepEqual(growthIssues(before ?? null, debt.files, 'file-size', { renames: renames(root) }), []);
});
