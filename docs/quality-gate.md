# Quality gate: design notes

CLAUDE.md ("Quality gate") says what fails and how to work with the gate. This file keeps what the gate's code and
tests cannot say by themselves: why a part exists, how the parts fit, and what a check cannot see. The behaviour is
pinned by `test/quality/*`; a test's name gives the reason for what it pins.

## One list of files

Every check reads the same list, built in `tools/quality/lib/files.mjs`: what git tracks or would add (tracked, plus
untracked but not ignored), so a new file counts before `git add`. A file gone from disk and a nested repository
(`git ls-files` shows it as `dir/`) are not on it.

- `EXCLUDED`: dependencies, and other checkouts and tool state that can sit inside this one: Claude Code's worktrees
  (`.claude`), `.worktrees/`, the superpowers ledger (`.superpowers`). `eslint.config.js` ignores the same list.
- Kinds: `exempt` (the locales, test fixtures), `test` (anything under a `test/` folder), `code` (the rest). The
  policy ranks them `exempt < test < code`, so a file may move only to a stricter kind.
- `mods/*/bin/`: a file there is a node script when its first line is a node shebang, whatever its name; it is code
  for every check and parses as CommonJS. The others there (shell, or Python by the shebang) are scripts for the
  `no-comment` check only. ESLint's pattern for them is `mods/*/bin/?*`, because ESLint does not add files to the
  lint set from a pattern that ends in `/*`; the non-node ones (`binOthers`) are ignored by name.
- `VENDORED` (`mods/*/vendor`): third-party code a script copies in and nobody edits (Pele, by
  `tools/vendor-pele.mjs`). It is left out of ESLint, the size limit and the duplication scan only; it stays a
  code source for every finding check.
  A mod cannot import from `node_modules` at run time, so the chat imports Pele only from `./vendor/pele/`. The
  script copies Pele's core, the diagrams the chat draws (`DIAGRAMS`), every chunk they import, its LICENSE, and a
  VERSION that says what was copied from where. To update: change the pin in `package.json`, `npm ci`, then
  `npm run vendor:pele`. The script is adapted from harns's `scripts/vendor-pele.mjs` (MIT, see
  `mods/patchbay-chat/NOTICE`). `test/vendor-pele.test.js` checks that every file of the vendored Pele equals what the
  script copies from `node_modules/pele` (its `dist/esm` files, its LICENSE) and that `VERSION` names the pinned
  version; it does not import the tool, which rewrites the folder when it runs.

## Finding checks

A finding check reads the AST, through ESLint's own parser (espree) driven by a throwaway rule
(`tools/quality/lib/ast.mjs`). So a comment is never mistaken for code, a bin script parses as CommonJS, and a file
that does not parse is an error rather than a clean file. Without `node_modules` the gate says `run npm ci`.

A finding is `{ file, line, check, message, fix }`; its debt is counted per file and check in `quality/debt.json`.
`knownChecks` reads the base's copy of `checks/index.mjs`: only an id the base does not have is new for
`QUALITY_NEW_RULES`.

- `cross-mod-import`: Herdr does not let a mod load another mod's files, so shared code is copied
  (`quality/copies.json`). A relative import out of the mod's folder fails; so does a computed `import()` or
  `require()`, which the check cannot follow (it fails closed).
- `agent-kind-branch`: agent-specific knowledge lives behind `adapterFor` (`mods/patchbay-chat/agents/`), so the chat
  outside `agents/` never names an agent: no comparison or `case` with a name, no name as a string, key, class member
  or member name, no regex alternative, no identifier with the name as a word (`isCodex`), no index into a table
  imported from `agents/`, no import of one agent's own files. Out of its reach, left to review: a table from
  `agents/` read with a method (`NAMES.get(kind)`) or through an alias (`const t = NAMES; t[kind]`), and a computed
  `import()` (which `cross-mod-import` fails anyway).
