import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atBase, renames } from '../../tools/quality/lib/git.mjs';
import { findingIssues, growthIssues } from '../../tools/quality/lib/ratchet.mjs';
import { agentKindBranches, crossModImports } from '../../tools/quality/checks/arch.mjs';
import { CHECKS, knownChecks, STRICT } from '../../tools/quality/checks/index.mjs';
import { sourceFiles } from '../../tools/quality/lib/files.mjs';
import { walk } from '../../tools/quality/lib/ast.mjs';
import { tokens } from '../../mods/patchbay/lib/tokens.js';
import { FALLBACK as tabs } from '../../mods/patchbay-tabs/lib.js';
import { FALLBACK as pane } from '../../mods/patchbay-pane/lib.js';
import { FALLBACK as files } from '../../mods/patchbay-files/lib.js';
import { FALLBACK as chat } from '../../mods/patchbay-chat/lib.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const debt = JSON.parse(readFileSync(join(root, 'quality/debt.json'), 'utf8'));
const checkOf = (id) => CHECKS.find((c) => c.id === id);

test('FALLBACK of tabs, pane, files and chat is the dark palette and sizes', () => {
  const dark = tokens(true);
  for (const [mod, fallback] of Object.entries({ tabs, pane, files, chat })) {
    assert.equal(fallback.dark, true, `${mod}: FALLBACK.dark`);
    for (const part of ['color', 'size']) {
      for (const [key, value] of Object.entries(fallback[part])) {
        assert.ok(key in dark[part], `patchbay-${mod} FALLBACK.${part}.${key} is not in tokens.js; add the shade to both palettes first`);
        assert.equal(value, dark[part][key], `patchbay-${mod} FALLBACK.${part}.${key}`);
      }
    }
  }
});

test('cross-mod-import: a relative import out of the mod folder is caught, one inside is not', () => {
  const text = 'import { x } from "./lib.js";\nimport "../../patchbay/lib/x.js";\nexport { y } from "../patchbay/ui/kit.js";\nconst z = await import("../patchbay-pane/lib.js");\n';
  const found = crossModImports('mods/patchbay-chat/main.js', text);
  assert.deepEqual(found.map((f) => f.line), [2, 3, 4]);
  assert.equal(found[0].check, 'cross-mod-import');
  assert.equal(found[0].file, 'mods/patchbay-chat/main.js');
  assert.match(found[0].message, /patchbay\/lib\/x\.js/);
  assert.ok(found[0].fix);
  assert.deepEqual(crossModImports('mods/patchbay-chat/agents/claude.js', 'import "../lib.js";\nimport "gpui-kit";\n'), []);
});

test('cross-mod-import: require() in a bin script', () => {
  const text = '#!/usr/bin/env node\nconst a = require("../lib/beside.js");\nconst b = require("../../patchbay-chat/lib.js");\n';
  assert.deepEqual(crossModImports('mods/patchbay/bin/patchbay-x', text).map((f) => f.line), [3]);
});

test('cross-mod-import: a computed import() or require() fails closed, a require() with no argument at the call itself; export without a source is fine', () => {
  const text = 'const a = await import(name);\nconst b = require(`../${dir}/x.js`);\nconst c = require();\nexport { a, b, c };\nconst d = await import(`./lib.js`);\n';
  const found = crossModImports('mods/patchbay-chat/main.js', text);
  assert.deepEqual(found.map((f) => f.line), [1, 2, 3]);
  assert.match(found[0].message, /computed/);
  assert.match(found[0].fix, /literal/);
});

