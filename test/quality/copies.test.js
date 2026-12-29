import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyIssues, normalize, strayMarkers } from '../../tools/quality/checks/copies.mjs';
import { copyNames, copyPath, declarationSpans, originalPath } from '../../tools/quality/checks/copy-names.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const registry = JSON.parse(readFileSync(join(root, 'quality/copies.json'), 'utf8'));


function repo(files, entries = [{ id: 'f', original: 'mods/a/main.js', copies: ['mods/b/main.js'] }]) {
  const dir = mkdtempSync(join(tmpdir(), 'copies-'));
  const all = { ...files, 'quality/copies.json': JSON.stringify(entries) };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  return dir;
}

test('normalize: collapses whitespace, then applies the pairs in order', () => {
  assert.equal(normalize('  a  =\n\t b;  '), 'a = b;');
  assert.equal(normalize('this.led(c)\n  .x()', [['this.led', 'led']]), 'led(c) .x()');
  assert.equal(normalize('a', [['a', 'b'], ['b', 'c']]), 'c');
});

const NAMED = ['export function f() {', '  const a = 1;', '  return a + 2;', '}', '', 'export const k = 3;', ''].join('\n');
const bare = (text = NAMED) => text.replaceAll('export ', '');
const ENTRY = { id: 'f', original: 'mods/a/main.js', names: ['f', 'k'], copies: ['mods/b/main.js'] };
const namedIssues = (files, entries = [ENTRY]) => copyIssues(repo({ 'mods/a/main.js': NAMED, ...files }, entries));

test('declarationSpans: each named top-level function, class, or one-declarator const / let, export or not', () => {
  const text = ['import x from "x";', 'export function f() {', '  return 1;', '}', 'class C {}', 'let a = 1, b = 2;', 'export const k = {', '  v: 1,', '};', ''].join('\n');
  assert.deepEqual(declarationSpans('mods/a/x.js', text, ['k', 'f', 'C']),
    [{ name: 'k', start: 7, end: 9 }, { name: 'f', start: 2, end: 4 }, { name: 'C', start: 5, end: 5 }]);
  assert.throws(() => declarationSpans('mods/a/x.js', text, ['a']), /mods\/a\/x\.js has no top-level declaration a/);
  assert.throws(() => declarationSpans('mods/a/x.js', 'function g() { function h() {} }\n', ['h']), /no top-level declaration h/);
});

fixture('copyIssues by names: in step gives none, export or not; a copy that drifted names the id, both files and the text', () => {
  assert.deepEqual(namedIssues({ 'mods/b/main.js': bare() }), []);
  const issues = namedIssues({ 'mods/b/main.js': bare().replace('a + 2', 'a + 3') });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /^copies: mods\/b\/main\.js:1 f differs from mods\/a\/main\.js:1, original «.*a \+ 2.*» vs copy «.*a \+ 3.*»/);
  assert.match(issues[0], /bring the copy in line with the original/);
  assert.equal(namedIssues({ 'mods/b/main.js': `${bare()}const k2 = 4;\n` }).length, 0, 'other declarations are not compared');
  assert.equal(namedIssues({ 'mods/b/main.js': bare().replace('const k = 3', 'let k = 3') }).length, 1, 'the declaration kind counts');
});

fixture('copyIssues by names: a name missing in a copy, or declared twice at top level, names the file and the name', () => {
  const missing = namedIssues({ 'mods/b/main.js': bare().replace('const k = 3;', '') });
  assert.equal(missing.length, 1);
  assert.match(missing[0], /^copies: mods\/b\/main\.js has no top-level declaration k \(copy f\)/);
  const twice = `#!/usr/bin/env node\n${bare()}function f() {}\n`;
  const doubled = namedIssues({ 'mods/b/bin/tool': twice }, [{ ...ENTRY, copies: ['mods/b/bin/tool'] }]);
  assert.match(doubled.join('\n'), /copies: mods\/b\/bin\/tool declares f 2 times at top level \(copy f\)/);
  assert.match(namedIssues({}).join('\n'), /mods\/b\/main\.js is missing; fix the path in quality\/copies\.json/);
  assert.match(namedIssues({ 'mods/b/main.js': 'const = ;\n' }).join('\n'), /mods\/b\/main\.js:1 does not parse/);
});

fixture('copyIssues by names: a renamed copy lists its own names, compared under the normalize pairs', () => {
  const files = { 'mods/b/main.js': bare().replace('function f', 'function g') };
  const renamed = { ...ENTRY, copies: [{ path: 'mods/b/main.js', names: ['g', 'k'] }] };
  assert.match(namedIssues(files, [renamed])[0], /mods\/b\/main\.js:1 f differs/);
  assert.deepEqual(namedIssues(files, [{ ...renamed, normalize: [['function g', 'function f']] }]), []);
  assert.match(namedIssues(files, [{ ...renamed, copies: [{ path: 'mods/b/main.js', names: ['g'] }] }])[0],
    /mods\/b\/main\.js lists 1 names for f, the original 2; give one per name, in the same order/);
  assert.match(namedIssues(files).join('\n'), /mods\/b\/main\.js has no top-level declaration f \(copy f\)/);
});

fixture('copyIssues by names: the original among its copies, a file twice in copies, or no names is an issue', () => {
  const files = { 'mods/b/main.js': bare() };
  assert.match(namedIssues(files, [{ ...ENTRY, copies: ['mods/b/main.js', 'mods/a/main.js'] }]).join('\n'),
    /copies: f lists its original mods\/a\/main\.js as a copy; a copy is another file/);
  const twice = [{ ...ENTRY, copies: ['mods/b/main.js', { path: 'mods/b/main.js', names: ['f', 'k'] }] }];
  assert.match(namedIssues(files, twice).join('\n'), /copies: f lists mods\/b\/main\.js 2 times in copies; list each copy once/);
  assert.match(namedIssues(files, [{ ...ENTRY, names: [] }]).join('\n'), /copies: f lists no names; name the copied declarations/);
  assert.match(namedIssues(files, [{ ...ENTRY, names: 'f' }]).join('\n'), /copies: f lists no names/);
});

