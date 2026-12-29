import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { stringOf, walk } from '../lib/ast.mjs';
import { sourceFiles } from '../lib/files.mjs';

const AGENTS = new Set(['claude', 'codex', 'opencode', 'gemini', 'pi', 'kimi', 'antigravity', 'agy']);
const EQUALITY = new Set(['===', '!==', '==', '!=']);
const MOD = /^mods\/([^/]+)\//;
const CHAT = /^mods\/patchbay-chat\/(?!agents\/)/;

export function crossModImports(path, text) {
  const mod = MOD.exec(path);
  if (!mod) return [];
  const home = `mods/${mod[1]}/`;
  const found = [];
  const report = (node, message, fix) => found.push({ file: path, line: node.loc.start.line, check: 'cross-mod-import', message, fix });
  const check = (source, statement) => {
    const spec = stringOf(source);
    if (spec === null) {
      report(source ?? statement, 'imports a computed path, which this check cannot follow',
        'name the module with a string literal (a mod cannot load another mod\'s files, quality/copies.json)');
      return;
    }
    if (!spec.startsWith('.')) return;
    const target = posix.normalize(posix.join(posix.dirname(path), spec));
    if (target.startsWith(home)) return;
    report(source, `imports ${spec} (${target}), outside ${home}`,
      'a mod cannot load another mod\'s files: read the shared value or copy the code (quality/copies.json)');
  };
  walk(path, text, {
    ImportDeclaration: (node) => check(node.source, node),
    ExportNamedDeclaration: (node) => { if (node.source) check(node.source, node); },
    ExportAllDeclaration: (node) => check(node.source, node),
    ImportExpression: (node) => check(node.source, node),
    CallExpression: (node) => {
      if (node.callee.type === 'Identifier' && node.callee.name === 'require') check(node.arguments[0], node);
    },
  });
  return found;
}

export function agentKindBranches(path, text) {
  if (!CHAT.test(path)) return [];
  const found = [];
  const reported = new Set();
  const reportOnce = (node, message) => {
    const at = node.range.join(':');
    if (reported.has(at)) return;
    reported.add(at);
    found.push({ file: path, line: node.loc.start.line, check: 'agent-kind-branch', message, fix: KIND_FIX });
  };
  const tables = agentsTables(path);
  walk(path, text, { ...comparisonRule(reportOnce), ...nameRules(reportOnce), ...regexRule(reportOnce), ...tables.visitor(reportOnce) });
  return found.sort((a, b) => a.line - b.line);
}

const KIND_FIX = 'ask the adapter (adapterFor in agents/index.js; the knowledge goes in agents/<kind>/)';
const AGENTS_DIR = 'mods/patchbay-chat/agents/';
const nameOf = (text) => (typeof text === 'string' && AGENTS.has(text.toLowerCase()) ? text.toLowerCase() : null);
const agentOf = (node) => nameOf(stringOf(node));
const lowercaseAgentName = (name) => (AGENTS.has(name) ? name : null);

function comparisonRule(report) {
  const compared = (node) => {
    const literal = [node.left, node.right].find(agentOf);
    if (EQUALITY.has(node.operator) && literal) report(literal, `compares with the agent name "${agentOf(literal)}"`);
  };
  return {
    BinaryExpression: compared,
    SwitchCase: (node) => { if (agentOf(node.test)) report(node.test, `has a case for the agent name "${agentOf(node.test)}"`); },
  };
}

