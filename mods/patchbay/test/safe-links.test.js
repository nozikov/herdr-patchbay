import { test } from "node:test";
import assert from "node:assert/strict";
import { safeLinks } from "../lib/safe-links.js";
import * as D from "../lib/task-detail.js";

test("a link to anything but http or https keeps only its visible text", () => {
  assert.equal(safeLinks("[x](javascript:alert(1))"), "x");
  assert.equal(safeLinks("see [x](JaVaScript:alert(1)) now"), "see x now");
  assert.equal(safeLinks("[x](data:text/html,hi)"), "x");
  assert.equal(safeLinks("[x](/relative/path)"), "x");
  assert.equal(safeLinks("[*bold* text](vbscript:x)"), "*bold* text");
  assert.equal(safeLinks("[m](mailto:a@b.c)"), "m");
});

test("a link the readable pass cannot take apart is disarmed by escaping its bracket and parenthesis", () => {
  assert.equal(safeLinks("[x]( javascript:alert(1) \"t\")"), "[x]\\( javascript:alert(1) \"t\")");
  assert.equal(safeLinks("[x](<javascript:alert(1)>)"), "x");
  assert.equal(safeLinks("[x](<javascript:a b>)"), "[x]\\(&lt;javascript:a b>)");
  assert.equal(safeLinks("[a [b] c](javascript:1)"), "[a [b] c]\\(javascript:1)");
  assert.equal(safeLinks("[[x](javascript:1)](javascript:2)"), "[x]\\(javascript:2)");
});

test("an image never loads: it keeps only its alt text, whatever its address", () => {
  assert.equal(safeLinks("![pic](javascript:alert(1))"), "pic");
  assert.equal(safeLinks("![p](https://x.y/p.png)"), "p");
  assert.equal(safeLinks("![p](https://x.y/p.png \"t\")"), "p");
  assert.equal(safeLinks("![a [b]](https://x.y/p.png)"), "!\\[a [b]](https://x.y/p.png)");
  assert.equal(safeLinks("[![p](javascript:x)](https://x.y)"), "[p](https://x.y)");
});

test("http and https links stay links, with parentheses in the address", () => {
  for (const ok of ["[a](https://x.y/b_(c))", "[a](http://x.y)", "[a](HTTPS://x.y \"t\")", "[a](<https://x.y>)", "**[b](https://x.y)**"]) {
    assert.equal(safeLinks(ok), ok);
  }
});

test("an autolink to an unsafe scheme loses its angle bracket, whatever the case or encoding", () => {
  assert.equal(safeLinks("go <javascript:alert(1)> now"), "go &lt;javascript:alert(1)> now");
  assert.equal(safeLinks("<JaVaScRiPt:x>"), "&lt;JaVaScRiPt:x>");
  assert.equal(safeLinks("<mailto:a@b.c>"), "&lt;mailto:a@b.c>");
  assert.equal(safeLinks("go <https://x.y> now"), "go <https://x.y> now");
  assert.equal(safeLinks("<https://a](javascript:1)>"), "&lt;https://a]\\(javascript:1)>");
  assert.equal(safeLinks("<https://x.y/a_(b)?q=1#f>"), "<https://x.y/a_(b)?q=1#f>");
});

test("a scheme broken by whitespace, a control character or an entity is not http(s)", () => {
  assert.equal(safeLinks("[x](java\tscript:1)"), "[x]\\(java\tscript:1)");
  assert.equal(safeLinks("[x](\u0001javascript:1)"), "x");
  assert.equal(safeLinks("[x](&#106;avascript:1)"), "x");
  assert.equal(safeLinks("[x](jav&#x61;script:1)"), "x");
  assert.equal(safeLinks("[x](&#104;ttps://x.y)"), "x");
});

test("an address on the next line after the parenthesis is never trusted", () => {
  assert.equal(safeLinks("[x](\njavascript:1)"), "[x]\\(\njavascript:1)");
  assert.equal(safeLinks("[x](\n<javascript:1>)"), "[x]\\(\n&lt;javascript:1>)");
  assert.equal(safeLinks("[x](\nhttps://x.y)"), "[x]\\(\nhttps://x.y)");
});

test("a reference definition cannot exist, whatever its label or address", () => {
  assert.equal(safeLinks("[a][r]\n\n[r]: javascript:alert(1)\n[s]: https://x.y"), "[a][r]\n\n[r]\\: javascript:alert(1)\n[s]\\: https://x.y");
  assert.equal(safeLinks("[r\\]]: javascript:1\n\n[r\\]]"), "[r\\]]\\: javascript:1\n\n[r\\]]");
  assert.equal(safeLinks("[r\nx]: javascript:1\n\n[r x]"), "[r\nx]\\: javascript:1\n\n[r x]");
  assert.equal(safeLinks("[^1]: javascript:1"), "[^1]\\: javascript:1");
  for (const line of ["> [r]: javascript:x", "- [r]: javascript:x", "  * [r]: javascript:x", "1. [r]: javascript:x", "> > [r]: javascript:x"]) {
    assert.equal(safeLinks(`[a][r]\n${line}`), `[a][r]\n${line.replace("]:", "]\\:")}`, line);
  }
});