fixture('copyIssues by names: a declaration claimed by two entries is an issue', () => {
  const files = { 'mods/b/main.js': bare() };
  const other = { id: 'g', original: 'mods/a/main.js', names: ['k'], copies: ['mods/b/main.js'] };
  const claimed = namedIssues(files, [ENTRY, other]);
  assert.match(claimed.join('\n'), /copies: mods\/a\/main\.js k is claimed by f and g; give it to one entry/);
  assert.match(claimed.join('\n'), /copies: mods\/b\/main\.js k is claimed by f and g/);
});

fixture('copyIssues by names: ./ in a path does not hide the original among its copies or a copy listed twice', () => {
  const files = { 'mods/b/main.js': bare() };
  assert.match(namedIssues(files, [{ ...ENTRY, copies: ['mods/b/main.js', './mods/a/main.js'] }]).join('\n'),
    /copies: f lists its original mods\/a\/main\.js as a copy/);
  assert.match(namedIssues(files, [{ ...ENTRY, original: './mods/a/main.js', copies: ['mods/a/main.js'] }]).join('\n'),
    /copies: f lists its original mods\/a\/main\.js as a copy/);
  const twice = [{ ...ENTRY, copies: ['mods/b/main.js', './mods/b/main.js'] }];
  assert.match(namedIssues(files, twice).join('\n'), /copies: f lists mods\/b\/main\.js 2 times in copies/);
  const other = { id: 'g', original: 'mods/a/main.js', names: ['k'], copies: ['./mods/b/main.js'] };
  assert.match(namedIssues(files, [ENTRY, other]).join('\n'), /mods\/b\/main\.js k is claimed by f and g/);
});

const MARK = '//';
const IGNORE = `/* ${'jscpd:ignore-'}`;

fixture('strayMarkers: the ignore text of jscpd is stray anywhere it sits in a scanned file, once per occurrence', () => {
  const shapes = [`${IGNORE}start */`, `x(); ${IGNORE}end */`, `const s = '${IGNORE}start */';`, `${MARK} note ${IGNORE}start */ ${IGNORE}end */`];
  for (const line of shapes) {
    const found = strayMarkers(repo({ 'mods/c/x.js': `${line}\nconst x = 1;\n` }));
    assert.equal(found.length, line.split('jscpd:ignore-').length - 1, line);
    assert.match(found[0], /^copies: mods\/c\/x\.js:1 jscpd:ignore-(start|end) is stray; remove it/);
  }
  assert.equal(strayMarkers(repo({ 'tools/x.mjs': `${IGNORE}start */\n` })).length, 1, 'tools/** is scanned by jscpd too');
  assert.deepEqual(strayMarkers(repo({ 'docs/x.js': `${IGNORE}start */\n` })), [], 'a folder jscpd does not scan');
  assert.deepEqual(strayMarkers(repo({ 'mods/c/x.js': '// JSCPD:IGNORE-START and jscpd:ignore alone\n' })), []);
});

fixture('strayMarkers: a copy-of or end-copy line is stray, a registered FALLBACK needs no marker', () => {
  const found = strayMarkers(repo({ 'mods/c/x.js': `a();\n  ${MARK} copy-of f\nb();\n${MARK} end-copy f\n` }));
  assert.equal(found.length, 2);
  assert.match(found[0], /^copies: mods\/c\/x\.js:2 copy-of f is stray; remove it/);
  assert.match(found[1], /^copies: mods\/c\/x\.js:4 end-copy f is stray/);
  assert.deepEqual(strayMarkers(repo({ 'mods/c/x.js': 'const copyOf = 1;\nconst s = "copy-of f";\n' })), []);
});

test('copies gate: every registered copy is in step with its original, and no marker is stray', () => {
  assert.deepEqual(copyIssues(root), []);
  assert.deepEqual(strayMarkers(root), []);
});

test('copies registry: unique ids; each has an original and at least one copy, every file exists', () => {
  const ids = registry.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const e of registry) {
    assert.ok(e.original && e.copies.length >= 1 && e.note && e.names?.length, `${e.id}: original, copies, names and a note`);
    for (const pair of e.normalize ?? []) assert.ok(Array.isArray(pair) && pair.length === 2, `${e.id}: pairs of [from, to]`);
    for (const listed of [e.original, ...e.copies]) {
      const path = copyPath(listed);
      const text = readFileSync(join(root, path), 'utf8');
      const names = path === originalPath(e) ? e.names : copyNames(e, listed);
      assert.equal(declarationSpans(path, text, names ?? []).length, names?.length, `${e.id} in ${path}`);
    }
  }
});

test('copies registry: covers every copy CLAUDE.md names (signal, glyphLight, led, switchers, level chips, New session, beside)', () => {
  const ids = new Set(registry.map((e) => e.id));
  const named = ['signal-sizes', 'glyph-signal', 'signal', 'agent-glyphs', 'glyph-of', 'icon', 'led', 'view-tabs-look', 'switch-height',
    'no-line', 'view-switch', 'level-chip', 'field-focus', 'button-look', 'beside-launch', 'beside-args', 'beside-steps', 'keep-retry', 'side-str', 'side-address'];
  assert.deepEqual(named.filter((id) => !ids.has(id)), []);
  assert.match(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), /quality\/copies\.json/, 'CLAUDE.md points at the registry');
});
