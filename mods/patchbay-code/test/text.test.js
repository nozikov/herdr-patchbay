import { test } from "node:test";
import assert from "node:assert/strict";
import { viewFor, isMarkdown, linkTarget, mdParts, VIEW_KEY, PREVIEW_MAX, lineRange, langOf, clip } from "../lib/text.js";
import { mdParts as chatParts } from "../../patchbay-chat/md-parts.js";

test("viewFor: only markdown has a view; Preview unless Source was chosen", () => {
  assert.equal(viewFor("/a/README.md", null), "preview");
  assert.equal(viewFor("/a/notes.markdown", undefined), "preview");
  assert.equal(viewFor("/a/NOTES.MD", "source"), "source");
  assert.equal(viewFor("/a/x.md", "preview"), "preview");
  assert.equal(viewFor("/a/x.md", "junk"), "preview");
  assert.equal(viewFor("/a/main.js", "preview"), null);
  assert.equal(viewFor("/a/notes.txt", null), null);
  assert.equal(viewFor("/a/md", null), null);
  assert.equal(viewFor("/a/.md/file", null), null);
  assert.equal(viewFor(null, null), null);
  assert.equal(isMarkdown("/a/b.md"), true);
  assert.equal(isMarkdown("/a/b.mdx"), false);
  assert.equal(VIEW_KEY("/a/b.md"), "mdview:/a/b.md");
});

test("viewFor: a page has a view of any size, Preview unless Source was chosen", () => {
  assert.equal(viewFor("/a/index.html", null, PREVIEW_MAX * 3), "preview");
  assert.equal(viewFor("/a/OLD.HTM", "source"), "source");
  assert.equal(viewFor("/a/page.htmlx", null), null);
});

test("viewFor: a markdown file over PREVIEW_MAX characters opens in Source with no switch, as Preview would draw too many elements; one of PREVIEW_MAX keeps Preview", () => {
  assert.equal(viewFor("/a/big.md", "preview", PREVIEW_MAX + 1), null);
  assert.equal(viewFor("/a/ok.md", null, PREVIEW_MAX), "preview");
});

test("linkTarget: http(s) to the browser, relative .md in the panel, the rest ignored", () => {
  const at = "/repo/docs/guide.md";
  assert.deepEqual(linkTarget("https://example.com/x?y=1#z", at), { kind: "browser", url: "https://example.com/x?y=1#z" });
  assert.deepEqual(linkTarget("http://example.com", at), { kind: "browser", url: "http://example.com" });
  assert.deepEqual(linkTarget("other.md", at), { kind: "panel", path: "/repo/docs/other.md" });
  assert.deepEqual(linkTarget("./sub/a.md#part", at), { kind: "panel", path: "/repo/docs/sub/a.md" });
  assert.deepEqual(linkTarget("../README.markdown?x", at), { kind: "panel", path: "/repo/README.markdown" });
  assert.deepEqual(linkTarget("../../../../up.md", at), { kind: "panel", path: "/up.md" });
  assert.deepEqual(linkTarget("my%20notes.md", at), { kind: "panel", path: "/repo/docs/my notes.md" });
  assert.deepEqual(linkTarget("main.js", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("#heading", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("/etc/abs.md", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("file:///etc/abs.md", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("mailto:a@b.c", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("javascript:alert(1)", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("ftp://x/y.md", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("bad%zz.md", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("", at), { kind: "ignore" });
  assert.deepEqual(linkTarget("x.md", null), { kind: "ignore" });
});

test("mdParts: the same as the chat's (patchbay-chat/md-parts.js), case for case", () => {
  const cases = [
    `Итог:\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n\`\`\`ts\nexport const S = 1\n\`\`\`\n\nВсё.`,
    "| A | B |\n|---|---|\n| 1 | 2 |",
    "```\nno lang\n```",
    "an ```inline``` fence is text",
    "",
    "# T\n\n```js\na\n\nb\n```\ntext\n```sh\nls\n```",
    "```js\nunclosed",
  ];
  for (const c of cases) assert.deepEqual(mdParts(c), chatParts(c), JSON.stringify(c));
  assert.deepEqual(mdParts("```js\na\n```"), [{ type: "code", lang: "js", code: "a" }]);
});


test("mdParts leaves a table as markdown: TextView.markdown draws GFM tables itself", () => {
  const table = "| A | B |\n|---|---|\n| 1 | 2 |";
  assert.deepEqual(mdParts(`intro\n\n${table}`), [{ type: "md", text: `intro\n\n${table}` }]);
});

test("mdParts edge cases: empty, no fence, an unclosed fence, two fences, CRLF left as is", () => {
  assert.deepEqual(mdParts(""), []);
  assert.deepEqual(mdParts(null), []);
  assert.deepEqual(mdParts("just text\n"), [{ type: "md", text: "just text" }]);
  assert.deepEqual(mdParts("a\n```js\nx"), [{ type: "md", text: "a\n```js\nx" }], "no closing fence: all markdown");
  assert.deepEqual(mdParts("```js\nx\n```\n\nmid\n\n```\ny\n```"), [
    { type: "code", lang: "js", code: "x" }, { type: "md", text: "mid" }, { type: "code", lang: "", code: "y" }]);
  assert.deepEqual(mdParts("a\r\n\r\n```js\r\nx\r\n```\r\n"), [{ type: "md", text: "a" }, { type: "code", lang: "js", code: "x\r" }], "the \\r stays in the code");
});

test("viewFor: a markdown file of exactly PREVIEW_MAX keeps the switch, one more drops it", () => {
  assert.equal(viewFor("/r/a.md", null, PREVIEW_MAX), "preview");
  assert.equal(viewFor("/r/a.md", "source", PREVIEW_MAX), "source");
  assert.equal(viewFor("/r/a.md", "source", PREVIEW_MAX + 1), null);
  assert.equal(viewFor("/r/a.md", null, 0), "preview");
});

test("linkTarget: a % that does not decode is ignored, one that does is decoded", () => {
  assert.deepEqual(linkTarget("a%.md", "/r/x.md"), { kind: "ignore" });
  assert.deepEqual(linkTarget("%E0%A4%A.md", "/r/x.md"), { kind: "ignore" });
  assert.deepEqual(linkTarget("a%20b.md#h", "/r/x.md"), { kind: "panel", path: "/r/a b.md" });
});

test("langOf: no extension is txt, LANG renames, others pass through", () => {
  assert.equal(langOf("Makefile"), "txt");
  assert.equal(langOf("a.ts"), "js");
  assert.equal(langOf("a.toml"), "yaml");
  assert.equal(langOf("a.markdown"), "md");
  assert.equal(langOf("a.rs"), "rust");
  assert.equal(langOf("a.b.c.vue"), "html");
});

test("clip cuts at max and puts the tail on its own line; a text that fits is as it is", () => {
  assert.equal(clip("abcdef", 3, "tail"), "abc\ntail");
  assert.equal(clip("abc", 3, "tail"), "abc");
  assert.equal(clip("", 3, "tail"), "");
});

test("lineRange: the whole line in UTF-16 offsets, the last line without a newline, and nothing past the end", () => {
  assert.deepEqual(lineRange("ab\ncd\nef", 2), { start: 3, end: 5 });
  assert.deepEqual(lineRange("ab\ncd", 2), { start: 3, end: 5 });
  assert.deepEqual(lineRange("ab", 1), { start: 0, end: 2 });
  assert.equal(lineRange("ab", 3), null);
  assert.equal(lineRange("ab", 0), null);
  assert.equal(lineRange("ab", null), null);
});