const CAMEL_CASE_WORD = /[A-Z]+s(?![a-z])|[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g;
const isTwoLetterAcronym = (word) => /^[A-Z]{2}$/.test(word);
const identifierWords = (name) => name.split('_').flatMap((part) => part.match(CAMEL_CASE_WORD) ?? [])
  .filter((w) => !isTwoLetterAcronym(w)).map((w) => w.toLowerCase());
const keyed = (node) => (!node.computed ? node.key : null);

function nameRules(report) {
  const string = (node) => { if (agentOf(node)) report(node, `is the agent name "${agentOf(node)}" as a string`); };
  const key = (node) => {
    const bare = node?.type === 'Identifier' || node?.type === 'PrivateIdentifier';
    const name = bare ? lowercaseAgentName(node.name) : agentOf(node);
    if (name) report(node, `uses the agent name "${name}" as a key or member name`);
  };
  const identifier = (node) => {
    const word = identifierWords(node.name).find((w) => AGENTS.has(w));
    if (word) report(node, `is named after the agent "${word}" (${node.name})`);
  };
  return {
    Literal: string,
    TemplateElement: (node) => { if (nameOf(node.value.cooked)) report(node, `is the agent name "${node.value.cooked}" in a template`); },
    Property: (node) => key(keyed(node)),
    MethodDefinition: (node) => key(keyed(node)),
    PropertyDefinition: (node) => key(keyed(node)),
    MemberExpression: (node) => key(node.computed ? null : node.property),
    Identifier: identifier,
    PrivateIdentifier: identifier,
  };
}

const regexAlternatives = (pattern) => pattern.replaceAll('?:', '').replaceAll('\\b', '').split(/[|()^$]/).map((a) => a.toLowerCase());

function regexRule(report) {
  const check = (node, pattern) => {
    const name = pattern === null ? null : regexAlternatives(pattern).find((a) => AGENTS.has(a));
    if (name) report(node, `has the agent name "${name}" as a regex alternative`);
  };
  const call = (node) => {
    if (node.callee.type === 'Identifier' && node.callee.name === 'RegExp' && node.arguments[0]) check(node.arguments[0], stringOf(node.arguments[0]));
  };
  return {
    'Literal[regex]': (node) => check(node, node.regex.pattern),
    CallExpression: call,
    NewExpression: call,
  };
}

function pathUnderAgents(path, spec, directory = AGENTS_DIR) {
  if (typeof spec !== 'string' || !spec.startsWith('.')) return null;
  const target = posix.normalize(posix.join(posix.dirname(path), spec));
  return target.startsWith(directory) ? target.slice(directory.length) : null;
}

function agentFilesImport(path, report, source, directory = AGENTS_DIR) {
  const inside = pathUnderAgents(path, stringOf(source), directory);
  const name = inside?.split('/').map((part) => part.replace(/\.[cm]?js$/, '')).find((part) => AGENTS.has(part));
  if (name) report(source, `imports the agent "${name}"'s own files (${stringOf(source)}) instead of adapterFor`);
}

function agentsTables(path, directory = AGENTS_DIR) {
  const imported = new Set();
  const indexed = [];
  const rootOf = (node) => (node.type === 'MemberExpression' ? rootOf(node.object) : node);
  return {
    visitor: (report) => ({
      ImportDeclaration: (node) => {
        agentFilesImport(path, report, node.source, directory);
        if (pathUnderAgents(path, node.source.value, directory) !== null) for (const s of node.specifiers) imported.add(s.local.name);
      },
      ExportNamedDeclaration: (node) => { if (node.source) agentFilesImport(path, report, node.source, directory); },
      ExportAllDeclaration: (node) => agentFilesImport(path, report, node.source, directory),
      ImportExpression: (node) => agentFilesImport(path, report, node.source, directory),
      'MemberExpression[computed=true]': (node) => { if (node.property.type !== 'Literal') indexed.push(node); },
      'Program:exit': () => {
        for (const node of indexed) {
          const root = rootOf(node.object);
          if (root.type === 'Identifier' && imported.has(root.name)) report(node, `indexes ${root.name}, a table imported from agents/`);
        }
      },
    }),
  };
}

function collector(fn) {
  return (root) => sourceFiles(root).filter((f) => f.kind === 'code')
    .flatMap(({ path }) => fn(path, readFileSync(join(root, path), 'utf8')));
}

export const crossModCollect = collector(crossModImports);
export const agentKindCollect = collector(agentKindBranches);
