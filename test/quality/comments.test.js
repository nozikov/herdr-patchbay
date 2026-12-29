import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { commentsCollect, htmlComments, jsComments, pythonComments, shellComments } from '../../tools/quality/checks/comments.mjs';
import { CHECKS, STRICT } from '../../tools/quality/checks/index.mjs';
import { fixture } from './kit.mjs';

const lines = (found) => found.map((c) => c.line);

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-comments-'));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test('jsComments: line, block and doc comments with their lines', () => {
  assert.deepEqual(lines(jsComments('mods/a/x.js', 'const a = 1; // x\n/* y */\n/** z */\nf();')), [1, 2, 3]);
});

test('jsComments: comment-looking text in strings, templates and regexes is not a comment', () => {
  const text = 'const s = "// no"; const t = `/* no */`; const r = /\\/\\//;';
  assert.deepEqual(jsComments('mods/a/x.js', text), []);
});

test('jsComments: a shebang on line 1 is allowed, elsewhere the file does not parse', () => {
  assert.deepEqual(jsComments('mods/a/bin/tool', '#!/usr/bin/env node\nrun();'), []);
  assert.throws(() => jsComments('mods/a/bin/tool', 'run();\n#!/usr/bin/env node\n'), /does not parse/);
});

fixture('commentsCollect: one finding per comment, with the line and where the knowledge goes', () => {
  const dir = repo({ 'mods/a/main.js': 'const a = 1; // x\n\n/* y\nz */\nf();\n' });
  const found = commentsCollect(dir);
  assert.equal(found.length, 2);
  assert.deepEqual(lines(found), [1, 3]);
  for (const finding of found) {
    assert.equal(finding.check, 'no-comment');
    assert.equal(finding.file, 'mods/a/main.js');
    assert.ok(finding.message);
    assert.match(finding.fix, /a name, a constant, a small function/);
    assert.match(finding.fix, /test named by it/);
    assert.match(finding.fix, /docs\//);
  }
});

fixture('commentsCollect: every JS file kind is read', () => {
  const dir = repo({
    'mods/a/main.test.js': '// t\n',
    'test/b.test.js': '// t\n',
    'mods/patchbay/lib/locales/x.js': '// l\nexport default {};\n',
    'test/fixtures/f.js': '// f\n',
    'mods/a/vendor/v.js': '// v\n',
    'mods/a/bin/tool': '#!/usr/bin/env node\n// n\nrun();\n',
    'mods/a/ok.js': 'export const ok = 1;\n',
  });
  const files = commentsCollect(dir).map((f) => f.file).sort();
  assert.deepEqual(files, [
    'mods/a/bin/tool', 'mods/a/main.test.js', 'mods/a/vendor/v.js',
    'mods/patchbay/lib/locales/x.js', 'test/b.test.js', 'test/fixtures/f.js',
  ]);
});

fixture('commentsCollect: a file that does not parse is an error', () => {
  const dir = repo({ 'mods/a/bad.js': 'const = ;\n' });
  assert.throws(() => commentsCollect(dir), /does not parse/);
});

test('shellComments: only a real # that starts a word is a comment', () => {
  const text = '#!/bin/zsh\n# a\necho "#x" \'#y\' $# ${#a[@]} ${v#p} a#b  # c\ncat <<EOF\n# body\nEOF\ncat <<\'E\'\n# body\nE\n  # d\n';
  assert.deepEqual(lines(shellComments(text)), [2, 3, 10]);
});

test('shellComments: quotes, substitutions and an indented here-document end', () => {
  assert.deepEqual(lines(shellComments('x="$(echo "#a" # b\n)"\ncat <<-E\n\t# in\n\tE\n# out\n')), [1, 6]);
  assert.deepEqual(lines(shellComments('echo $(date) # c\nfoo;# d\n')), [1, 2]);
});

test('shellComments: a case pattern a) inside $(...) does not close the substitution', () => {
  assert.deepEqual(lines(shellComments('y="$(case $a in a) echo " # q";; esac)"\n# real\n')), [2]);
  assert.deepEqual(lines(shellComments('x=$(case $a in\n  a|b) echo 1;;\n  *) echo $(date) # c\n;;\nesac) # d\n')), [3, 5]);
});

test('shellComments: case counts only where a command starts, so a word case in a substitution does not swallow its close', () => {
  assert.deepEqual(lines(shellComments('y="$(echo in case of)"\n# hidden\n')), [2]);
  assert.deepEqual(lines(shellComments('y="$(echo; case $a in a) echo 1;; esac)" # c\n')), [1]);
  assert.deepEqual(lines(shellComments('y=$(if x; then case $a in a) echo " # q";; esac; fi)\n# real\n')), [2]);
  assert.deepEqual(lines(shellComments('y="$(echo esac)"\n# hidden\n')), [2]);
});

test('shellComments: an unterminated here-document is an error naming the word and the line', () => {
  assert.throws(() => shellComments('echo a\ncat <<E\nbody\n'), /unterminated here-document E opened at line 2/);
  assert.throws(() => shellComments('cat <<E'), /unterminated here-document E opened at line 1/);
  assert.deepEqual(lines(shellComments('cat <<E\nbody\nE')), []);
});

test('htmlComments: a script body is read as JavaScript and a style body as CSS, with their lines in the page', () => {
  assert.deepEqual(lines(htmlComments('<p>a</p>\n<script>\nlet a = "// no";\n// yes\n/* too */\n</script>')), [4, 5]);
  assert.deepEqual(lines(htmlComments('<style>\na{b:"/* no */"}\n/* yes */\n</style>')), [3]);
  assert.deepEqual(lines(htmlComments('<style>a{}/* one */b{}/* two */</style>')), [1, 1]);
  assert.deepEqual(lines(htmlComments('<script type="application/json">{"a": 1}</script>\n<script type="module">// m\n</script>')), [2]);
  assert.deepEqual(lines(htmlComments('<script src="x.js"></script>')), []);
  assert.deepEqual(lines(htmlComments('<script type="">// x</script>')), [1]);
  assert.deepEqual(lines(htmlComments('<script data-type="x">// x</script>')), [1]);
});

test('htmlComments: a script body that does not parse is an error naming the line', () => {
  assert.throws(() => htmlComments('<p>\n<script>\nlet = ;\n</script>'), /<script> opened at line 2 does not parse/);
});

fixture('commentsCollect: a comment inside a script or style of an html file is found; a bad script names the file', () => {
  const dir = repo({ 'tools/p/a.html': '<style>\n/* s */\n</style>\n<script>\n// j\n</script>\n', 'tools/p/b.html': '<script>let = ;</script>\n' });
  assert.throws(() => commentsCollect(dir), /quality: tools\/p\/b\.html: <script> opened at line 1 does not parse/);
  const ok = repo({ 'tools/p/a.html': '<style>\n/* s */\n</style>\n<script>\n// j\n</script>\n' });
  assert.deepEqual(commentsCollect(ok).map((f) => [f.file, f.line]), [['tools/p/a.html', 2], ['tools/p/a.html', 5]]);
});

test('htmlComments: an unterminated <!-- is an error naming the line', () => {
  assert.throws(() => htmlComments('<p>a</p>\n<!-- open\n<p>b</p>'), /unterminated <!-- opened at line 2/);
});

fixture('commentsCollect: an unterminated here-document or <!-- names the file and the line', () => {
  assert.throws(() => commentsCollect(repo({ 'scripts/a.sh': 'echo a\ncat <<E\nbody\n' })), /quality: scripts\/a\.sh: unterminated here-document E opened at line 2/);
  assert.throws(() => commentsCollect(repo({ 'tools/p/a.html': '<p>\n<!-- x\n' })), /quality: tools\/p\/a\.html: unterminated <!-- opened at line 2/);
});

test('pythonComments: a # in a string is not a comment, a shebang is allowed', () => {
  assert.deepEqual(lines(pythonComments('#!/usr/bin/env python3\nx = "#no"  # yes\n# also\n')), [2, 3]);
});

test('htmlComments: a <!-- inside script or style does not count', () => {
  assert.deepEqual(lines(htmlComments('<p>a</p>\n<!-- x\ny -->\n<script>"<!-- no"</script>')), [2]);
  assert.deepEqual(lines(htmlComments('<style>a{b:c}</style>\n<!-- c -->')), [2]);
});

fixture('commentsCollect: shell, python and html files under their roots', () => {
  const dir = repo({
    'scripts/a.sh': '#!/bin/sh\n# s\n',
    'mods/a/bin/tool': '#!/bin/sh\n# t\n',
    'mods/a/x.py': '# p\n',
    'tools/p/a.html': '<!-- h -->\n',
    'docs/a.html': '<!-- no -->\n',
  });
  const files = commentsCollect(dir).map((f) => f.file).sort();
  assert.deepEqual(files, ['mods/a/bin/tool', 'mods/a/x.py', 'scripts/a.sh', 'tools/p/a.html']);
});

fixture('commentsCollect: without python3 a .py file is an error, not a pass', () => {
  const dir = repo({ 'mods/a/x.py': '# p\n' });
  const bin = mkdtempSync(join(tmpdir(), 'pb-nopython-'));
  symlinkSync(execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), join(bin, 'git'));
  const script = `import { commentsCollect } from ${JSON.stringify(new URL('../../tools/quality/checks/comments.mjs', import.meta.url).href)};`
    + ` commentsCollect(${JSON.stringify(dir)});`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: bin }, encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /python3 is needed/);
});

test('no-comment is registered and strict: zero comments, no debt', () => {
  const check = CHECKS.find((c) => c.id === 'no-comment');
  assert.equal(check.collect, commentsCollect);
  assert.equal(check.strict, true);
  assert.ok(STRICT.has('no-comment'));
});