test("a code span spread over lines shields nothing: across a blank line, from a heading, or with a span split by a line break", () => {
  assert.equal(safeLinks("`a\n\n[x](javascript:1)\n\n`"), "`a\n\nx\n\n`");
  assert.equal(safeLinks("# a `\n[x](javascript:1) `"), "# a `\nx `");
  assert.equal(safeLinks("`a\nb ` [x](javascript:1) `c`"), "`a\nb ` x `c`");
  assert.equal(safeLinks("[q](https://x) `\n` [x](javascript:1)"), "[q](https://x) `\n` x");
});

test("inline code that opens and closes on one line is left as it is", () => {
  assert.equal(safeLinks("`List<String>` and `a[i](x)`"), "`List<String>` and `a[i](x)`");
  assert.equal(safeLinks("`[x](javascript:y)`"), "`[x](javascript:y)`");
  assert.equal(safeLinks("`<b>`"), "`<b>`");
  assert.equal(safeLinks("`` `<b>` ``"), "`` `<b>` ``");
  assert.equal(safeLinks("``a`b`` `<b>`"), "``a`b`` `<b>`");
  assert.equal(safeLinks("`$HOME` and `List<T>`"), "`$HOME` and `List<T>`");
  assert.equal(safeLinks("`[x](y)`\n==="), "`[x](y)`\n===");
  assert.equal(safeLinks("# `List<String>` [x](javascript:1)"), "# `List<String>` x");
  assert.equal(safeLinks("`a` <b> `c`"), "`a` &lt;b> `c`");
});

test("an unmatched backtick run is literal text: only a run of the same length closes a span", () => {
  assert.equal(safeLinks("`` ` [x](javascript:1) `"), "`` ` [x](javascript:1) `");
  assert.equal(safeLinks("`` [x](javascript:1) `"), "`` x `");
  assert.equal(safeLinks("` [x](javascript:1) ``"), "` x ``");
});

test("a backslash escapes a backtick outside code but not inside it", () => {
  assert.equal(safeLinks("\\` [x](javascript:1) `"), "\\` x `");
  assert.equal(safeLinks("`a\\` [x](javascript:1) `"), "`a\\` x `");
  assert.equal(safeLinks("`a\\`<img src=x onerror=1>`"), "`a\\`&lt;img src=x onerror=1>`");
});

test("a span that starts inside link text ends the link; a link around a span is still filtered", () => {
  assert.equal(safeLinks("[a `b](javascript:1)` c"), "[a `b](javascript:1)` c");
  assert.equal(safeLinks("[a`](javascript:1)`"), "[a`](javascript:1)`");
  assert.equal(safeLinks("[`a`](javascript:1)"), "[`a`]\\(javascript:1)");
  assert.equal(safeLinks("[`]`](javascript:x)"), "[`]`]\\(javascript:x)");
  assert.equal(safeLinks("`x`](javascript:1)"), "`x`]\\(javascript:1)");
  assert.equal(safeLinks("`a`![](x)`b`"), "`a`!\\[]\\(x)`b`");
});

test("a tag straddling a span boundary is escaped on the side outside the span", () => {
  assert.equal(safeLinks("<a href=\"`\">`"), "&lt;a href=\"`\">`");
  assert.equal(safeLinks("`<a href=\"`\">x</a>"), "`<a href=\"`\">x&lt;/a>");
  assert.equal(safeLinks("<a href=\"`\">` [x](javascript:1)"), "&lt;a href=\"`\">` x");
  assert.equal(safeLinks("<https://a`b> [x](javascript:1) `"), "&lt;https://a`b> [x](javascript:1) `");
});

test("a reference definition whose label or title holds backticks stays defused", () => {
  assert.equal(safeLinks("[a`b]: javascript:1 \"`\"\n\n[a`b]"), "[a`b]\\: javascript:1 \"`\"\n\n[a`b]");
  assert.equal(safeLinks("`map[k]: v`"), "`map[k]\\: v`");
});

