import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  cyrillicCollect, cyrillicLiterals, localeKeyIssues, tKeyCollect, tKeys, textDataIssues,
} from '../../tools/quality/checks/i18n.mjs';
import { CHECKS } from '../../tools/quality/checks/index.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCALES = 'mods/patchbay/lib/locales';

function throwawayGitRepo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '-A'], { cwd: dir });
  return dir;
}

const locales = (en, ru) => ({
  [`${LOCALES}/en.js`]: `export default {\n${en}\n};\n`,
  [`${LOCALES}/ru.js`]: `export default {\n${ru}\n};\n`,
});

fixture('the code mod checks its own locale parity and translation keys while allowing Russian in locales', () => {
  const dir = throwawayGitRepo({
    ...locales('  "a": "A",', '  "a": "А",'),
    'mods/patchbay-code/lib/locales/en.js': 'export default { lookupUsagesCount: "usages: {n}" };\n',
    'mods/patchbay-code/lib/locales/ru.js': 'export default { lookupUsagesCount: "использований: {m}" };\n',
    'mods/patchbay-code/main.js': 't("ru", "lookupUsagesCount", { n: 3 });\nt("en", "unknown");\n',
  });
  assert.equal(localeKeyIssues(dir).length, 1);
  assert.deepEqual(tKeyCollect(dir).map((f) => `${f.file}:${f.line}`), ['mods/patchbay-code/main.js:2']);
  assert.deepEqual(cyrillicCollect(dir), []);
});

test('cyrillic-literal: a string, a template and a regex are caught, a comment is not', () => {
  const text = '// Привет, комментарий\n/* и блок */\nconst a = "Привет";\nconst b = `Готово: ${n} шт`;\nconst c = /эпик/i;\nconst d = "ok";\n';
  const found = cyrillicLiterals('mods/patchbay/ui/x.js', text);
  assert.deepEqual(found.map((f) => f.line), [3, 4, 5]);
  assert.equal(found[0].check, 'cyrillic-literal');
  assert.equal(found[0].file, 'mods/patchbay/ui/x.js');
  assert.match(found[0].message, /Привет/);
  assert.match(found[0].fix, /ru\.js\/en\.js.*t\(\)/);
});

fixture('cyrillic-literal: a file listed in quality/text-data.json, a test and a locale are not looked at', () => {
  const dir = throwawayGitRepo({
    'quality/text-data.json': JSON.stringify({ 'mods/patchbay/lib/data.js': 'tracker column names' }),
    'mods/patchbay/lib/data.js': 'export const COLS = ["В работе"];\n',
    'mods/patchbay/ui/view.js': 'export const label = "Готово";\n',
    'mods/patchbay/test/view.test.js': 'const x = "Готово";\n',
    ...locales('  "a": "A",', '  "a": "А",'),
  });
  assert.deepEqual(cyrillicCollect(dir).map((f) => `${f.file}:${f.line}`), ['mods/patchbay/ui/view.js:1']);
  assert.deepEqual(textDataIssues(dir), []);
});

fixture('cyrillic-literal: a .json file with Cyrillic fails outside tools/preview/text/, test fixtures and text-data.json', () => {
  const dir = throwawayGitRepo({
    'quality/text-data.json': JSON.stringify({}),
    'mods/x/lib/labels.json': '{\n  "ok": "fine",\n  "a": "Готово"\n}\n',
    'tools/preview/text/popups.json': '{ "a": "Готово" }\n',
    'mods/x/test/fixtures/config.json': '{ "a": "Готово" }\n',
    'test/quality/deep/fixtures/x.json': '{ "a": "Готово" }\n',
    'tools/other/text/x.json': '{ "a": "Готово" }\n',
  });
  const found = cyrillicCollect(dir);
  assert.deepEqual(found.map((f) => `${f.file}:${f.line}`), ['mods/x/lib/labels.json:3', 'tools/other/text/x.json:1']);
  assert.equal(found[0].check, 'cyrillic-literal');
  assert.match(found[0].message, /Готово/);
});

