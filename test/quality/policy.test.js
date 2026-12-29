import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  baseGate, baseTreeStep, checksPolicyIssues, copiesPolicyIssues, enabledRules, eslintPolicyIssues, eslintSnapshot, fileListIssues,
  jscpdPolicyIssues, policyIssues, scriptListIssues, textDataPolicyIssues,
} from '../../tools/quality/lib/policy.mjs';
import { fixture, pristine, envForIndependentTestRun } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

function quiet(allow, run) {
  const before = process.env.QUALITY_ALLOW;
  const write = process.stderr.write;
  let warned = '';
  process.env.QUALITY_ALLOW = allow;
  process.stderr.write = (chunk) => { warned += chunk; return true; };
  try { return { result: run(), warned }; } finally {
    process.stderr.write = write;
    if (before === undefined) delete process.env.QUALITY_ALLOW; else process.env.QUALITY_ALLOW = before;
  }
}

const resolvedConfigSnapshot = (rules, extra = {}) => ({
  ignored: false, rules, linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 2 }, globals: ['console'], ...extra,
});

fixture('eslint policy: a rule may not go off, drop in severity or vanish; a threshold may not rise', () => {
  const base = new Map([['mods/a.js', resolvedConfigSnapshot({ complexity: [2, 15], 'max-depth': [2, { max: 4 }], eqeqeq: [2, 'always'], 'no-var': [2] })]]);
  assert.deepEqual(eslintPolicyIssues(base, base), []);
  const tighter = new Map([['mods/a.js', resolvedConfigSnapshot({ complexity: [2, 10], 'max-depth': [2, { max: 3 }], eqeqeq: [2, 'always'], 'no-var': [2] })]]);
  assert.deepEqual(eslintPolicyIssues(base, tighter), []);
  const looser = new Map([['mods/a.js', resolvedConfigSnapshot({ complexity: [2, 20], 'max-depth': [1, { max: 4 }], eqeqeq: [2, 'smart'] })]]);
  const issues = eslintPolicyIssues(base, looser).join('\n');
  assert.match(issues, /complexity.*threshold 15 -> 20.*mods\/a\.js/);
  assert.match(issues, /max-depth.*severity 2 -> 1/);
  assert.match(issues, /eqeqeq.*options changed/);
  assert.match(issues, /no-var.*severity 2 -> 0/);
});

fixture('eslint policy: a newly ignored file, other linterOptions or a new global is loosening', () => {
  const base = new Map([['mods/a.js', resolvedConfigSnapshot({})], ['mods/b.js', resolvedConfigSnapshot({})]]);
  const head = new Map([
    ['mods/a.js', resolvedConfigSnapshot({}, { ignored: true })],
    ['mods/b.js', resolvedConfigSnapshot({}, { linterOptions: { noInlineConfig: false }, globals: ['console', 'setTimeout'] })],
  ]);
  const issues = eslintPolicyIssues(base, head).join('\n');
  assert.match(issues, /mods\/a\.js is ignored/);
  assert.match(issues, /linterOptions/);
  assert.match(issues, /global setTimeout/);
});

fixture('eslint policy: QUALITY_ALLOW names what may loosen, loudly', () => {
  const base = new Map([['mods/a.js', resolvedConfigSnapshot({ complexity: [2, 15] })]]);
  const head = new Map([['mods/a.js', resolvedConfigSnapshot({ complexity: [2, 20] })]]);
  const { result, warned } = quiet('complexity', () => eslintPolicyIssues(base, head));
  assert.deepEqual(result, []);
  assert.match(warned, /QUALITY_ALLOW.*complexity/);
});

fixture('jscpd policy: minTokens may only go down (dropping it is loosening), paths only grow, ignores only shrink, nothing else changes', () => {
  const base = { minTokens: 50, format: ['javascript'], path: ['mods', 'tools'], ignore: ['**/test/**'], reporters: ['json'] };
  assert.deepEqual(jscpdPolicyIssues(base, base), []);
  assert.deepEqual(jscpdPolicyIssues(base, { ...base, minTokens: 40, path: ['mods', 'tools', 'scripts'], ignore: [] }), []);
  const issues = jscpdPolicyIssues(base, { ...base, minTokens: 60, path: ['mods'], ignore: ['**/test/**', 'mods/x/**'], maxLines: 10 }).join('\n');
  assert.match(issues, /minTokens 50 -> 60/);
  assert.match(issues, /path.*tools/);
  assert.match(issues, /ignore.*mods\/x/);
  assert.match(issues, /maxLines/);
  assert.deepEqual(quiet('.jscpd.json', () => jscpdPolicyIssues(base, { ...base, minTokens: 60 })).result, []);
  const { minTokens: _, ...dropped } = base;
  assert.match(jscpdPolicyIssues(base, dropped).join('\n'), /minTokens 50 -> undefined/);
  assert.deepEqual(jscpdPolicyIssues(null, base), []);
});

