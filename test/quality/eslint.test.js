import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atBase, renames } from '../../tools/quality/lib/git.mjs';
import { growthIssues, suppressionCounts } from '../../tools/quality/lib/ratchet.mjs';
import { bin } from '../../tools/quality/lib/tools.mjs';
import { binScripts, sourceFiles } from '../../tools/quality/lib/files.mjs';
import { baseGate, enabledRules } from '../../tools/quality/lib/policy.mjs';
import { ESLint } from '../../tools/quality/lib/ast.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

function eslint(args, input) {
  return spawnSync(bin(root, 'eslint'), args, { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function rulesFor(path, source) {
  const run = eslint(['--format', 'json', '--stdin', '--stdin-filename', path], source);
  assert.ok(run.stdout, `eslint printed nothing: ${run.stderr}`);
  return JSON.parse(run.stdout)[0].messages.map((m) => m.ruleId);
}

test('eslint: no new violations, no unused suppressions', () => {
  const run = eslint(['.']);
  if (run.status !== 0) assert.fail(`${run.stdout}${run.stderr}\nfix the code; debt can only shrink`);
});

test('eslint lints every node script under mods/*/bin/, as the size and dup checks see them', () => {
  const run = eslint(['--format', 'json', ...sourceFiles(root).map((f) => f.path.split('/').slice(0, 3).join('/')).filter((dir) => dir.endsWith('/bin'))]);
  const linted = JSON.parse(run.stdout).map((r) => r.filePath.slice(root.length + 1)).sort();
  const sources = sourceFiles(root).map((f) => f.path).filter((path) => /^mods\/[^/]+\/bin\//.test(path)).sort();
  assert.ok(sources.length > 0);
  assert.deepEqual(linted, sources);
  assert.deepEqual([...binScripts(root)].sort(), sources);
});

test('eslint suppressions only shrink against the base (QUALITY_NEW_RULES: only a rule off at the base)', async () => {
  const base = atBase(root, 'eslint-suppressions.json');
  const before = suppressionCounts(base && JSON.parse(base));
  const known = enabledRules((await baseGate(root)).snapshot);
  const issues = growthIssues(before, suppressionCounts(readJson('eslint-suppressions.json')), 'eslint-suppressions', { known, renames: renames(root) });
  assert.deepEqual(issues, []);
});

test('inline eslint comments are ignored', () => {
  const rules = rulesFor('mods/patchbay/lib/inline-probe.js', '/* eslint-disable */\nvar x = 1;\nexport { x };\n');
  assert.ok(rules.includes('no-var'), `expected no-var despite eslint-disable, got ${rules}`);
});

test('no-control-regex: on everywhere but the two files that match the control codes of terminal and agent output (ESC sequences, NUL..US)', () => {
  const source = 'export const esc = /\\x1b\\[/;\n';
  assert.ok(rulesFor('mods/patchbay/lib/control-probe.js', source).includes('no-control-regex'));
  for (const path of ['mods/patchbay-chat/agent.js', 'mods/patchbay-chat/log.js']) {
    assert.ok(!rulesFor(path, source).includes('no-control-regex'), `${path} matches control codes on purpose`);
  }
});

test('layers: lib must not import ui, io, main or the host', () => {
  for (const spec of ['../ui/kit.js', '../io.js', '../main.js', 'herdr', 'gpui-kit', 'gpui-base']) {
    const rules = rulesFor('mods/patchbay/lib/layer-probe.js', `import "${spec}";\n`);
    assert.ok(rules.includes('no-restricted-imports'), `lib importing ${spec} must fail, got ${rules}`);
  }
});

test('layers: ui must not import io or main', () => {
  for (const spec of ['../io.js', '../main.js']) {
    const rules = rulesFor('mods/patchbay/ui/layer-probe.js', `import "${spec}";\n`);
    assert.ok(rules.includes('no-restricted-imports'), `ui importing ${spec} must fail, got ${rules}`);
  }
  assert.deepEqual(rulesFor('mods/patchbay/ui/layer-probe.js', 'import "../lib/tokens.js";\n'), []);
});

test('quality/no-raw-color is on for mod code and bin scripts, off for tests and tools', () => {
  const source = 'const c = "#fff";\nconsole.log(c);\n';
  for (const path of ['mods/patchbay/ui/color-probe.js', 'mods/patchbay-chat/color-probe.js', 'mods/patchbay/bin/patchbay-probe']) {
    assert.ok(rulesFor(path, source).includes('quality/no-raw-color'), `${path} must fail on a raw colour`);
  }
  for (const path of ['mods/patchbay/test/color-probe.test.js', 'tools/preview/color-probe.mjs', 'mods/patchbay/lib/tokens.js']) {
    assert.ok(!rulesFor(path, source).includes('quality/no-raw-color'), `${path} may hold a colour`);
  }
});

fixture('eslint and every other check leave nested worktrees and tool folders alone (.claude, .worktrees, .superpowers)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eslint-nested-'));
  try {
    cpSync(join(root, 'eslint.config.js'), join(dir, 'eslint.config.js'));
    cpSync(join(root, 'tools/quality'), join(dir, 'tools/quality'), { recursive: true });
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    const broken = ['.claude/worktrees/x/mods/a/main.js', '.worktrees/x/mods/a/main.js', '.superpowers/x/probe.js'];
    for (const path of ['mods/a/main.js', ...broken]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), path === 'mods/a/main.js' ? 'export const a = 1;\n' : 'var x = (;\n');
    }
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const run = spawnSync(bin(root, 'eslint'), ['.'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    const listed = sourceFiles(dir).map((f) => f.path);
    assert.ok(listed.includes('mods/a/main.js'));
    for (const path of broken) assert.ok(!listed.includes(path), path);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the Herdr host stubs setTimeout, setInterval, clearTimeout and require to throw (use cx.timer): no-undef in mod code', () => {
  const path = 'mods/patchbay/lib/host-probe.js';
  for (const name of ['setTimeout', 'setInterval', 'clearTimeout', 'require']) {
    assert.ok(rulesFor(path, `${name}(() => 1);\n`).includes('no-undef'), `${name} must be undefined for a mod`);
  }
  for (const name of ['console.log', 'fetch', 'queueMicrotask', 'performance.now']) {
    assert.deepEqual(rulesFor(path, `${name}(() => 1);\n`), [], `${name} is given by the host`);
  }
});

test('eqeqeq: x == null is the one loose comparison, null or undefined on purpose', () => {
  const path = 'mods/patchbay/lib/eq-probe.js';
  assert.deepEqual(rulesFor(path, 'export const f = (x) => x == null || x != null;\n'), []);
  assert.ok(rulesFor(path, 'export const f = (x) => x == 0;\n').includes('eqeqeq'));
});

test('no-empty: an empty catch marks a best-effort step, any other empty block fails', () => {
  const path = 'mods/patchbay/lib/empty-probe.js';
  assert.deepEqual(rulesFor(path, 'export function f(g) { try { g(); } catch {} }\n'), []);
  assert.ok(rulesFor(path, 'export function f(g) { if (g) {} }\n').includes('no-empty'));
});

test('no-unused-vars: a leading _ keeps a position or drops a key on purpose; other unused names fail', () => {
  const path = 'mods/patchbay/lib/unused-probe.js';
  const kept = 'export function f(_cx, b) { const { drop: _, ...rest } = b; const _later = 1; try { return rest; } catch (_e) { return null; } }\n';
  assert.deepEqual(rulesFor(path, kept), []);
  assert.ok(rulesFor(path, 'export function f(b, cx) { const y = 1; return b; }\n').includes('no-unused-vars'));
});

test('no-shadow: an inner cx may shadow the outer, the host hands each callback its own context; other names may not', () => {
  const path = 'mods/patchbay/lib/shadow-probe.js';
  assert.deepEqual(rulesFor(path, 'export const f = (cx) => cx.spawn(async (cx) => cx);\n'), []);
  assert.ok(rulesFor(path, 'export const f = (x) => x.map((x) => x);\n').includes('no-shadow'));
});

test('sonarjs/no-duplicate-string is off in tests, which repeat inputs and expected values on purpose; on in code', () => {
  const source = 'export const a = ["a repeated text", "a repeated text", "a repeated text"];\n';
  assert.ok(rulesFor('mods/patchbay/lib/dup-probe.js', source).includes('sonarjs/no-duplicate-string'));
  assert.deepEqual(rulesFor('mods/patchbay/test/dup-probe.test.js', source), []);
  assert.deepEqual(rulesFor('test/dup-probe.test.js', source), []);
});

test('eslint leaves vendored third-party code alone (never edited here), not the mod code beside it', async () => {
  const linter = new ESLint({ cwd: root });
  assert.equal(await linter.isPathIgnored('mods/patchbay-chat/vendor/pele/probe.js'), true);
  assert.equal(await linter.isPathIgnored('mods/patchbay-chat/probe.js'), false);
});

function binRepo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'eslint-bin-')));
  cpSync(join(root, 'eslint.config.js'), join(dir, 'eslint.config.js'));
  cpSync(join(root, 'tools/quality'), join(dir, 'tools/quality'), { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
  mkdirSync(join(dir, 'mods/a/bin'), { recursive: true });
  writeFileSync(join(dir, 'mods/a/bin/node-tool'), '#!/usr/bin/env node\nvar x = 1;\nconsole.log(x);\n');
  writeFileSync(join(dir, 'mods/a/bin/shell-tool'), '#!/bin/sh\necho "$((1 + 1))"\n');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

const lintedFiles = (dir) => {
  const run = spawnSync(bin(root, 'eslint'), ['--format', 'json', '.'], { cwd: dir, encoding: 'utf8' });
  return JSON.parse(run.stdout).map((r) => r.filePath.slice(dir.length + 1)).filter((path) => path.startsWith('mods/'));
};

fixture('eslint lints an extension-less node script in mods/*/bin/ through ?* (a pattern ending in /* adds no file) and ignores a shell script there', () => {
  const dir = binRepo();
  try {
    assert.deepEqual(lintedFiles(dir), ['mods/a/bin/node-tool']);
    const config = join(dir, 'eslint.config.js');
    writeFileSync(config, readFileSync(config, 'utf8').replace("'mods/*/bin/?*'", "'mods/*/bin/*'"));
    assert.deepEqual(lintedFiles(dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