fixture('text-data.json: an entry for a gone file, a file without Cyrillic or with no reason is an issue', () => {
  const dir = throwawayGitRepo({
    'quality/text-data.json': JSON.stringify({ 'mods/a.js': 'gone', 'mods/b.js': 'no words', 'mods/c.js': '' }),
    'mods/b.js': 'export const x = "ok";\n',
    'mods/c.js': 'export const x = "да";\n',
  });
  const issues = textDataIssues(dir);
  assert.equal(issues.length, 3);
  assert.match(issues[0], /mods\/a\.js.*remove the entry/);
  assert.match(issues[1], /mods\/b\.js.*no Cyrillic.*remove the entry/);
  assert.match(issues[2], /mods\/c\.js.*reason/);
});

test('t-key: an unknown literal key is caught, also inside ?:, ?? and "prefix." + x; a variable key is not; t(lang, "k") reads the second argument, a bound t("k") the first, where a language name is no key', () => {
  const known = new Set(['a.b', 'menu.x', 'menu.y']);
  const text = [
    't(lang, "nope.key");',
    't(lang, key);',
    't("a.b");',
    't("gone.too", { n: 1 });',
    'tr(lang ?? "en", "a.b");',
    'tr("also.gone");',
    't(lang, `menu.${id}`);',
    't(lang, `none.${id}`);',
    't(lang, `a.b`);',
    'other("nope");',
    't("en", key);',
    't(lang, on ? "a.b" : "menu.x");',
    't(on ? "a.b" : "gone.ternary");',
    't(err ?? "menu.y");',
    't(err ?? "gone.logical");',
    't("menu." + id);',
    't("gone." + id);',
    't(a ? "a.b" : b ? "menu.x" : "gone.nested");',
    't(lang ?? "en", key);',
  ].join('\n');
  const found = tKeys('mods/patchbay/ui/x.js', text, known);
  assert.deepEqual(found.map((f) => f.line), [1, 4, 6, 8, 13, 15, 17, 18]);
  assert.equal(found[0].check, 't-key');
  assert.match(found[0].message, /nope\.key/);
  assert.match(found[3].message, /none\./);
  assert.match(found[0].fix, /en\.js/);
});

fixture('t-key: only mods/patchbay outside tests and locales', () => {
  const dir = throwawayGitRepo({
    'mods/patchbay/ui/view.js': 't("a");\nt("nope");\n',
    'mods/patchbay/test/view.test.js': 't("nope");\n',
    'mods/patchbay-chat/main.js': 't("nope");\n',
    ...locales('  "a": "A",', '  "a": "А",'),
  });
  assert.deepEqual(tKeyCollect(dir).map((f) => `${f.file}:${f.line}`), ['mods/patchbay/ui/view.js:2']);
});

fixture('localeKeyIssues: a key in one locale only, a duplicate key and a different placeholder are issues; a commented-out key is no entry', () => {
  const dir = throwawayGitRepo(locales(
    '  "a": "A",\n  "b": "B {n}",\n  // "c": "C",\n  "e": "E",',
    '  "a": "А",\n  "b": "Б {m}",\n  "d": "Д",\n  "a": "А2",\n  "e": "Е",',
  ));
  const issues = localeKeyIssues(dir);
  assert.equal(issues.length, 3, issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:5.*"a".*twice/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:3.*"b".*\{m\}.*en\.js.*\{n\}/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:4.*"d".*not in en\.js.*translation/.test(i)), issues.join('\n'));
  assert.deepEqual(localeKeyIssues(throwawayGitRepo(locales('  "a": "A",', '  "a": "А",'))), []);
});

fixture('localeKeyIssues: a spread or computed key is reported, not thrown; a duplicate in en.js is found by its kind', () => {
  const dir = throwawayGitRepo(locales('  "a": "A",\n  ...more,\n  [name]: "N",\n  "a": "twice",', '  "a": "А",'));
  const issues = localeKeyIssues(dir);
  assert.ok(issues.some((i) => /en\.js:3.*spread or computed/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /en\.js:4.*spread or computed/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /en\.js:5 has "a" twice/.test(i)), issues.join('\n'));
});

fixture('localeKeyIssues: en.js is the reference, its own entries are never "not in en.js" whatever a value says', () => {
  assert.deepEqual(localeKeyIssues(throwawayGitRepo(locales('  "twice": "twice {n}",', '  "twice": "дважды {n}",'))), []);
});