fixture('eslint policy: a threshold is a number option, { max } or { threshold } (sonarjs/no-duplicate-string); its other options stay', () => {
  const base = new Map([['mods/a.js', resolvedConfigSnapshot({ 'sonarjs/no-duplicate-string': [2, { threshold: 3, ignoreStrings: 'x' }] })]]);
  const rule = (options) => new Map([['mods/a.js', resolvedConfigSnapshot({ 'sonarjs/no-duplicate-string': [2, options] })]]);
  assert.deepEqual(eslintPolicyIssues(base, rule({ threshold: 2, ignoreStrings: 'x' })), []);
  assert.match(eslintPolicyIssues(base, rule({ threshold: 5, ignoreStrings: 'x' })).join('\n'), /threshold 3 -> 5/);
  assert.match(eslintPolicyIssues(base, rule({ threshold: 2, ignoreStrings: 'y' })).join('\n'), /options changed/);
});

fixture('text-data and copies normalize: a new entry or pair vs the base needs QUALITY_ALLOW', () => {
  assert.deepEqual(textDataPolicyIssues({ 'a.js': 'r' }, { 'a.js': 'other words' }), []);
  assert.match(textDataPolicyIssues({ 'a.js': 'r' }, { 'a.js': 'r', 'b.js': 'r' })[0], /b\.js.*new.*QUALITY_ALLOW=b\.js/);
  assert.deepEqual(quiet('b.js', () => textDataPolicyIssues({}, { 'b.js': 'r' })).result, []);
  const base = [{ id: 'x', normalize: [['a', 'b']] }];
  assert.deepEqual(copiesPolicyIssues(base, [{ id: 'x', normalize: [['a', 'b']] }, { id: 'y' }]), []);
  assert.match(copiesPolicyIssues(base, [{ id: 'x', normalize: [['a', 'b'], ['c', 'd']] }])[0], /x.*normalize.*c.*QUALITY_ALLOW=x/);
  assert.match(copiesPolicyIssues(base, [{ id: 'z', normalize: [['e', 'f']] }])[0], /z/);
  assert.deepEqual(quiet('x', () => copiesPolicyIssues(base, [{ id: 'x', normalize: [['c', 'd']] }])).result, []);
  assert.deepEqual(textDataPolicyIssues(null, { 'b.js': 'r' }), []);
});

fixture('file list policy: a file the base checks may not drop out or become a looser kind (exempt < test < code)', () => {
  const base = [{ path: 'a.js', kind: 'code' }, { path: 'b.js', kind: 'test' }, { path: 'c.js', kind: 'test' }];
  assert.deepEqual(fileListIssues(base, [...base, { path: 'd.js', kind: 'code' }]), []);
  assert.deepEqual(fileListIssues(base, [{ path: 'a.js', kind: 'code' }, { path: 'b.js', kind: 'code' }, { path: 'c.js', kind: 'test' }]), []);
  const issues = fileListIssues(base, [{ path: 'a.js', kind: 'exempt' }, { path: 'c.js', kind: 'test' }]).join('\n');
  assert.match(issues, /a\.js is exempt, at the base code/);
  assert.match(issues, /b\.js is no longer checked/);
  assert.deepEqual(fileListIssues(null, []), []);
});

