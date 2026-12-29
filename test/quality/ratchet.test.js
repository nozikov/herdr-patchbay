import assert from 'node:assert/strict';
import { ceilingIssues, growthIssues, findingIssues, suppressionCounts } from '../../tools/quality/lib/ratchet.mjs';
import { fixture } from './kit.mjs';

function withEnv(value, run) {
  const before = process.env.QUALITY_NEW_RULES;
  process.env.QUALITY_NEW_RULES = value;
  try { return run(); } finally {
    if (before === undefined) delete process.env.QUALITY_NEW_RULES;
    else process.env.QUALITY_NEW_RULES = before;
  }
}

fixture('ceiling: growth, loose ceiling, stale entry', () => {
  assert.deepEqual(ceilingIssues({ 'a.js': 10 }, { 'a.js': 10 }, 'lines'), []);
  assert.match(ceilingIssues({ 'a.js': 10 }, { 'a.js': 11 }, 'lines')[0], /a\.js.*11.*10/);
  assert.match(ceilingIssues({ 'a.js': 10 }, { 'a.js': 8 }, 'lines')[0], /lower the ceiling to 8/);
  assert.match(ceilingIssues({ 'gone.js': 10 }, {}, 'lines')[0], /gone\.js.*remove the entry/);
});

fixture('ceiling: a key without a ceiling is left to the caller', () => {
  assert.deepEqual(ceilingIssues({}, { 'new.js': 5 }, 'lines'), []);
});

fixture('growth against base: new key or bigger number fails, smaller passes, no base passes', () => {
  assert.deepEqual(growthIssues({ f: { r: 3 } }, { f: { r: 2 } }, 'eslint'), []);
  assert.equal(growthIssues({ f: { r: 3 } }, { f: { r: 4 } }, 'eslint').length, 1);
  assert.equal(growthIssues({ f: { r: 3 } }, { f: { r: 3 }, g: { r: 1 } }, 'eslint').length, 1);
  assert.deepEqual(growthIssues(null, { g: { r: 9 } }, 'eslint'), []);
  assert.match(growthIssues({ f: { r: 3 } }, { f: { r: 4 } }, 'eslint')[0], /f \/ r.*debt can only shrink/);
});

function quietly(run) {
  const originalError = process.stderr.write;
  let warned = '';
  process.stderr.write = (chunk) => { warned += chunk; return true; };
  try { return { result: run(), warned }; } finally { process.stderr.write = originalError; }
}

fixture("QUALITY_NEW_RULES lets a named rule's new entries through when the base does not have the rule", () => {
  const base = { f: { old: 1 } };
  const current = { f: { old: 1, fresh: 2 }, g: { fresh: 1 } };
  const known = new Set(['old']);
  assert.equal(growthIssues(base, current, 'eslint', { known }).length, 2);
  const { result, warned } = quietly(() => withEnv('fresh', () => growthIssues(base, current, 'eslint', { known })));
  assert.deepEqual(result, []);
  assert.match(warned, /fresh/);
  assert.equal(withEnv('other', () => growthIssues(base, current, 'eslint', { known })).length, 2);
});

fixture('QUALITY_NEW_RULES never lets through a rule the base has (even with no debt), a growth of an old entry, sizes or duplication', () => {
  const base = { f: { old: 1 } };
  const known = new Set(['old', 'no-var']);
  const grown = { f: { old: 2, 'no-var': 3 }, g: { old: 1 } };
  const issues = withEnv('old,no-var', () => growthIssues(base, grown, 'eslint-suppressions', { known }));
  assert.equal(issues.length, 3, issues.join('\n'));
  assert.match(issues.join('\n'), /QUALITY_NEW_RULES only/);
  const namesThatDoNothingHere = 'lines,mods/patchbay/main.js,fresh';
  assert.equal(withEnv(namesThatDoNothingHere, () => growthIssues({ lines: 49 }, { lines: 90 }, 'duplication')).length, 1);
  assert.equal(withEnv(namesThatDoNothingHere, () => growthIssues({ 'mods/patchbay/main.js': 3232 }, { 'mods/patchbay/main.js': 4000 }, 'file-size')).length, 1);
  assert.equal(withEnv(namesThatDoNothingHere, () => growthIssues({}, { 'mods/x.js': { fresh: 1 } }, 'findings')).length, 1);
});

fixture('growth: a file moved with git mv keeps its base value under the new path, no more', () => {
  const moved = new Map([['new.js', 'old.js']]);
  assert.deepEqual(growthIssues({ 'old.js': 400 }, { 'new.js': 400 }, 'file-size', { renames: moved }), []);
  assert.deepEqual(growthIssues({ 'old.js': { r: 3 } }, { 'new.js': { r: 2 } }, 'findings', { renames: moved }), []);
  assert.match(growthIssues({ 'old.js': 400 }, { 'new.js': 401 }, 'file-size', { renames: moved })[0], /new\.js is 401 \(was 400\)/);
  assert.equal(growthIssues({ 'old.js': 400 }, { 'new.js': 400 }, 'file-size').length, 1);
});

fixture('findings over the ceiling are printed with file:line and the fix', () => {
  const findings = [
    { file: 'a.js', line: 3, check: 'rule', message: 'bad', fix: 'do this' },
    { file: 'a.js', line: 9, check: 'rule', message: 'bad', fix: 'do this' },
  ];
  assert.deepEqual(findingIssues(findings, { 'a.js': { rule: 2 } }), []);
  const originalError = console.error;
  const lines = [];
  console.error = (text) => lines.push(text);
  let issues;
  try { issues = findingIssues(findings, { 'a.js': { rule: 1 } }); } finally { console.error = originalError; }
  assert.equal(issues.length, 1);
  assert.match(lines.join('\n'), /a\.js:3.*do this/);
  assert.match(lines.join('\n'), /a\.js:9/);
  assert.match(findingIssues([], { 'a.js': { rule: 1 } })[0], /a\.js.*rule.*remove the entry/);
  assert.match(findingIssues(findings.slice(0, 1), { 'a.js': { rule: 2 } })[0], /lower the ceiling to 1/);
  assert.equal(findingIssues(findings.slice(0, 1), {}).length, 1);
});

fixture("eslint suppressions ratchet by rule: QUALITY_NEW_RULES names a rule, not ESLint's `count` key", () => {
  const base = { 'a.js': { x: { count: 1 } } };
  const grown = { 'a.js': { x: { count: 1 }, y: { count: 2 } } };
  assert.deepEqual(suppressionCounts(grown), { 'a.js': { x: 1, y: 2 } });
  assert.equal(suppressionCounts(null), null);
  withEnv('y', () => assert.deepEqual(quietly(() => growthIssues(suppressionCounts(base), suppressionCounts(grown), 'eslint-suppressions',
    { known: new Set(['x']) })).result, []));
  withEnv('', () => assert.match(growthIssues(suppressionCounts(base), suppressionCounts(grown), 'eslint-suppressions')[0],
    /^eslint-suppressions: a\.js \/ y is 2 \(new entry\)/));
});
