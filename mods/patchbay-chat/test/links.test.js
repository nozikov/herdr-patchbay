import { test } from "node:test";
import assert from "node:assert/strict";
import { webAddress, linksIn, withLinks } from "../links.js";

const TASK = "https://jira.example.com/browse/BOOK-417";
const chips = (text) => withLinks(text, new Set()).flatMap((p) => p.files);

test("only http and https addresses are links; a dash, another scheme, spaces, quotes and hidden signs are refused", () => {
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "-a", "--args", "ftp://x.com", "https://", "https://a b", "https://a.com/\u202Egnp", "https://a.com/\u0000", "https://a.com\\@b.com", " https://a.com", "ssh://a", "https://a.com/\n-b"]) {
    assert.equal(webAddress(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(webAddress(TASK), { url: TASK, site: "jira.example.com", rest: "/browse/BOOK-417", shown: TASK });
  assert.equal(webAddress("http://localhost:5173/").site, "localhost:5173");
});

test("the site is the one the browser goes to: not a name put before the at sign, not letters that only look Latin", () => {
  const masked = webAddress("https://github.com@evil.example/a");
  assert.equal(masked.site, "evil.example");
  const lookalike = webAddress("https://gіthub.com/a");
  assert.match(lookalike.site, /^xn--/);
  assert.match(lookalike.shown, /^https:\/\/xn--/);
});

test("a named link keeps its words in the text and gives a plate with the name and the site", () => {
  const [piece, ...more] = withLinks(`Wrote it into [BOOK-417](${TASK}), both lines are gone.`, new Set());
  assert.equal(more.length, 0);
  assert.equal(piece.text, `Wrote it into [BOOK-417](${TASK}), both lines are gone.`);
  assert.deepEqual(piece.files, [{ src: TASK, url: TASK, shown: TASK, name: "BOOK-417", note: "jira.example.com" }]);
});

test("a bare address inside a phrase shortens to its site, on a line of its own it gives way to the plate", () => {
  const [piece] = withLinks("Look here: https://git.example.com/book/pull/482.", new Set());
  assert.equal(piece.text, "Look here: [git.example.com](<https://git.example.com/book/pull/482>).");
  assert.deepEqual([piece.files[0].name, piece.files[0].note], ["git.example.com", "/book/pull/482"]);
  assert.deepEqual(withLinks("Look:\nhttps://a.example/b", new Set()).map((p) => [p.text, p.files.length]), [["Look:", 1]]);
});

test("a link's words that are another address do not name the plate", () => {
  assert.equal(chips("[https://bank.example](https://evil.example/x)")[0].name, "evil.example");
});

test("the same link gets one plate, and none when an earlier part of the answer has it", () => {
  assert.equal(chips(`[A](${TASK}) and [again](${TASK})\n\n${TASK}`).length, 1);
  assert.deepEqual(withLinks(`[A](${TASK})`, new Set([TASK])).flatMap((p) => p.files), []);
});

test("the plates of a list stand under the whole list, in its order", () => {
  const pieces = withLinks("So:\n- **[A](https://a.example/1):** one\n- [B](https://b.example/2): two\n\nAfter", new Set());
  assert.deepEqual(pieces.map((p) => p.files.map((f) => f.name)), [["A", "B"], []]);
});

test("addresses in code, in a code block and in a reference stay as they are", () => {
  for (const text of ["Call `https://api.example/v1`", "    https://api.example/v1", "[a]: https://a.example/x"]) assert.deepEqual(withLinks(text, new Set()), [{ text, files: [] }], text);
});

test("brackets of the address stay in it, brackets and signs of the sentence do not", () => {
  const urls = (text) => linksIn(text).map((l) => l.url);
  assert.deepEqual(urls("(see https://en.example/wiki/A_(b))"), ["https://en.example/wiki/A_(b)"]);
  assert.deepEqual(urls("**https://a.example/x**, <https://b.example/y>!"), ["https://a.example/x", "https://b.example/y"]);
  assert.deepEqual(urls("[w](https://en.example/wiki/A_(b))"), ["https://en.example/wiki/A_(b)"]);
  assert.equal(linksIn("<https://b.example/y>")[0].at, 0);
});

test("the name is plain words: no marks, no hidden signs, not longer than a line", () => {
  assert.equal(chips(`[**\`main\`** \u202Ebranch](${TASK})`)[0].name, "main branch");
  assert.equal(chips(`[${"a".repeat(300)}](${TASK})`)[0].name.length, 120);
});

test("a long answer full of signs is read at once", () => {
  const start = Date.now();
  linksIn(`${"[".repeat(20000)}https://a.example ${"[a](".repeat(5000)}${"(".repeat(20000)}`);
  assert.ok(Date.now() - start < 1000);
});

test("letters that grow when made small do not move a link, and capital letters in the scheme are still a link", () => {
  const [link] = linksIn(`İİİ see HTTPS://example.com/a`);
  assert.equal(link.url, "https://example.com/a");
  assert.equal(link.at, 8);
});