fixture('checks policy: a check the base runs may not vanish, a strict one may not lose strict; a new check or a new strict is a tightening', () => {
  const base = [{ id: 'a', strict: true }, { id: 'b', strict: false }];
  assert.deepEqual(checksPolicyIssues(base, base), []);
  assert.deepEqual(checksPolicyIssues(base, [{ id: 'a', strict: true }, { id: 'b', strict: true }, { id: 'c', strict: true }]), []);
  assert.match(checksPolicyIssues(base, [{ id: 'b', strict: false }]).join('\n'), /check:a is no longer run, at the base it is.*QUALITY_ALLOW=check:a/);
  assert.match(checksPolicyIssues(base, [{ id: 'a', strict: false }, { id: 'b', strict: false }]).join('\n'), /check:a is no longer strict.*QUALITY_ALLOW=check:a/);
  assert.match(checksPolicyIssues(base, [{ id: 'a', strict: true }]).join('\n'), /check:b is no longer run/);
  const { result, warned } = quiet('check:a', () => checksPolicyIssues(base, [{ id: 'b', strict: false }]));
  assert.deepEqual(result, []);
  assert.match(warned, /WARNING.*check:a is no longer run.*QUALITY_ALLOW=check:a/);
  assert.deepEqual(checksPolicyIssues(null, []), []);
});

fixture('script list policy: a script the base reads for comments may not drop out or change language', () => {
  const base = [{ path: 'a.py', lang: 'python' }, { path: 'b.sh', lang: 'shell' }];
  assert.deepEqual(scriptListIssues(base, [...base, { path: 'c.html', lang: 'html' }]), []);
  const issues = scriptListIssues(base, [{ path: 'a.py', lang: 'shell' }]).join('\n');
  assert.match(issues, /a\.py is read as shell, at the base python/);
  assert.match(issues, /b\.sh is no longer read for comments, at the base it is/);
  assert.deepEqual(quiet('b.sh', () => scriptListIssues(base, [{ path: 'a.py', lang: 'python' }])).result, []);
  assert.deepEqual(scriptListIssues(null, []), []);
});

function repoWithBaseCommit(prepare = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  for (const path of ['eslint.config.js', '.jscpd.json', 'tools/quality']) cpSync(join(root, path), join(dir, path), { recursive: true });
  mkdirSync(join(dir, 'mods/a'), { recursive: true });
  writeFileSync(join(dir, 'mods/a/main.js'), 'export const a = 1;\n');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
  prepare(dir);
  git('init', '-q', '-b', 'main');
  git('-c', 'user.email=q@example.com', '-c', 'user.name=q', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'empty');
  git('add', '.');
  git('-c', 'user.email=q@example.com', '-c', 'user.name=q', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'topic');
  return dir;
}

