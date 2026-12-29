import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseRef, atBase, renames } from '../../tools/quality/lib/git.mjs';
import { bin } from '../../tools/quality/lib/tools.mjs';
import { binOthers, binScripts, sourceFiles } from '../../tools/quality/lib/files.mjs';
import { fixture, envForIndependentTestRun } from './kit.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'pb-quality-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'q@example.com');
  git(dir, 'config', 'user.name', 'q');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'old.js'), 'export const old = 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'checkout', '-q', '-b', 'topic');
  return dir;
}

function withBaseRef(value, run) {
  const before = process.env.QUALITY_BASE_REF;
  if (value === undefined) delete process.env.QUALITY_BASE_REF; else process.env.QUALITY_BASE_REF = value;
  try { return run(); } finally {
    if (before === undefined) delete process.env.QUALITY_BASE_REF; else process.env.QUALITY_BASE_REF = before;
  }
}

fixture('atBase sees the base content and null for a new file', () => {
  const dir = repo();
  try {
    writeFileSync(join(dir, 'old.js'), 'export const old = 2;\n');
    writeFileSync(join(dir, 'new.js'), 'export const n = 1;\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'topic');
    withBaseRef(undefined, () => {
      assert.match(baseRef(dir), /^[0-9a-f]{40}$/);
      assert.equal(atBase(dir, 'old.js'), 'export const old = 1;\n');
      assert.equal(atBase(dir, 'new.js'), null);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('renames: a file moved with git mv since the base, new path -> old path', () => {
  const dir = repo();
  try {
    git(dir, 'mv', 'old.js', 'moved.js');
    writeFileSync(join(dir, 'other.js'), 'export const other = 1;\n');
    withBaseRef('main', () => assert.deepEqual(renames(dir), new Map([['moved.js', 'old.js']])));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('baseRef without a findable base asks for QUALITY_BASE_REF', () => {
  const dir = repo();
  try {
    withBaseRef('nope', () => assert.throws(() => baseRef(dir), /set QUALITY_BASE_REF/));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('bin without node_modules asks for npm ci', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-quality-bin-'));
  try { assert.throws(() => bin(dir, 'eslint'), /run npm ci/); } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('sourceFiles classifies tracked js, mjs and extensionless node scripts', () => {
  const dir = repo();
  try {
    for (const d of ['mods/m/bin', 'mods/m/test/fixtures', 'mods/patchbay/lib/locales', 'test', 'tools']) mkdirSync(join(dir, d), { recursive: true });
    const files = {
      'mods/m/main.js': 'x\n', 'mods/m/test/a.test.js': 'x\n', 'mods/m/test/fixtures/f.js': 'x\n',
      'mods/patchbay/lib/locales/ru.js': 'x\n', 'test/b.test.js': 'x\n', 'tools/t.mjs': 'x\n',
      'mods/m/bin/tool': '#!/usr/bin/env node\nx\n', 'mods/m/bin/sh-tool': '#!/bin/sh\nx\n', 'README.md': 'x\n',
    };
    for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
    git(dir, 'add', '.');
    const kinds = Object.fromEntries(sourceFiles(dir).map((f) => [f.path, f.kind]));
    assert.deepEqual(kinds, {
      'old.js': 'code', 'mods/m/main.js': 'code', 'mods/m/test/a.test.js': 'test',
      'mods/m/test/fixtures/f.js': 'exempt', 'mods/patchbay/lib/locales/ru.js': 'exempt',
      'test/b.test.js': 'test', 'tools/t.mjs': 'code', 'mods/m/bin/tool': 'code',
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('sourceFiles sees an untracked, not-ignored file (edit, npm test, then git add); not an ignored or deleted one', () => {
  const dir = repo();
  try {
    mkdirSync(join(dir, 'mods/m'), { recursive: true });
    writeFileSync(join(dir, '.gitignore'), 'build/\n');
    mkdirSync(join(dir, 'build'));
    writeFileSync(join(dir, 'build/out.js'), 'x\n');
    writeFileSync(join(dir, 'mods/m/fresh.js'), 'x\n');
    writeFileSync(join(dir, 'mods/m/gone.js'), 'x\n');
    git(dir, 'add', 'mods/m/gone.js');
    rmSync(join(dir, 'mods/m/gone.js'));
    assert.deepEqual(sourceFiles(dir).map((f) => f.path).sort(), ['mods/m/fresh.js', 'old.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('sourceFiles: a nested repository (git ls-files shows it as dir/) is no source file, nor are its files', () => {
  const dir = repo();
  try {
    mkdirSync(join(dir, 'mods/nested'), { recursive: true });
    git(join(dir, 'mods/nested'), 'init', '-q');
    writeFileSync(join(dir, 'mods/nested/a.js'), 'x\n');
    writeFileSync(join(dir, 'mods/fresh.js'), 'x\n');
    assert.match(git(dir, 'ls-files', '--others', '--exclude-standard'), /^mods\/nested\/$/m);
    assert.deepEqual(sourceFiles(dir).map((f) => f.path).sort(), ['mods/fresh.js', 'old.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('binScripts: every node script in a mod\'s bin/, whatever its name, tracked or not, a link to one too; no shell script, no folder (nor a link to one)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-quality-bin-'));
  try {
    for (const d of ['mods/a/bin/sub', 'mods/b/bin', 'mods/c']) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, 'mods/a/bin/patchbay-x'), '#!/usr/bin/env node\n');
    writeFileSync(join(dir, 'mods/a/bin/helper'), '#!/usr/local/bin/node\n');
    writeFileSync(join(dir, 'mods/a/bin/run.sh'), '#!/bin/sh\n');
    writeFileSync(join(dir, 'mods/b/bin/shell'), '#!/bin/bash\n');
    writeFileSync(join(dir, 'mods/b/bin/tool.js'), '#!/usr/bin/env node\n');
    symlinkSync(join(dir, 'mods/c'), join(dir, 'mods/b/bin/linked-dir'));
    symlinkSync(join(dir, 'mods/a/bin/patchbay-x'), join(dir, 'mods/b/bin/linked-tool'));
    assert.deepEqual(binScripts(dir), ['mods/a/bin/helper', 'mods/a/bin/patchbay-x', 'mods/b/bin/linked-tool']);
    assert.deepEqual(binOthers(dir), ['mods/a/bin/run.sh', 'mods/b/bin/shell']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('every quality test file without node_modules says run npm ci, none dies on ERR_MODULE_NOT_FOUND', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const dir = mkdtempSync(join(tmpdir(), 'pb-quality-bare-'));
  try {
    for (const path of ['test/quality', 'tools/quality', 'mods', 'eslint.config.js', '.jscpd.json', 'quality']) cpSync(join(root, path), join(dir, path), { recursive: true });
    for (const file of ['no-raw-color.test.js', 'policy.test.js', 'arch.test.js']) {
      const env = envForIndependentTestRun();
      const run = spawnSync(process.execPath, ['--test', join(dir, 'test/quality', file)], { cwd: dir, env, encoding: 'utf8' });
      assert.notEqual(run.status, 0, file);
      assert.match(run.stdout + run.stderr, /run npm ci/, file);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLAUDE.md\'s Quality gate section names every switch the gate reads and what it admits', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const text = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
  const section = text.slice(text.indexOf('## Quality gate'));
  for (const word of ['QUALITY_BASE_REF', 'QUALITY_NEW_RULES', 'QUALITY_ALLOW', 'untracked', 'git mv', 'debt:shrink', '--init',
    'cross-mod-import', 't-key', 'cyrillic-literal', 'QUALITY_BASE_REF=HEAD']) {
    assert.ok(section.includes(word), `the Quality gate section says nothing about ${word}`);
  }
});