- Locale parity (`localeKeyIssues`): every locale has `en.js`'s keys, no other, none twice, with the same
  `{placeholders}`. A value may be a string literal or a module-level `const NAME = "text"`; anything the check
  cannot read is reported, not guessed. A locale may be split by area like code: a part file `<lang>-<area>.js`
  (`PART`, same folder) holds plain keys and is imported by default and spread (`...area`) into `<lang>.js`; its keys
  count as that language's, with their own file and line in the messages. A file is a part only when an existing
  `<lang>.js` spreads it; any other file (`pt-br.js`, an orphan `de-x.js`, a part nobody spreads) is checked as a
  language of its own, as before, so no file goes unchecked. A spread of a file that does not exist is an issue, and so is any spread inside a part file (parts stay flat); any
  other spread is still reported. Part files are locales for every check (`files.mjs` `EXEMPT`); ESLint's 300-line limit holds for each.
- `t-key`: every literal key of `t()` / `tr()` in `mods/patchbay` is in `en.js`; a `prefix.${x}` key needs some key
  with that prefix.
- `cyrillic-literal`: Russian words in code belong in the locales. Words that are data (tracker column names, agent
  prompts) are listed in `quality/text-data.json`, each with its reason. A `.json` file is data too, so a line with
  Cyrillic in one counts, except in the preview's text catalogs (`tools/preview/text/`), test fixtures and
  `quality/text-data.json` itself.
- `no-comment` (strict: zero, no debt): a comment in a JS, shell, Python or HTML file fails; the rest of the rule is
  in CLAUDE.md. Out of its reach, left to review: a script embedded in a JS string (an `awk`, `sh -c`, `osascript`
  or `python3 -c` text in a template literal) is a string to the JS parser, so a `#` line inside it is not a comment
  token and is not found. Such scripts are kept comment-free by review.

## The ratchet

Debt only goes down (`tools/quality/lib/ratchet.mjs`). Each number is held to its ceiling in the debt files, and to
its value at the merge base with `main`. A file moved since the base is held to its old path's value: git pairs a
move by content, so a move with large edits is not seen as one (move first, edit after).

