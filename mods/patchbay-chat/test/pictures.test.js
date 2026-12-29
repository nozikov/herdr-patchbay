import { test } from "node:test";
import assert from "node:assert/strict";
import { splitPictures, namedFiles, quietPictures } from "../pictures.js";
import { mdParts } from "../md-parts.js";
import { hitsOf } from "../find.js";

const kinds = (text) => splitPictures(text).map((p) => (p.type === "md" ? p.text : p.refs.map((r) => r.src)));
const names = (text, taken) => namedFiles(text, taken).map((f) => f.src);

test("a picture on its own line becomes a picture in its place, neighbours together", () => {
  assert.deepEqual(kinds("Look:\n\n![a](/p/a.png)\n\n![b](</p/b c.png>)\n\nDone"), ["Look:", ["/p/a.png", "/p/b c.png"], "Done"]);
  assert.deepEqual(kinds('![a](shots/%D1%8F.png "title")'), [["shots/я.png"]]);
  assert.deepEqual(kinds("![a](file:///p/a.png)"), [["/p/a.png"]]);
});

test("a picture inside a sentence leaves its words there and is shown after the text", () => {
  assert.deepEqual(kinds("See ![the form](a.png) here"), ["See the form here", ["a.png"]]);
});

test("a picture from the net is never loaded by itself: it becomes a link, in Markdown and in HTML, and by reference", () => {
  assert.deepEqual(kinds("![chart](https://x.io/a.png)"), ["[chart](https://x.io/a.png)"]);
  assert.deepEqual(kinds("![](http://x.io/a.png)"), ["[http://x.io/a.png](http://x.io/a.png)"]);
  assert.deepEqual(kinds('<img alt="c" src="https://x.io/a.png">'), ["[c](https://x.io/a.png)"]);
  assert.deepEqual(kinds("![chart][ref]\n\n[ref]: https://x.io/a.png"), ["[chart][ref]\n\n[ref]: https://x.io/a.png"]);
  assert.deepEqual(kinds("![x](//x.io/a.png) ![y](data:image/png;base64,AA)"), ["x y"]);
  for (const text of ["![a](https://x/a.png)", "<img src='https://x/a.png'>", "<img\nsrc=https://x/a.png>", "![a][b]"]) assert.doesNotMatch(quietPictures(text), /!\[|<img/, text);
});

test("where a text is drawn without its pictures, their words stay where they were and are not said twice", () => {
  assert.equal(quietPictures("Show ![a](a.png) then\n![b](b.png)\nend"), "Show a then\nb\nend");
  assert.equal(quietPictures("no pictures\n\nat all"), "no pictures\n\nat all");
});

test("inline code and code blocks keep their pictures as text", () => {
  assert.deepEqual(kinds("write `![a](b.png)` so"), ["write `![a](b.png)` so"]);
  assert.deepEqual(mdParts("```md\n![a](b.png)\n```"), [{ type: "code", lang: "md", code: "![a](b.png)" }]);
});

test("files named in the words: rooted, relative, in code, in a link; not addresses, patterns or other files", () => {
  assert.deepEqual(names("Saved /p/a.png, see `out/b c.html` and `/p/с пробелом.html`. [open](/p/page.html) or index.html."),
    ["/p/a.png", "/p/с пробелом.html", "/p/page.html", "index.html"]);
  assert.deepEqual(names("https://x.io/a.png [x](https://x.io/b.html) *.png {a,b}.png $OUT/a.png main.js"), []);
  assert.deepEqual(names("/p/a.png and /p/a.png", []), ["/p/a.png"]);
  assert.deepEqual(names("/p/a.png", ["/p/a.png"]), []);
  assert.deepEqual(namedFiles("~/a.png b.png").map((f) => f.told), [true, false]);
});

test("a message naming a hundred files shows six pictures and three pages", () => {
  const got = namedFiles(Array.from({ length: 50 }, (_, i) => `/p/${i}.png /p/${i}.html`).join("\n"));
  assert.deepEqual([got.filter((f) => f.kind === "pic").length, got.filter((f) => f.kind === "page").length], [6, 3]);
});

test("a long hostile text is read in no time", () => {
  const at = performance.now();
  for (const text of ["![".repeat(15000), "<img ".repeat(10000), "`".repeat(50000), `/${"a".repeat(50000)}`, "![a](".repeat(10000), "](<".repeat(12000)]) { splitPictures(text); namedFiles(text); }
  assert.ok(performance.now() - at < 3000, `${Math.round(performance.now() - at)} ms`);
});

test("the search looks in the words that are drawn, so its marks stand where the words are", () => {
  const [hit] = hitsOf([{ kind: "agent", id: "a1", text: "![pic](https://x.io/a.png) the needle" }], "needle");
  assert.equal(hit.row, "a1");
  assert.equal(hit.part, "[pic](https://x.io/a.png) the ".length / "[pic](https://x.io/a.png) the needle".length);
});

test("a picture whose dot is written as a code in the address is still found, though the answer has no plain extension", () => {
  assert.deepEqual(namedFiles("See [the shot](/w/shot%2Epng)").map((f) => f.src), ["/w/shot.png"]);
  assert.deepEqual(namedFiles("No files here, only https://example.com/a and `code`"), []);
});