test('i18n gate: locales match, every t() key exists, quality/text-data.json is current', () => {
  assert.deepEqual(localeKeyIssues(root), []);
  assert.deepEqual(CHECKS.find((c) => c.id === 't-key').collect(root), []);
  assert.deepEqual(textDataIssues(root), []);
  const data = JSON.parse(readFileSync(join(root, 'quality/text-data.json'), 'utf8'));
  for (const file of ['mods/patchbay/lib/trackers.js', 'mods/patchbay/lib/tasks.js']) assert.ok(data[file], file);
  assert.deepEqual(cyrillicCollect(root), [], 'a Cyrillic literal outside the locales and text-data: move the words to the locales');
});

const localeFileWithCodeBeforeExport = (head, body) => `${head}\nexport default {\n${body}\n};\n`;

fixture('localeKeyIssues: a value may name a module-level const string; its {placeholders} count for parity', () => {
  const en = localeFileWithCodeBeforeExport('const RUNNING = "{n} running";\nconst DONE = `Done`;', '  "a": RUNNING,\n  "b": RUNNING,\n  "c": DONE,');
  const same = throwawayGitRepo({ [`${LOCALES}/en.js`]: en, [`${LOCALES}/ru.js`]: localeFileWithCodeBeforeExport('', '  "a": "{n} идёт",\n  "b": "{n} идут",\n  "c": "Готово",') });
  assert.deepEqual(localeKeyIssues(same), []);
  const other = throwawayGitRepo({ [`${LOCALES}/en.js`]: en, [`${LOCALES}/ru.js`]: localeFileWithCodeBeforeExport('', '  "a": "идёт",\n  "b": "{m} идут",\n  "c": "Готово {n}",') });
  const issues = localeKeyIssues(other);
  assert.equal(issues.length, 3, issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:3 "a" has \{\}, en\.js:4 has \{\{n\}\}/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:4 "b" has \{\{m\}\}, en\.js:5 has \{\{n\}\}/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru\.js:5 "c" has \{\{n\}\}, en\.js:6 has \{\}/.test(i)), issues.join('\n'));
});

fixture('localeKeyIssues: a value that is not a string literal or a module-level const string is reported, in any locale', () => {
  const head = 'let L = "let";\nconst F = make();\nconst N = 1;\nfunction f() { const IN = "inner"; return IN; }';
  const body = '  "a": L,\n  "b": F,\n  "c": N,\n  "d": IN,\n  "e": "x" + y,\n  "f": `x ${y}`,\n  "g": GONE,\n  "h": "ok",';
  const dir = throwawayGitRepo({ [`${LOCALES}/en.js`]: localeFileWithCodeBeforeExport(head, body), [`${LOCALES}/ru.js`]: localeFileWithCodeBeforeExport(head, body) });
  const issues = localeKeyIssues(dir);
  const unreadable = (lang) => issues.filter((i) => i.includes(`${lang}.js`) && /cannot read/.test(i));
  assert.deepEqual(unreadable('en').map((i) => i.match(/en\.js:(\d+) "(\w)"/).slice(1).join('')), ['6a', '7b', '8c', '9d', '10e', '11f', '12g']);
  assert.equal(unreadable('ru').length, 7, issues.join('\n'));
  assert.equal(issues.length, 14, issues.join('\n'));
  assert.match(unreadable('en')[0], /string literal or a module-level const/);
});

fixture('localeKeyIssues: a method is unreadable; a shorthand {A} reads its const or is reported; an export const is not read', () => {
  const head = 'const A = "shared";\nexport const X = "exported";';
  const body = '  "m"() { return "x"; },\n  A,\n  B,\n  "x": X,\n  "ok": "ok",';
  const dir = throwawayGitRepo({ [`${LOCALES}/en.js`]: localeFileWithCodeBeforeExport(head, body), [`${LOCALES}/ru.js`]: localeFileWithCodeBeforeExport(head, body) });
  const issues = localeKeyIssues(dir);
  const unreadable = issues.filter((i) => i.includes('en.js') && /cannot read/.test(i)).map((i) => i.match(/en\.js:(\d+) "(\w+)"/).slice(1).join(''));
  assert.deepEqual(unreadable, ['4m', '6B', '7x'], issues.join('\n'));
  assert.equal(issues.length, 6, issues.join('\n'));
});