test("after a kept link, a dollar sign or on a table row no later span is trusted, since the renderer may not see it as code", () => {
  assert.equal(safeLinks("[a](https://x \"`\") [x](javascript:1) `"), "[a](https://x \"`\") x `");
  assert.equal(safeLinks("[a](https://x\n\"`\") [x](javascript:1) `"), "[a](https://x\n\"`\") x `");
  assert.equal(safeLinks("[a](<https://x> \"`\") [x](javascript:1) `"), "[a](<https://x> \"`\") x `");
  assert.equal(safeLinks("![p](https://x \"`\") [x](javascript:1) `"), "!\\[p](https://x \"`\") x `");
  assert.equal(safeLinks("[a](\nhttps://x \"`\") [x](javascript:1) `"), "[a]\\(\nhttps://x \"`\") [x](javascript:1) `");
  assert.equal(safeLinks("$`$ [x](javascript:1) `"), "$`$ x `");
  assert.equal(safeLinks("| `a | [x](javascript:1) | b` |"), "| `a | x | b` |");
  assert.equal(safeLinks("see [doc](https://x) then `List<T>`"), "see [doc](https://x) then `List&lt;T>`");
  assert.equal(safeLinks("see [doc](https://x)\n\nthen `List<T>`"), "see [doc](https://x)\n\nthen `List<T>`");
});

test("links in headings, quotes, lists, tables and setext headings are filtered too", () => {
  assert.equal(safeLinks("# [x](javascript:1)"), "# x");
  assert.equal(safeLinks("> [x](javascript:1)"), "> x");
  assert.equal(safeLinks("- [x](javascript:1)"), "- x");
  assert.equal(safeLinks("| a |\n|---|\n| [x](javascript:1) |"), "| a |\n|---|\n| x |");
  assert.equal(safeLinks("[x](javascript:1)\n==="), "x\n===");
  assert.equal(safeLinks("Title\n---\n[x](javascript:1)"), "Title\n---\nx");
});

test("a fenced block is left as it is only when every fence in the text is a plain backtick fence", () => {
  assert.equal(safeLinks("```\n[x](javascript:y) <b>\n```"), "```\n[x](javascript:y) <b>\n```");
  assert.equal(safeLinks("Steps:\n```\n<b>[x](y)\n```"), "Steps:\n```\n<b>[x](y)\n```");
  assert.equal(safeLinks("``` a`b\n[x](javascript:1)\n```"), "``` a`b\nx\n```");
  assert.equal(safeLinks("```\nc\n`````\n[x](javascript:1)"), "```\nc\n`````\nx");
  assert.equal(safeLinks("  ```\nfoo\n```\n[x](javascript:1)\n```"), "  ```\nfoo\n```\nx\n```");
  assert.equal(safeLinks("~~~\n```\n~~~\n[x](javascript:1)\n```"), "~~~\n```\n~~~\nx\n```");
  assert.equal(safeLinks("- a\n  ```\n[x](javascript:1)"), "- a\n  ```\nx");
});

test("next to a table a fence counts only after a blank line, and after one that does not count no fence does", () => {
  assert.equal(safeLinks("|a|\n|-|\n```\n```\n```\n[x](javascript:1)\n```"), "|a|\n|-|\n```\n```\n```\nx\n```");
  assert.equal(safeLinks("|a|\n|-|\n\n```\n[x](y)\n```"), "|a|\n|-|\n\n```\n[x](y)\n```");
});

test("an autolink kept as it is can hold no control character and no bracket, so it hides nothing from the filter", () => {
  assert.equal(safeLinks("[a`b<https://x\u0001](javascript:1)>"), "[a`b&lt;https://x\u0001]\\(javascript:1)>");
  assert.equal(safeLinks("[r<https://x\u0001]:javascript:1>\n\n[r<https://x\u0001]>"), "[r&lt;https://x\u0001]\\:javascript:1>\n\n[r&lt;https://x\u0001]>");
  assert.equal(safeLinks("<https://x\u0001![p`q](https://e.x/p.png)>"), "&lt;https://x\u0001!\\[p`q](https://e.x/p.png)>");
  assert.equal(safeLinks("[a](<https:javascript:1>)"), "a");
  assert.equal(safeLinks("<https://x\u00a0](javascript:1)>"), "&lt;https://x\u00a0]\\(javascript:1)>");
  assert.equal(safeLinks("<https://x/\u0442>"), "&lt;https://x/\u0442>");
  assert.equal(safeLinks("[a `b`](<https:javascript:1>)"), "[a `b`]\\(&lt;https:javascript:1>)");
  assert.equal(safeLinks("[a](<https://x.y> \"t\")"), "[a](<https://x.y> \"t\")");
});

test("a fence line with whitespace other than spaces and tabs makes no block trusted", () => {
  assert.equal(safeLinks("```\nx\n```\u000b\n[x](javascript:1)\n```"), "```\nx\n```\u000b\nx\n```");
});