`QUALITY_NEW_RULES` admits only the new entries of a rule or check the base does not have at all (an ESLint rule on
in the base's config, a finding check of the base, a strict check all count as had). It never admits a growth of an
entry the base has, nor a file size or duplication. ESLint's suppressions file is `{ file: { rule: { count } } }`; the
ratchet reads it as `{ file: { rule: count } }`, so a rule is the last key of a path.

## The policy

The gate's own configuration is pinned against the base too, so that it is not loosened to turn the gate green
(`tools/quality/lib/policy.mjs`). The base's tree is extracted into a temporary folder with this checkout's
`node_modules` linked in; its `eslint.config.js` and its `files.mjs` are then applied to this checkout, once per run.
A base without `eslint.config.js` has nothing to compare with.

- `eslint.config.js`, resolved for every source file: a rule on at the base keeps its severity and options, a
  threshold may only go down, a linted file stays linted, `linterOptions` stay, no new global.
- `.jscpd.json`: `minTokens` / `minLines` only go down (dropping one is loosening), `path` and `format` only grow,
  `ignore` only shrinks, nothing else changes.
- `quality/text-data.json`: no new entry. `quality/copies.json`: no new `normalize` pair.
- `files.mjs`: every source file the base's copy lists is still listed, as no looser a kind.
- `files.mjs`: every script the base's `scriptFiles` reads for comments is still read, in the same language.
- `checks/index.mjs`: every check the base's `CHECKS` registers is still registered, and a strict one stays strict
  (the base's `CHECKS` is imported from its tree, like its `files.mjs`).

Tightening is always fine. A loosening that is meant is named in `QUALITY_ALLOW` (the ids the messages give) and is
let through with a warning. The ids: a rule name, `global:<name>`, `linterOptions`, a file path (an ignored file, a new
`quality/text-data.json` entry, a `files.mjs` change), `.jscpd.json`, a copy's id in `quality/copies.json`, and
`check:<id>` for a check dropped from `CHECKS` or no longer strict; several go in a comma list. The reason for a
loosening is written here, in this document, not in a comment next to the change.

Meant loosenings so far:
- `mods/patchbay-ports/lib/locales/en.js` and `ru.js` (`files.mjs` `EXEMPT`): the ports mod has its own locales, exempt
  as Patchbay's: like any `exempt` file they are out of the gate's size limit and out of every check that reads only
  code-kind files (`cyrillic-literal`, `cross-mod-import`, `agent-kind-branch`), which is what lets their Russian words
  live there. `no-comment` still reads them, ESLint lints them with its 300-line `max-lines`, and the locale checks
  (parity, placeholders, `t-key`) read them. The locale
  checks read them through `LOCALE_SETS`.
- `mods/patchbay-code/lib/locales/en.js` and `ru.js` (`files.mjs` `EXEMPT`): the code mod owns its translations,
  with the same classification and checks as the ports locales above. `LOCALE_SETS` checks
  parity, placeholders and translation keys.
- `mods/patchbay-disk/lib/locales/en.js` and `ru.js` (`files.mjs` `EXEMPT`): the disk mod owns its
  translations, with the same classification and checks as the ports locales above.

## debt:shrink

`npm run debt:shrink` (`tools/quality/debt-shrink.mjs`) lowers every ceiling in `quality/debt.json` to the fact,
drops what is gone or at zero, moves the entries of a file moved with `git mv`, and prunes `eslint-suppressions.json`.
It never raises a ceiling or adds an entry: new excess is printed and it exits 1. `--init` fills only the entries
that have no ceiling yet; a strict check never gets one. `--root <dir>` works on another checkout.

## The load budget

`quality/load-budget.json` is a ratchet of its own (`tools/perf/budget.mjs`): the load of idle Patchbay measured on
a counting host, held as the debt is. `debt:shrink` lowers it with the rest, and skips it in a checkout that has no
budget file. A meant raise is named `load:<counter>` in `QUALITY_ALLOW`. What is measured and how: `docs/performance.md`.

## ESLint configuration

- Globals: what the Herdr host (QuickJS) gives a mod's script beyond the language, probed with `herdr-app check`
  (gpui-shell 0.7.1). `setTimeout`, `setInterval`, `clearTimeout` and `require` exist there only as stubs that throw
  ("use cx.timer"), so they are left out and `no-undef` catches them.
- `sonarjs/no-duplicate-string` is off in tests: when it was measured, 162 of its 211 hits there were a test's
  repeated inputs and expected values, and a constant for each would hide what the assertion checks.
- The other deliberate options (`x == null`, an empty `catch`, a leading `_`, a shadowing `cx`, the two files that
  match control codes) are each pinned by a test in `test/quality/eslint.test.js` named by its reason.

## quality/no-raw-color

A colour written as a literal in drawing code ignores the light theme; colours come from `mods/patchbay/lib/tokens.js`
(`tk.color` in the sidebar, `ui.color` through `uiOf` in the other mods). Exempt: `tokens.js` itself, the dark copy
`FALLBACK` in a mod's `lib.js` (pinned equal to `tokens.js` by `test/quality/arch.test.js`), and fully transparent
`#0000` / `#00000000`, which means "no colour" (`kit.js` `NO_LINE` and its copies). A template is checked whole when
it has no `${}`, else by its head, since only `rgb(` / `hsl(` can be told from a head.

## The gate's own tests

### The run's environment

`test/quality/kit.mjs`: the run's gate settings (`QUALITY_ALLOW`, `QUALITY_BASE_REF`, `QUALITY_NEW_RULES`, as
`QUALITY_ALLOW=x npm test` gives them) and git's (`GIT_DIR` and the like, from a hook or `rebase -x`) are for this
checkout, not for a temporary repo or a unit case. A `fixture` test runs without them (the git and node the gate
spawns inherit `process.env`); a test of the checkout itself stays a plain `test`, so the run's settings reach it.

### Nested test runs

`envForIndependentTestRun` drops `NODE_TEST_CONTEXT`, which would make an inner `node --test` run report to the outer
one and exit 0.

### Without node_modules

`no-raw-color.test.js` imports ESLint with a catch: without `node_modules` the import itself fails, so it says what to
do (`run npm ci`) instead of `ERR_MODULE_NOT_FOUND`, as `ast.mjs` does.

## Snapshot pins of a split

A refactor that splits a module is guarded by a snapshot: the old behaviour, captured over many inputs on the code
before the split, is a fixture under `mods/<mod>/test/fixtures/`, and a test compares the code's output with it.
In `mods/patchbay/test` these are the `*-snapshot.mjs` modules (and `roles-trace.mjs`), whose `snapshot()` (or
`trace()`) the test calls, and the `*-cases.mjs` modules, whose `outputs()` the test calls. In `mods/patchbay-tabs`
and `mods/patchbay-pane` it is `test/render-snapshot.mjs` against `test/fixtures/render-calls.json`: for each scene
the builder calls `render()` makes and (tabs) what it ran on the way, then every handler it holds, called, with what each ran, opened (tabs) or posted (pane) and left in the view; the scenes reach every branch of render's body, its items and buttons.
In `mods/patchbay-chat` they are `test/rows-snapshot.mjs` against `test/fixtures/chat-rows.json` (every row's
id, kind, key, guess and band place in seven states of one conversation, made before the chat was split) and
`test/steps-snapshot.mjs` against `test/fixtures/steps.json` (`claudeStep` for every tool name and branch it knows,
unknown, MCP and `Object.prototype` names and no input, made before it became a table).

- A snapshot module run directly prints its fixture, so it is regenerated with one command form:
  `node --import ./mods/<mod>/test/stubs/hooks.mjs mods/<mod>/test/<module>.mjs > mods/<mod>/test/fixtures/<fixture>.json`.
  The hook only redirects the host's bare imports, so it is harmless for a module that needs no stubs. The fixture a
  module feeds is the one its test reads.
- A `*-cases.mjs` module has no main guard and prints nothing when run directly. Its fixture is its `outputs()`
  written as `JSON.stringify(outputs(), null, 1)` and a newline, for example:
  `node --input-type=module -e 'import { outputs } from "./mods/patchbay/test/tree-json-cases.mjs"; process.stdout.write(JSON.stringify(outputs(), null, 1) + "\n")' > mods/patchbay/test/fixtures/tree-json.json`
  (the same for `live-json-cases.mjs` and `live-json.json`). Diff the output with the fixture on the base first.
- A fixture is made only on the code before the split it guards, never on the changed code: check that commit out
  (or `git archive <base> mods/<mod>` into a scratch folder and copy the snapshot module in), run it there, and
  commit the output. The base is usually the parent of the commit that added the fixture
  (`git log --diff-filter=A -- <fixture>`); `tree-json.json` was regenerated on 0473cfb and `worlds-calls.json` on
  9fd7516 when cases were added.
- `board-json.json` has no snapshot module: it holds every `buildBoard` input of `tasks.test.js`,
  `tasks-window.test.js` and `tasks-start.test.js` with the board's JSON, captured before `buildBoard` was split
  (28e140b); its last two cases (case 27 with a working session, then with a session's program) were made on
  28e140b~. A Map or a Set in an input is written as `{ "$map": [[k, v]…] }` or `{ "$set": […] }`.
- Values are stored as JSON strings, because `deepEqual` ignores key order and the split must keep it.
- A drawing's builder calls are stored as their count and a sha256 of their JSON, so the fixture stays small. To see
  which calls differ, put the calls' JSON where the hash goes, run the module once on the base and once here, and
  diff the two outputs (the tab bar's and the pane header's `snapshot(true)` gives the parts unhashed for this).
  An edited text is stored as the span that changed (`changedSpan`: bytes kept at the start and the end, and what
  lies between), which is lossless and small.
- The code under test is called through one adapter per snapshot (as `merge` over `mergeSessions`), so a change of
  signature changes one line, not the cases.
- The seeded cases (a fixed `mulberry32` seed, so every run draws the same) are as few as still kill every mutant of
  the split that is not equivalent; adding a case is fine, cutting one needs a mutation run. Variants that differ
  from another only in layout (the settings editors' tab and one-line texts) are sampled at every 7th place.
- Every secret in a scene is fake (`fakeToken`), and the token store is a stand-in that only logs, so no real token
  reaches a scene or a fixture.
- A settings page scene sets its typed values after the first drawing, because the page binds its fields on that
  drawing and would wipe values set before it. A scene marked `drawnOnly` (a second language, or a state whose
  handlers another scene already reaches) records the drawing and no handlers.
