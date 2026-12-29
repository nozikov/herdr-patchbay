import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringOf, walk } from '../lib/ast.mjs';
import { jsonFiles, sourceFiles } from '../lib/files.mjs';

const LOCALE_SETS = [
  { dir: 'mods/patchbay/lib/locales', scope: /^mods\/patchbay\//, required: true },
  { dir: 'mods/patchbay-ports/lib/locales', scope: /^mods\/patchbay-ports\//, required: false },
  { dir: 'mods/patchbay-disk/lib/locales', scope: /^mods\/patchbay-disk\//, required: false },
  { dir: 'mods/patchbay-code/lib/locales', scope: /^mods\/patchbay-code\//, required: false },
  { dir: 'mods/patchbay-notices/lib/locales', scope: /^mods\/patchbay-notices\//, required: false },
];
const REFERENCE = 'en';
const TEXT_DATA = 'quality/text-data.json';
const CYRILLIC = /\p{Script=Cyrillic}/u;
const PLACEHOLDER = /\{\w+\}/g;
const T_CALLS = new Set(['t', 'tr']);
const EXCERPT = 40;
const JSON_MAY_HOLD_CYRILLIC = [/^tools\/preview\/text\//, /(^|\/)test\/(.+\/)?fixtures\//, /^quality\/text-data\.json$/];

function moduleStringConsts(program) {
  const consts = new Map();
  for (const decl of program.body.filter((n) => n.type === 'VariableDeclaration' && n.kind === 'const')) {
    for (const { id, init } of decl.declarations) {
      const text = stringOf(init);
      if (id.type === 'Identifier' && text !== null) consts.set(id.name, text);
    }
  }
  return consts;
}

const localeValueText = (node, consts) => stringOf(node) ?? (node.type === 'Identifier' ? consts.get(node.name) ?? null : null);

const PART = /^([a-z]+)-([a-z][a-z0-9-]*)\.js$/;

const partImports = (program, lang) => new Map(program.body.filter((n) => n.type === 'ImportDeclaration')
  .flatMap((n) => n.specifiers.filter((sp) => sp.type === 'ImportDefaultSpecifier').map((sp) => [sp.local.name, n.source.value]))
  .filter(([, source]) => PART.test(source.replace(/^\.\//, '')) && source.startsWith(`./${lang}-`)));

function fileEntries(root, path, lang) {
  const entries = [];
  const spread = [];
  walk(path, readFileSync(join(root, path), 'utf8'), {
    Program: (program) => {
      const consts = moduleStringConsts(program);
      const parts = partImports(program, lang);
      const exported = program.body.find((n) => n.type === 'ExportDefaultDeclaration');
      for (const prop of exported?.declaration.properties ?? []) {
        const part = prop.type === 'SpreadElement' && prop.argument.type === 'Identifier' ? parts.get(prop.argument.name) : undefined;
        if (part) { spread.push(part.slice(2)); continue; }
        const literal = prop.type === 'Property' && !prop.computed;
        const key = literal ? stringOf(prop.key) ?? (prop.key.type === 'Identifier' ? prop.key.name : null) : null;
        entries.push({ key, value: literal ? localeValueText(prop.value, consts) : '', line: prop.loc.start.line, file: path });
      }
    },
  });
  return { entries, spread };
}

const jsIn = (root, dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.js')).sort();

const spreadOf = (root, dir, lang) => fileEntries(root, `${dir}/${lang}.js`, lang).spread;

function localeEntries(root, lang, dir) {
  const main = fileEntries(root, `${dir}/${lang}.js`, lang);
  const files = jsIn(root, dir);
  const missing = main.spread.filter((f) => !files.includes(f))
    .map((f) => ({ key: null, value: '', line: 1, file: `${dir}/${lang}.js`, missing: `${dir}/${f}` }));
  const parts = main.spread.filter((f) => files.includes(f)).map((f) => ({ path: `${dir}/${f}`, ...fileEntries(root, `${dir}/${f}`, lang) }));
  const nested = parts.flatMap((part) => part.spread.map((f) => ({ key: null, value: '', line: 1, file: part.path, nested: `${dir}/${f}` })));
  return [...main.entries, ...parts.flatMap((part) => part.entries), ...missing, ...nested];
}

const baseOf = (path) => path.split('/').pop();

const placeholders = (text) => [...new Set(text.match(PLACEHOLDER) ?? [])].sort().join(' ');

function unreadableOrDuplicateIssues(file, entries) {
  const issues = [];
  const seen = new Set();
  for (const { key, value, line, file: own = file, missing, nested } of entries) {
    if (missing) issues.push(`locales: ${own} spreads ${missing}, which does not exist`);
    else if (nested) issues.push(`locales: ${own} is a part file and spreads ${nested}; keep parts flat, spread every part into the language file`);
    else if (key === null) issues.push(`locales: ${own}:${line} has a spread or computed key; write each key as a literal (a part file <lang>-<area>.js is imported and spread)`);
    else if (seen.has(key)) issues.push(`locales: ${own}:${line} has "${key}" twice; keep one (the later one silently wins)`);
    if (value === null) {
      issues.push(`locales: ${own}:${line} "${key}" has a value this check cannot read; write a string literal or a module-level const NAME = "text"`);
    }
    seen.add(key);
  }
  return issues;
}

function langIssues(lang, entries, reference, dir) {
  const file = `${dir}/${lang}.js`;
  const issues = unreadableOrDuplicateIssues(file, entries);
  const seen = new Set(entries.map((e) => e.key));
  for (const { key, value, line, file: own } of entries.filter((e) => e.key !== null)) {
    const ref = reference.get(key);
    if (ref === undefined) {
      issues.push(`locales: ${own}:${line} has "${key}", not in ${REFERENCE}.js; add it there with a real translation or remove it`);
    } else if (value !== null && ref.value !== null && placeholders(value) !== placeholders(ref.value)) {
      issues.push(`locales: ${own}:${line} "${key}" has {${placeholders(value)}}, ${baseOf(ref.file)}:${ref.line} has {${placeholders(ref.value)}}; use the same placeholders`);
    }
  }
  for (const [key, ref] of reference) {
    if (!seen.has(key)) issues.push(`locales: ${file} lacks "${key}" (${baseOf(ref.file)}:${ref.line}); add it with a real translation, not an empty string`);
  }
  return issues;
}

const presentSets = (root) => LOCALE_SETS.filter((set) => set.required || existsSync(join(root, set.dir)));
function langsIn(root, dir) {
  const files = jsIn(root, dir);
  const parts = new Set(files.flatMap((f) => spreadOf(root, dir, f.slice(0, -3))));
  return files.filter((f) => !parts.has(f)).map((f) => f.slice(0, -3));
}

function setIssues(root, dir) {
  const refEntries = localeEntries(root, REFERENCE, dir);
  const reference = new Map(refEntries.filter((e) => e.key !== null).map((e) => [e.key, e]));
  const issues = unreadableOrDuplicateIssues(`${dir}/${REFERENCE}.js`, refEntries);
  for (const lang of langsIn(root, dir).filter((l) => l !== REFERENCE).sort()) {
    issues.push(...langIssues(lang, localeEntries(root, lang, dir), reference, dir));
  }
  return issues;
}

export function localeKeyIssues(root) {
  return presentSets(root).flatMap(({ dir }) => setIssues(root, dir));
}

function possibleKeys(node) {
  const text = stringOf(node);
  if (text !== null) return [{ key: text }];
  if (node?.type === 'TemplateLiteral' && node.quasis[0].value.cooked) return [{ prefix: node.quasis[0].value.cooked }];
  if (node?.type === 'BinaryExpression' && node.operator === '+' && stringOf(node.left)) return [{ prefix: stringOf(node.left) }];
  if (node?.type === 'ConditionalExpression') return [...possibleKeys(node.consequent), ...possibleKeys(node.alternate)];
  if (node?.type === 'LogicalExpression') return [...possibleKeys(node.left), ...possibleKeys(node.right)];
  return [];
}

function callKeys(args, langs) {
  const second = possibleKeys(args[1]);
  if (second.length) return second;
  return possibleKeys(args[0]).filter((k) => k.key === undefined || !langs.has(k.key));
}

export function tKeys(path, text, known, langs = new Set(['en', 'ru'])) {
  const found = [];
  const keys = [...known];
  walk(path, text, {
    CallExpression: (node) => {
      if (node.callee.type !== 'Identifier' || !T_CALLS.has(node.callee.name)) return;
      for (const arg of callKeys(node.arguments, langs)) {
        const ok = arg.key !== undefined ? known.has(arg.key) : keys.some((k) => k.startsWith(arg.prefix));
        if (ok) continue;
        found.push({
          file: path, line: node.loc.start.line, check: 't-key',
          message: arg.key !== undefined ? `t() key "${arg.key}" is not in en.js` : `no key in en.js starts with "${arg.prefix}"`,
          fix: 'add the key to en.js and ru.js with real words, or call an existing key',
        });
      }
    },
  });
  return found;
}

const cyrillicFinding = (file, line, words, fix) => ({
  file, line, check: 'cyrillic-literal',
  message: `"${words.replace(/\s+/g, ' ').trim().slice(0, EXCERPT)}" is a Cyrillic literal outside the locales`, fix,
});

export function cyrillicJson(path, text) {
  return text.split('\n').flatMap((words, i) => (CYRILLIC.test(words) ? [cyrillicFinding(path, i + 1, words,
    'labels go to ru.js/en.js and t(); preview fixture text goes to tools/preview/text/, test data to a test/fixtures/ folder')] : []));
}

export function cyrillicLiterals(path, text) {
  const found = [];
  const report = (node, words) => found.push(cyrillicFinding(path, node.loc.start.line, words,
    'put the words into ru.js/en.js and use t() (another mod: its text channel); words that are data go to quality/text-data.json with a reason'));
  walk(path, text, {
    Literal: (node) => {
      const words = node.regex ? node.regex.pattern : node.value;
      if (typeof words === 'string' && CYRILLIC.test(words)) report(node, words);
    },
    TemplateLiteral: (node) => {
      const words = node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('${}');
      if (CYRILLIC.test(words)) report(node, words);
    },
  });
  return found;
}

function textData(root) {
  const file = join(root, TEXT_DATA);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

const codeFiles = (root, keep) => sourceFiles(root).filter((f) => f.kind === 'code' && keep(f.path))
  .map(({ path }) => ({ path, text: readFileSync(join(root, path), 'utf8') }));

export function textDataIssues(root) {
  const code = new Set(sourceFiles(root).filter((f) => f.kind === 'code').map((f) => f.path));
  const issues = [];
  for (const [path, reason] of Object.entries(textData(root))) {
    if (!code.has(path)) issues.push(`${TEXT_DATA}: ${path} is not a source file any more, remove the entry`);
    else if (typeof reason !== 'string' || !reason.trim()) issues.push(`${TEXT_DATA}: ${path} has no reason; say why its Russian words are data, not labels`);
    else if (cyrillicLiterals(path, readFileSync(join(root, path), 'utf8')).length === 0) {
      issues.push(`${TEXT_DATA}: ${path} has no Cyrillic literal any more, remove the entry`);
    }
  }
  return issues;
}

export function cyrillicCollect(root) {
  const data = textData(root);
  const code = codeFiles(root, (path) => !Object.hasOwn(data, path)).flatMap(({ path, text }) => cyrillicLiterals(path, text));
  const json = jsonFiles(root).filter((path) => !JSON_MAY_HOLD_CYRILLIC.some((re) => re.test(path)))
    .flatMap((path) => cyrillicJson(path, readFileSync(join(root, path), 'utf8')));
  return [...code, ...json];
}

function setKeys(root, { dir, scope }) {
  const known = new Set(localeEntries(root, REFERENCE, dir).map((e) => e.key).filter((key) => key !== null));
  const langs = new Set(langsIn(root, dir));
  return codeFiles(root, (path) => scope.test(path)).flatMap(({ path, text }) => tKeys(path, text, known, langs));
}

export function tKeyCollect(root) {
  return presentSets(root).flatMap((set) => setKeys(root, set));
}