test("an email autolink cannot exist, so a backtick inside one cannot hide a link or a tag behind a code span", () => {
  const cases = [
    ["<1`@a.co>[x](javascript:1)`", "&lt;1`@a.co>[x](javascript:1)`"],
    ["<`@a.co>[x](javascript:1)`", "&lt;`@a.co>[x](javascript:1)`"],
    ["<~`@a.co>[x](javascript:1)`", "&lt;~`@a.co>[x](javascript:1)`"],
    ["<.`@a.co> [x](javascript:alert(1)) `", "&lt;.`@a.co> [x](javascript:alert(1)) `"],
    ["`a` <1`@a.co>[x](data:text/html,1)`", "`a` &lt;1`@a.co>[x](data:text/html,1)`"],
    ["- <1`@a.co>[x](vbscript:1)`", "- &lt;1`@a.co>[x](vbscript:1)`"],
    ["# h <1`@a.co>[x](javascript:1)`", "# h &lt;1`@a.co>[x](javascript:1)`"],
    ["<1`@a.co><img src=x onerror=alert(1)>`", "&lt;1`@a.co><img src=x onerror=alert(1)>`"],
    ["> <1`@a.co><iframe src=javascript:1>`", "> &lt;1`@a.co><iframe src=javascript:1>`"],
    ["<+`@a.co>![i](http://evil/p.png)`", "&lt;+`@a.co>![i](http://evil/p.png)`"],
  ];
  for (const [input, out] of cases) assert.equal(safeLinks(input), out, input);
  assert.equal(safeLinks("<1@a.co>"), "&lt;1@a.co>");
  assert.equal(safeLinks("<_x@a.co>"), "&lt;_x@a.co>");
});

test("raw HTML is never read as HTML: its tags are escaped, safe autolinks stay", () => {
  assert.equal(safeLinks("<a href=\"javascript:x\">y</a>"), "&lt;a href=\"javascript:x\">y&lt;/a>");
  assert.equal(safeLinks("<img src=x onerror=alert(1)>"), "&lt;img src=x onerror=alert(1)>");
  assert.equal(safeLinks("<!-- hidden -->"), "&lt;!-- hidden -->");
  assert.equal(safeLinks("a < b and <https://x.y>"), "a &lt; b and <https://x.y>");
  assert.equal(safeLinks("[x\\<https://a](javascript:1)>"), "[x\\<https://a]\\(javascript:1)>");
});

test("escaped brackets are not links; carriage returns become line breaks; anything else gives empty text", () => {
  assert.equal(safeLinks("\\[x](javascript:y)"), "\\[x]\\(javascript:y)");
  assert.equal(safeLinks("a [b] (c) ! [d"), "a [b] (c) ! [d");
  assert.equal(safeLinks("[a](https://x.y)\r\n[b](javascript:1)\r[c](javascript:2)"), "[a](https://x.y)\nb\nc");
  assert.equal(safeLinks(null), "");
});

test("ordinary markdown passes untouched", () => {
  const md = "# Head\n\nText with **bold**, _italic_ and `code`.\n\n- one\n- two\n  1. three\n\n> quote\n\n```js\nconst a = [x](y) <b>;\n```\n\n"
    + "| a | b |\n|---|---|\n| 1 | 2 |\n\nSee [docs](https://x.y/a_(b)) or <https://x.y>.";
  assert.equal(safeLinks(md), md);
});

test("all three trackers' bodies and comments go through the link filter", () => {
  const gh = D.parseGithubDetail({ data: { repository: { issue: { body: "[x](javascript:alert(1))", state: "OPEN", updatedAt: "2026-11-17T10:00:00Z",
    comments: { nodes: [{ author: { login: "a" }, createdAt: "2026-11-17T10:00:00Z", body: "[y](javascript:z)" }] } } } } });
  assert.equal(gh.body, "x");
  assert.equal(gh.comments[0].body, "y");
  const jira = D.parseJiraDetail({ fields: { description: "[x|javascript:alert(1)]", status: { name: "Open" }, updated: "2026-11-17T10:00:00Z",
    comment: { comments: [{ author: { displayName: "A" }, created: "2026-11-17T10:00:00Z", body: "[y|javascript:z]" }] } } });
  assert.equal(jira.body, "x");
  assert.equal(jira.comments[0].body, "y");
  const gl = D.parseGitlabDetail({ mr: { description: "[x](javascript:alert(1))", state: "opened", updated_at: "2026-11-17T10:00:00Z" },
    notes: [{ author: { name: "A" }, created_at: "2026-11-17T10:00:00Z", body: "[y](javascript:z)" }] });
  assert.equal(gl.body, "x");
  assert.equal(gl.comments[0].body, "y");
});

