import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { markdownHtml } from '../tools/preview/dom-stub.mjs';

test('markdownHtml: a paragraph keeps its line break as <br>', () => {
  assert.equal(markdownHtml('a\nb'), '<p class="mdp">a<br>b</p>');
});

test('markdownHtml: headings 1 and 3', () => {
  assert.equal(markdownHtml('# T'), '<h1 class="mdh">T</h1>');
  assert.equal(markdownHtml('### T3'), '<h3 class="mdh">T3</h3>');
});

test('markdownHtml: an unordered and an ordered list', () => {
  assert.equal(markdownHtml('- a\n- b'), '<ul class="mdl"><li>a</li><li>b</li></ul>');
  assert.equal(markdownHtml('1. a\n2) b'), '<ol class="mdl"><li>a</li><li>b</li></ol>');
});

test('markdownHtml: a table drops its separator row and heads its first row', () => {
  assert.equal(
    markdownHtml('| h | i |\n|---|---|\n| 1 | 2 |'),
    '<table class="mdt"><tr><th>h</th><th>i</th></tr><tr><td>1</td><td>2</td></tr></table>',
  );
});

test('markdownHtml: a quote of two lines', () => {
  assert.equal(markdownHtml('> q1\n> q2'), '<blockquote class="mdq">q1<br>q2</blockquote>');
});

test('markdownHtml: a fence escapes what is in it', () => {
  assert.equal(markdownHtml('```\n<b>&\n```'), '<pre class="mdpre">&lt;b&gt;&amp;</pre>');
});

test('markdownHtml: inline code, bold, italic and a link', () => {
  assert.equal(
    markdownHtml('`c` **b** *i* [x](u)'),
    '<p class="mdp"><code class="mdc">c</code> <b>b</b> <i>i</i> <a class="mda">x</a></p>',
  );
});

test('markdownHtml: a heading is followed by a paragraph, a list right under a paragraph, blank lines between blocks', () => {
  assert.equal(markdownHtml('### T3\ntext'), '<h3 class="mdh">T3</h3><p class="mdp">text</p>');
  assert.equal(markdownHtml('para\n- l'), '<p class="mdp">para</p><ul class="mdl"><li>l</li></ul>');
  assert.equal(
    markdownHtml('# H\npara\n- l\n\npara2\n\n\npara3\ntext\n1. one'),
    '<h1 class="mdh">H</h1><p class="mdp">para</p><ul class="mdl"><li>l</li></ul><p class="mdp">para2</p>'
      + '<p class="mdp">para3<br>text</p><ol class="mdl"><li>one</li></ol>',
  );
});

test('markdownHtml: nothing in, nothing out', () => {
  assert.equal(markdownHtml(''), '');
  assert.equal(markdownHtml(null), '');
});

const STUB_URL = new URL('../tools/preview/dom-stub.mjs', import.meta.url).href;
const markdownInChildWithTimeout = (md) => execFileSync(process.execPath, ['--input-type=module', '-e',
  `const { markdownHtml } = await import(${JSON.stringify(STUB_URL)}); process.stdout.write(markdownHtml(${JSON.stringify(md)}));`],
{ timeout: 5000, encoding: 'utf8' });

test('markdownHtml: a heading with leading blanks is a heading', () => {
  assert.equal(markdownInChildWithTimeout('  # Title'), '<h1 class="mdh">Title</h1>');
});

test('markdownHtml: an indented heading between two paragraphs splits them (a line that ends a paragraph always starts a block; once it did not and markdownHtml never returned)', () => {
  assert.equal(markdownInChildWithTimeout('text\n  # Title\nmore'),
    '<p class="mdp">text</p><h1 class="mdh">Title</h1><p class="mdp">more</p>');
});

test('markdownHtml: up to three spaces before # make a heading; a tab or four spaces do not (CommonMark: an indented code line)', () => {
  assert.equal(markdownInChildWithTimeout('\t# T'), '<p class="mdp">\t# T</p>');
  assert.equal(markdownInChildWithTimeout('    # T'), '<p class="mdp">    # T</p>');
  assert.equal(markdownInChildWithTimeout('text\n    # T\nmore'), '<p class="mdp">text<br>    # T<br>more</p>');
  assert.equal(markdownInChildWithTimeout('   # T'), '<h1 class="mdh">T</h1>');
});

test('markdownHtml: a lone # is an empty heading, #T is text', () => {
  assert.equal(markdownInChildWithTimeout('#'), '<h1 class="mdh"></h1>');
  assert.equal(markdownInChildWithTimeout('text\n#\nmore'), '<p class="mdp">text</p><h1 class="mdh"></h1><p class="mdp">more</p>');
  assert.equal(markdownInChildWithTimeout('#T'), '<p class="mdp">#T</p>');
});