fixture('localeKeyIssues: a module-level const after the export default is read too, though such a locale throws on import', async () => {
  const text = 'export default {\n  "a": LATE,\n};\nconst LATE = "late";\n';
  const dir = throwawayGitRepo({ [`${LOCALES}/en.js`]: text, [`${LOCALES}/ru.js`]: text });
  assert.deepEqual(localeKeyIssues(dir), []);
  copyFileSync(join(dir, LOCALES, 'en.js'), join(dir, 'late.mjs'));
  await assert.rejects(import(pathToFileURL(join(dir, 'late.mjs')).href), ReferenceError);
});

const withPart = (lang, body, part, { spread = true } = {}) => ({
  [`${LOCALES}/${lang}.js`]: `import area from "./${lang}-area.js";\n\nexport default {\n${body}\n${spread ? '  ...area,\n' : ''}};\n`,
  [`${LOCALES}/${lang}-area.js`]: `export default {\n${part}\n};\n`,
});

fixture('localeKeyIssues: a part file <lang>-<area>.js spread into <lang>.js counts as its keys; it is no language of its own', () => {
  const dir = throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P {n}",'), ...withPart('ru', '  "a": "А",', '  "p": "П {m}",\n  "q": "Q",') });
  const issues = localeKeyIssues(dir);
  assert.equal(issues.length, 2, issues.join('\n'));
  assert.ok(issues.some((i) => /ru-area\.js:2 "p".*\{m\}.*en-area\.js:2.*\{n\}/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru-area\.js:3 has "q", not in en\.js/.test(i)), issues.join('\n'));
  assert.deepEqual(localeKeyIssues(throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P",'), ...withPart('ru', '  "a": "А",', '  "p": "П",') })), []);
});

fixture('localeKeyIssues: a hyphenated file is a part only when spread into its <lang>.js; otherwise it is checked as a language, as before', () => {
  const dir = throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P",', { spread: false }), ...withPart('ru', '  "a": "А",', '  "p": "П",'),
    [`${LOCALES}/de-x.js`]: 'export default {\n  "a": "A",\n  "q": "Q",\n};\n', [`${LOCALES}/pt-br.js`]: 'export default {\n  "z": "Z",\n};\n' });
  const issues = localeKeyIssues(dir);
  assert.ok(issues.some((i) => /en-area\.js lacks "a"/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /ru-area\.js:2 has "p", not in en\.js/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /de-x\.js:3 has "q", not in en\.js/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /pt-br\.js:2 has "z", not in en\.js/.test(i)), issues.join('\n'));
  assert.ok(issues.some((i) => /pt-br\.js lacks "a"/.test(i)), issues.join('\n'));
});

fixture('localeKeyIssues: a spread of a part file that does not exist is an issue', () => {
  const dir = throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P",'), ...withPart('ru', '  "a": "А",', '  "p": "П",'),
    [`${LOCALES}/ru.js`]: 'import area from "./ru-area.js";\nimport gone from "./ru-gone.js";\n\nexport default {\n  "a": "А",\n  ...area,\n  ...gone,\n};\n' });
  assert.ok(localeKeyIssues(dir).some((i) => /ru\.js spreads .*ru-gone\.js, which does not exist/.test(i)), localeKeyIssues(dir).join('\n'));
});

fixture('cyrillic-literal and t-key: a part file is a locale, its keys are known to t()', () => {
  const dir = throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P",'), ...withPart('ru', '  "a": "А",', '  "p": "Пункт",'),
    'mods/patchbay/ui/view.js': 'export const x = (t) => t("p");\nexport const y = (t) => t("nope");\n' });
  assert.deepEqual(cyrillicCollect(dir), []);
  assert.deepEqual(tKeyCollect(dir).map((f) => `${f.file}:${f.line}`), ['mods/patchbay/ui/view.js:2']);
});

fixture('localeKeyIssues: a part file that spreads another part is an issue, so no nested keys go unchecked', () => {
  const dir = throwawayGitRepo({ ...withPart('en', '  "a": "A",', '  "p": "P",'), ...withPart('ru', '  "a": "А",', '  "p": "П",'),
    [`${LOCALES}/en-area.js`]: 'import deep from "./en-area-deep.js";\n\nexport default {\n  "p": "P",\n  ...deep,\n};\n',
    [`${LOCALES}/en-area-deep.js`]: 'export default {\n  "d": "D",\n};\n' });
  const issues = localeKeyIssues(dir);
  assert.ok(issues.some((i) => /en-area\.js is a part file and spreads .*en-area-deep\.js; keep parts flat/.test(i)), issues.join('\n'));
});