async function loosenedCaught() {
  const dir = repoWithBaseCommit();
  try {
    writeFileSync(join(dir, 'mods/a/fresh.js'), 'export const f = 1;\n');
    assert.deepEqual(await policyIssues(dir), []);
    const known = enabledRules((await baseGate(dir)).snapshot);
    assert.ok(known.has('complexity') && known.has('quality/no-raw-color'));
    assert.ok(!known.has('no-magic-numbers'));
    const config = join(dir, 'eslint.config.js');
    writeFileSync(config, readFileSync(config, 'utf8').replace("complexity: ['error', 15]", "complexity: ['error', 30]"));
    const jscpd = join(dir, '.jscpd.json');
    writeFileSync(jscpd, readFileSync(jscpd, 'utf8').replace('"minTokens": 50', '"minTokens": 80'));
    const issues = (await policyIssues(dir)).join('\n');
    assert.match(issues, /complexity.*15 -> 30.*mods\/a\/main\.js/);
    assert.match(issues, /minTokens 50 -> 80/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

fixture('policy against the base: a loosened eslint.config.js or .jscpd.json in the working tree fails, and an untracked working-tree file has the base config resolved for it too', loosenedCaught);

test('a fixture test ignores the run\'s QUALITY_* and GIT_* (they name this checkout, not the fixture)', async () => {
  const hostile = { QUALITY_ALLOW: 'complexity,.jscpd.json', QUALITY_BASE_REF: 'no-such-ref', GIT_DIR: '/nonexistent/.git' };
  const before = Object.fromEntries(Object.keys(hostile).map((name) => [name, process.env[name]]));
  Object.assign(process.env, hostile);
  try {
    await pristine(loosenedCaught);
    assert.deepEqual(Object.fromEntries(Object.keys(hostile).map((name) => [name, process.env[name]])), hostile);
  } finally {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});

test('the temp-repo and unit test files pass under a hostile run\'s QUALITY_* and GIT_* (each case is a kit fixture)', () => {
  const hostile = { QUALITY_ALLOW: 'complexity', QUALITY_BASE_REF: 'no-such-ref', QUALITY_NEW_RULES: 'complexity', GIT_DIR: '/nonexistent/.git' };
  const env = envForIndependentTestRun();
  const files = ['shrink.test.js', 'ratchet.test.js'].map((file) => join(root, 'test/quality', file));
  const run = spawnSync(process.execPath, ['--test', ...files], { cwd: root, env: { ...env, ...hostile }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

fixture('policy against the base: a file or script the base\'s files.mjs checks and this one drops (EXCLUDED grown) fails', async () => {
  const dir = repoWithBaseCommit((at) => {
    const files = join(at, 'tools/quality/lib/files.mjs');
    writeFileSync(files, readFileSync(files, 'utf8').replace(", '.superpowers']", ']'));
    mkdirSync(join(at, '.superpowers'));
    writeFileSync(join(at, '.superpowers/kept.js'), 'export const k = 1;\n');
    writeFileSync(join(at, '.superpowers/kept.py'), 'k = 1\n');
  });
  try {
    const issues = (await policyIssues(dir)).join('\n');
    assert.match(issues, /\.superpowers\/kept\.js is no longer checked/);
    assert.match(issues, /\.superpowers\/kept\.py is no longer read for comments/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('policy against the base: a check the base\'s CHECKS runs and this tree drops, or un-stricts, fails', async () => {
  const dir = repoWithBaseCommit();
  try {
    const index = join(dir, 'tools/quality/checks/index.mjs');
    const text = readFileSync(index, 'utf8');
    const dropped = text.split('\n').filter((line) => !line.includes("id: 'no-comment'")).join('\n')
      .replace("{ id: 't-key', collect: tKeyCollect, strict: true }", "{ id: 't-key', collect: tKeyCollect }");
    assert.notEqual(dropped, text, 'the fixture did not change CHECKS');
    writeFileSync(index, dropped);
    const issues = (await policyIssues(dir)).join('\n');
    assert.match(issues, /check:no-comment is no longer run, at the base it is/);
    assert.match(issues, /check:t-key is no longer strict/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('policy gate: the gate config is not looser than at the base', async () => {
  assert.deepEqual(await policyIssues(root), []);
});

test('pins: thresholds, inline config off, size limits, jscpd config, whatever the base says (a branch whose base has no gate yet has nothing to compare with)', async () => {
  const files = await eslintSnapshot(root, ['mods/patchbay/ui/kit.js', 'tools/quality/lib/files.mjs', 'mods/patchbay/test/kit.test.js']);
  for (const path of ['mods/patchbay/ui/kit.js', 'tools/quality/lib/files.mjs']) {
    const { rules, linterOptions } = files.get(path);
    assert.deepEqual(linterOptions, { noInlineConfig: true, reportUnusedDisableDirectives: 2 }, path);
    assert.deepEqual(rules['max-lines'], [2, { max: 300 }], path);
    assert.equal(rules['max-lines-per-function'][1].max, 60, path);
    assert.equal(rules['max-lines-per-function'][1].skipBlankLines, true, path);
    assert.deepEqual(rules.complexity, [2, 15], path);
    assert.deepEqual(rules['max-depth'], [2, 4], path);
    assert.deepEqual(rules['max-params'], [2, 5], path);
    assert.deepEqual(rules['max-statements'], [2, 25], path);
    assert.deepEqual(rules['max-nested-callbacks'], [2, 3], path);
    assert.deepEqual(rules['sonarjs/cognitive-complexity'], [2, 15], path);
    assert.equal(rules['sonarjs/no-duplicate-string'][1].threshold, 3, path);
  }
  assert.deepEqual(files.get('mods/patchbay/test/kit.test.js').rules['max-lines'], [2, { max: 600 }]);
  assert.deepEqual(readJson('.jscpd.json'), {
    minTokens: 50, format: ['javascript'], path: ['mods', 'tools'],
    ignore: ['**/test/**', '**/fixtures/**', '**/locales/**', '**/*.d.ts'], reporters: ['json'],
  });
});

test('a failing step of building the base tree names its command, the base commit and the child\'s stderr, so a flake says what failed', () => {
  const failing = ['-c', 'echo "fatal: not a tree object" >&2; exit 3'];
  assert.throws(() => baseTreeStep('sh', failing, {}, 'c0ffee'),
    (error) => /quality: sh -c .* failed for the base c0ffee/.test(error.message) && /fatal: not a tree object/.test(error.message));
  assert.equal(String(baseTreeStep('sh', ['-c', 'printf ok'], {}, 'c0ffee')), 'ok');
});
