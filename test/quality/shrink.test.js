import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHRINK = join(root, 'tools/quality/debt-shrink.mjs');
const distinctLinesTagged = (n, tag) => Array.from({ length: n }, (_, i) => `export const ${tag}${i} = ${i * 7} + '${tag}';\n`).join('');

function gitRepoWithToolsLinked(files) {
  const dir = mkdtempSync(join(tmpdir(), 'shrink-'));
  mkdirSync(join(dir, 'node_modules'), { recursive: true });
  symlinkSync(join(root, 'node_modules/.bin'), join(dir, 'node_modules/.bin'));
  const all = {
    'eslint.config.mjs': 'export default [{}];\n', 'eslint-suppressions.json': '{}\n',
    'mods/patchbay/lib/locales/en.js': 'export default {};\n', ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  return dir;
}

const debtOf = (dir) => JSON.parse(readFileSync(join(dir, 'quality/debt.json'), 'utf8'));
const shrink = (dir, ...args) => spawnSync(process.execPath, [SHRINK, '--root', dir, ...args], { encoding: 'utf8' });

const FILES = {
  'mods/x/loose.js': distinctLinesTagged(310, 'loose'),
  'mods/x/tight.js': distinctLinesTagged(320, 'tight'),
  'mods/x/new.js': distinctLinesTagged(305, 'fresh'),
};
const DEBT = {
  files: { 'mods/x/loose.js': 400, 'mods/x/tight.js': 315, 'mods/x/gone.js': 350 },
  duplication: { lines: 50 },
  findings: { 'mods/x/gone.js': { 'agent-kind-branch': 2 } },
};

fixture('debt:shrink lowers a loose ceiling to the fact, never raises a tight one, drops gone entries', () => {
  const dir = gitRepoWithToolsLinked({ ...FILES, 'quality/debt.json': JSON.stringify(DEBT) });
  try {
    const run = shrink(dir);
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    const debt = debtOf(dir);
    assert.deepEqual(debt.files, { 'mods/x/loose.js': 310, 'mods/x/tight.js': 315 });
    assert.deepEqual(debt.duplication, { lines: 0 });
    assert.deepEqual(debt.findings, {});
    assert.match(run.stderr, /mods\/x\/tight\.js.*320.*315/);
    assert.match(run.stderr, /mods\/x\/new\.js.*305/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink with nothing over its ceiling exits 0 and leaves an exact debt as it is, in a checkout with no base commit to find moves against', () => {
  const exact = { files: { 'mods/x/loose.js': 310 }, duplication: { lines: 0 }, findings: {} };
  const text = `${JSON.stringify(exact, null, 2)}\n`;
  const dir = gitRepoWithToolsLinked({ 'mods/x/loose.js': distinctLinesTagged(310, 'loose'), 'quality/debt.json': text });
  try {
    const run = shrink(dir);
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.equal(readFileSync(join(dir, 'quality/debt.json'), 'utf8'), text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink --init fills only what has no ceiling yet; it never raises one', () => {
  const dir = gitRepoWithToolsLinked({ ...FILES, 'quality/debt.json': JSON.stringify(DEBT) });
  try {
    const run = shrink(dir, '--init');
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.deepEqual(debtOf(dir).files, { 'mods/x/loose.js': 310, 'mods/x/tight.js': 315, 'mods/x/new.js': 305 });
    assert.match(run.stderr, /mods\/x\/tight\.js.*320.*315/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink never writes debt for a strict check, not even with --init', () => {
  const dir = gitRepoWithToolsLinked({ 'mods/a/main.js': 'import "../b/x.js";\nexport const s = "Привет";\n',
    'quality/debt.json': JSON.stringify({ files: {}, duplication: { lines: 0 }, findings: {} }) });
  try {
    const run = shrink(dir, '--init');
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.deepEqual(debtOf(dir).findings, {});
    assert.match(run.stderr, /mods\/a\/main\.js.*cross-mod-import.*strict/);
    assert.match(run.stderr, /mods\/a\/main\.js.*cyrillic-literal.*strict/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink prunes unused eslint suppressions', () => {
  const unused = { 'mods/x/loose.js': { 'no-var': { count: 1 } } };
  const dir = gitRepoWithToolsLinked({ 'mods/x/loose.js': distinctLinesTagged(310, 'loose'), 'eslint-suppressions.json': JSON.stringify(unused),
    'quality/debt.json': JSON.stringify({ files: { 'mods/x/loose.js': 310 }, duplication: { lines: 0 }, findings: {} }) });
  try {
    const run = shrink(dir);
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'eslint-suppressions.json'), 'utf8')), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink moves the entries of a file moved with git mv (debt.json and eslint-suppressions.json)', () => {
  const debt = { files: { 'mods/x/old.js': 311 }, duplication: { lines: 0 }, findings: {} };
  const dir = gitRepoWithToolsLinked({ 'mods/x/old.js': `${distinctLinesTagged(310, 'loose')}export var v = 1;\n`, 'quality/debt.json': JSON.stringify(debt),
    'eslint.config.mjs': 'export default [{ rules: { "no-var": "error" } }];\n',
    'eslint-suppressions.json': JSON.stringify({ 'mods/x/old.js': { 'no-var': { count: 1 } } }) });
  const git = (...args) => execFileSync('git', ['-c', 'user.email=q@example.com', '-c', 'user.name=q', '-c', 'commit.gpgsign=false', ...args], { cwd: dir });
  try {
    git('checkout', '-q', '-b', 'main');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'topic');
    git('mv', 'mods/x/old.js', 'mods/x/new.js');
    const run = shrink(dir);
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.deepEqual(debtOf(dir).files, { 'mods/x/new.js': 311 });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'eslint-suppressions.json'), 'utf8')), { 'mods/x/new.js': { 'no-var': { count: 1 } } });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink: a strict check over an old findings ceiling keeps no entry and says strict', () => {
  const chat = 'export const f = (k) => [k === "claude", k === "codex", k === "opencode"];\n';
  const dir = gitRepoWithToolsLinked({ 'mods/patchbay-chat/main.js': chat,
    'quality/debt.json': JSON.stringify({ files: {}, duplication: { lines: 0 }, findings: { 'mods/patchbay-chat/main.js': { 'agent-kind-branch': 1 } } }) });
  try {
    const run = shrink(dir);
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.deepEqual(debtOf(dir).findings, {});
    assert.match(run.stderr, /agent-kind-branch.*strict/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

fixture('debt:shrink: a comment is a strict finding, so an old no-comment ceiling is dropped and --init writes none', () => {
  const commented = 'export const a = 1; // a note\n';
  const old = { files: {}, duplication: { lines: 0 }, findings: { 'mods/a/main.js': { 'no-comment': 1 } } };
  for (const args of [[], ['--init']]) {
    const dir = gitRepoWithToolsLinked({ 'mods/a/main.js': commented, 'quality/debt.json': JSON.stringify(old) });
    try {
      const run = shrink(dir, ...args);
      assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
      assert.deepEqual(debtOf(dir).findings, {});
      assert.match(run.stderr, /mods\/a\/main\.js \/ no-comment at line 1 is a strict check/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

fixture('debt:shrink keeps a duplication ceiling that the fact is over, and says so', () => {
  const body = distinctLinesTagged(40, 'same');
  const dir = gitRepoWithToolsLinked({ 'mods/a/x.js': body, 'mods/b/y.js': body,
    'quality/debt.json': JSON.stringify({ files: {}, duplication: { lines: 5 }, findings: {} }) });
  try {
    const run = shrink(dir);
    assert.equal(run.status, 1, `${run.stdout}${run.stderr}`);
    assert.deepEqual(debtOf(dir).duplication, { lines: 5 });
    assert.match(run.stderr, /duplication: \d+ duplicated lines > ceiling 5/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
