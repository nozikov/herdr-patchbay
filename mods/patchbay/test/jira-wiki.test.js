import { test } from "node:test";
import assert from "node:assert/strict";
import { wikiToMarkdown as md } from "../lib/jira-wiki.js";

test("headings h1 to h6 become hashes", () => {
  assert.equal(md("h1. Title\nh3.   Sub"), "# Title\n### Sub");
  assert.equal(md("h7. nope"), "h7. nope");
});

test("lists nest by repeated marks and mixed marks follow the last one", () => {
  assert.equal(md("* a\n** b\n*** c\n* d"), "- a\n  - b\n    - c\n- d");
  assert.equal(md("# one\n## two\n# three"), "1. one\n  1. two\n1. three");
  assert.equal(md("*# deep"), "  1. deep");
});

test("bold is not a list and becomes double stars", () => {
  assert.equal(md("*bold* word"), "**bold** word");
  assert.equal(md("a *b c* d *e*"), "a **b c** d **e**");
  assert.equal(md("2 * 3 * 4"), "2 * 3 * 4");
});

test("italic becomes single stars and snake_case words stay", () => {
  assert.equal(md("an _italic_ word"), "an *italic* word");
  assert.equal(md("snake_case_name stays"), "snake_case_name stays");
});

test("inline monospace becomes backticks and shields its content", () => {
  assert.equal(md("run {{a_b *c*}} now"), "run `a_b *c*` now");
});

test("links with a text become markdown links, a link keeps its underscores", () => {
  assert.equal(md("see [the docs|https://x.com/a_b_c] ok"), "see [the docs](https://x.com/a_b_c) ok");
  assert.equal(md("[PROJ-1] stays"), "[PROJ-1] stays");
});

test("code and noformat blocks become fences and keep their content untouched", () => {
  assert.equal(md("a\n{code}\nh1. x *y*\n{code}\nb"), "a\n```\nh1. x *y*\n```\nb");
  assert.equal(md("{code:java}\nint a;\n{code}"), "```java\nint a;\n```");
  assert.equal(md("{noformat}\n* raw\n{noformat}"), "```\n* raw\n```");
  assert.equal(md("{code}\nuses ``` inside\n{code}"), "````\nuses ``` inside\n````");
});

test("an unclosed code macro stays text", () => {
  assert.equal(md("{code}\nnever closed"), "{code}\nnever closed");
});

test("quote blocks become quoted lines, single line and multi line", () => {
  assert.equal(md("{quote}one\ntwo{quote}"), "> one\n> two");
  assert.equal(md("{quote}\nsaid *so*\n{quote}"), "> said **so**");
});

test("unknown macros and html pass through as text", () => {
  assert.equal(md("{panel:title=x}\nbody\n{panel}"), "{panel:title=x}\nbody\n{panel}");
  assert.equal(md("<script>alert(1)</script>"), "<script>alert(1)</script>");
});

test("carriage returns are dropped and empty input gives an empty string", () => {
  assert.equal(md("a\r\nb"), "a\nb");
  assert.equal(md(null), "");
  assert.equal(md(undefined), "");
});