const lines = (text) => agentKindBranches('mods/patchbay-chat/main.js', text).map((f) => f.line);
test('agent-kind-branch: comparisons and cases (as before)', () => {
  assert.deepEqual(lines('if (kind === "claude") a();\nif ("codex" !== this.kind) b();\nswitch (k) { case "opencode": c(); }\nconst n = kind === "other";\n'), [1, 2, 3]);
  const [found] = agentKindBranches('mods/patchbay-chat/main.js', 'if (kind === "claude") a();\n');
  assert.equal(found.check, 'agent-kind-branch');
  assert.match(found.fix, /adapterFor/);
  assert.match(found.message, /compares/);
});
test('agent-kind-branch: a name table, in the chat or imported from agents/', () => {
  assert.deepEqual(lines('const m = { claude: 1, "codex": 2 }[kind];\nclass C { codex() {} }\n'), [1, 1, 2]);
  assert.deepEqual(lines('import { NAMES } from "./agents/index.js";\nconst n = NAMES[kind];\nconst x = NAMES.codex;\n'), [2, 3]);
});
test('agent-kind-branch: .includes("codex"), a template, a regex on the kind', () => {
  assert.deepEqual(lines('k.includes("codex");\nconst t = `claude`;\n/^(claude|codex)(\\.js)?$/.test(k);\nnew RegExp("gemini|pi");\nconst ok = /^claude-([a-z]+)/;\n'), [1, 2, 3, 4]);
});
test('agent-kind-branch: a flag or helper named after an agent', () => {
  assert.deepEqual(lines('const isCodex = 1;\nfunction claudeUser() {}\nconst LIST_CODEX = 2;\nconst pid = 1, pick = 2, api = 3, r = Math.PI;\n'), [1, 2, 3]);
});
test('agent-kind-branch: a two-letter all-caps word is an acronym (TWO_PI, toPI) and an all-caps word keeps a plural s (PIDs), so neither names an agent; agent-named flags still do', () => {
  assert.deepEqual(lines('const PIDs = 1, childPIDs = 2, TWO_PI = 3;\nfunction getPIDs() {}\nconst toPI = 4;\n'), []);
  assert.deepEqual(lines('const api = 1, pid = 2, pick = 3, pipe = 4, spinner = 5, epic = 6, PIN = 7, UIs = 8;\n'), []);
  assert.deepEqual(lines('const isCodex = 1;\nconst codexMode = 2;\nconst CLAUDE_FLAGS = 3;\nconst isPi = 4;\n'), [1, 2, 3, 4]);
});
test('agent-kind-branch: importing one agent\'s files directly, not through adapterFor', () => {
  assert.deepEqual(lines('import cx from "./agents/codex/index.js";\nimport { read } from "./agents/claude/log.js";\nexport * from "./agents/gemini.js";\nconst m = await import("./agents/pi/index.js");\nimport { adapterFor } from "./agents/index.js";\nimport { flag } from "./agents/flags.js";\n'), [1, 2, 3, 4]);
  assert.match(agentKindBranches('mods/patchbay-chat/main.js', 'import cx from "./agents/codex/index.js";\n')[0].message, /adapterFor/);
  assert.deepEqual(agentKindBranches('mods/patchbay-chat/agents/index.js', 'import codex from "./codex/index.js";\n'), []);
});
test('agent-kind-branch: RegExp() without new, private and field class members, X.y[kind], a namespace import', () => {
  assert.deepEqual(lines('RegExp("^codex$");\nclass A { #codex = 1; codex = 2; }\nimport * as T from "./agents/index.js";\nimport { NAMES } from "./agents/busy.js";\nconst a = T[kind], b = NAMES.byKind[kind];\n'), [1, 2, 2, 5, 5]);
});
test('agent-kind-branch: the name in any case is still the name; a longer string (Claude Code) is not a name', () => {
  assert.deepEqual(lines('if (ad.name === "Codex") a();\nconst n = kind !== "CLAUDE";\nswitch (k) { case "OpenCode": b(); }\nconst t = `Codex`;\nconst o = { Gemini: 1 };\n'), [1, 2, 3, 4, 5]);
  assert.deepEqual(lines('const s = "Claude Code", n = "Codex CLI";\n'), []);
});
test('agent-kind-branch: a literal index on an agents/ import is no kind lookup, a computed one is', () => {
  assert.deepEqual(lines('import { STEPS } from "./agents/steps.js";\nconst a = STEPS[0], b = STEPS["first"], c = STEPS.list[1];\n'), []);
  assert.deepEqual(lines('import { STEPS } from "./agents/steps.js";\nconst a = STEPS[kind], b = STEPS[i + 1], c = STEPS[`x`];\n'), [2, 2, 2]);
});
test('agent-kind-branch: comments, other strings, agents/, other mods and tests are left alone', () => {
  assert.deepEqual(lines('// kind === "claude"\nconst s = "Claude Code", p = "~/.claude/x", k = "slash.codex";\n'), []);
  for (const p of ['mods/patchbay-chat/agents/claude/config.js', 'mods/patchbay/main.js']) assert.deepEqual(agentKindBranches(p, 'const x = { claude: 1 };\n'), []);
  assert.equal(sourceFiles(root).find((f) => f.path === 'mods/patchbay-chat/test/kinds.test.js')?.kind, 'test');
});

test('agent-kind-branch: a node two rules match (a string key) is reported once', () => {
  assert.deepEqual(lines('const o = { "codex": 1 };\n'), [1]);
});
test('agent-kind-branch: a member name counts only as written in lowercase (obj.pi is the agent, Math.PI is not)', () => {
  assert.deepEqual(lines('const r = Math.PI, s = obj.pi;\n'), [1]);
  assert.match(agentKindBranches('mods/patchbay-chat/main.js', 'const s = obj.pi;\n')[0].message, /key or member name/);
});

test('ast: a node script in mods/*/bin/ parses as CommonJS (a top-level return), a mod file as a module', () => {
  assert.doesNotThrow(() => walk('mods/patchbay/bin/patchbay-x', '#!/usr/bin/env node\nif (process.argv[2]) return;\n', {}));
  assert.throws(() => walk('mods/patchbay/lib/x.js', 'if (process.argv[2]) return;\n', {}), /parse/);
  assert.doesNotThrow(() => walk('mods/patchbay/lib/x.js', "import { a } from './a.js';\nexport const b = a;\n", {}));
});

test('arch: a file that does not parse is an error, not a clean file', () => {
  assert.throws(() => agentKindBranches('mods/patchbay-chat/main.js', 'if (kind === "claude" {'), /parse/);
});

test('finding checks: within their debt; the strict ones (agent-kind-branch, cross-mod-import, t-key, cyrillic-literal, no-comment) at zero, with no debt', () => {
  assert.deepEqual([...STRICT].sort(), ['agent-kind-branch', 'cross-mod-import', 'cyrillic-literal', 'no-comment', 't-key']);
  assert.equal(checkOf('agent-kind-branch').collect(root).length, 0);
  const findings = CHECKS.filter((c) => !c.strict).flatMap((c) => c.collect(root));
  assert.deepEqual(findingIssues(findings, debt.findings), []);
  for (const id of STRICT) {
    assert.deepEqual(checkOf(id).collect(root), [], `${id} is strict: fix the code`);
    for (const [file, checks] of Object.entries(debt.findings)) assert.ok(!(id in checks), `${file}: ${id} is strict and takes no debt`);
  }
});

test('knownChecks: the base\'s check ids and the strict ones', () => {
  const known = knownChecks(root);
  for (const id of STRICT) assert.ok(known.has(id));
  assert.ok(!known.has('some-new-check'));
});

test('arch checks: findings debt only shrinks against the base', () => {
  const base = atBase(root, 'quality/debt.json');
  const before = base && JSON.parse(base).findings;
  assert.deepEqual(growthIssues(before ?? null, debt.findings, 'findings', { known: knownChecks(root), renames: renames(root) }), []);
});
