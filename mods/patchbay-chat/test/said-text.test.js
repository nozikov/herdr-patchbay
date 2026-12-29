import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chat, chatOf } from "./rows-snapshot.mjs";

const { mdParts } = await import("../md-parts.js");
const { plainWords } = await import("../said-text.js");
const { hitsOf } = await import("../find.js");
const { diagramParts } = await import("../chat/diagrams.js");

const types = (text) => mdParts(text).map((p) => p.type);
const quotes = (text) => mdParts(text).filter((p) => p.type === "quote").map((p) => p.text);
const cx = (c) => ({ notify() {}, write_to_clipboard: (text) => { c.clip = text; }, timer: { after() {} } });
const answer = (text) => chatOf([{ kind: "agent", id: "a5", text }]);
const cards = (c) => c.rows().filter((r) => r.kind === "quote");

test("a quote at the start of a line is a part of its own, in its own words, and the words around it stay markdown", () => {
  assert.deepEqual(mdParts("Send:\n\n> Hi **all**\n>\n> - one\n> - two\n\nDone"), [
    { type: "md", text: "Send:" }, { type: "quote", text: "Hi **all**\n\n- one  \n- two" }, { type: "md", text: "Done" }]);
  assert.deepEqual(quotes("> one\n\n> two"), ["one", "two"]);
});

test("a line that carries on a quote's paragraph without its mark is the quote's, as Markdown shows it; a new block is not", () => {
  assert.deepEqual(mdParts("> one\ntwo\n\nthree"), [{ type: "quote", text: "one  \ntwo" }, { type: "md", text: "three" }]);
  assert.deepEqual(types("> one\n- two"), ["quote", "md"]);
  assert.deepEqual(types("> one\n# two"), ["quote", "md"]);
});

test("a mark that is no quote of the answer makes no card: in code, closed or still being written, in a list, or with no words yet", () => {
  assert.deepEqual(types("```sh\n> not a quote\n```"), ["code"]);
  assert.deepEqual(types("```sh\n> still written"), ["md"]);
  assert.deepEqual(types("~~~\n> tilde\n~~~"), ["md"]);
  assert.deepEqual(types("- item\n  > inside"), ["md"]);
  assert.deepEqual(types("Send:\n\n>"), ["md"]);
  assert.deepEqual(types("5 > 3 and a -> b"), ["md"]);
});

test("a card breaks its lines where the copied text does, a signature too, though Markdown would join them", () => {
  const [text] = quotes("> Regards,\n> Ann\n>\n> ~~~\n> a\n> b\n> ~~~");
  assert.ok(text.startsWith("Regards,  \nAnn\n\n"));
  assert.equal(plainWords(text), "Regards,\nAnn\n\na\nb");
});

test("a code block inside a quote stays inside its card", () => {
  assert.deepEqual(mdParts("> run\n> ```sh\n> ls\n> ```"), [{ type: "quote", text: "run  \n```sh\nls\n```" }]);
});

test("what is copied is what a messenger takes: no marks, the paragraphs and the lists whole", () => {
  assert.equal(plainWords("Hi, `refund` is **down**, *again*.\n\nLook:\n- one\n* two `x-1`\n\n1. a\n2. b"),
    "Hi, refund is down, again.\n\nLook:\n- one\n- two x-1\n\n1. a\n2. b");
  assert.equal(plainWords("**bold with `code` inside** and ***both*** and ~~gone~~"), "bold with code inside and both and gone");
  assert.equal(plainWords("# Title\n> nested\n```sh\nls *.js\n```"), "Title\nnested\nls *.js");
});

test("what only looks like a mark is copied as it stands", () => {
  for (const words of ["2 * 3 * 4", "snake_case_name", "a_b and c_d", "https://a.example/_x_/y", "5 > 3"]) assert.equal(plainWords(words), words);
  assert.equal(plainWords("`**kept**` and \\*kept\\*"), "**kept** and *kept*");
});

test("the signs that hold a place while the marks go are dropped from the agent's own words, so nothing is copied as undefined", () => {
  assert.equal(plainWords("a \uE0007\uE001 `b` \uE000"), "a 7 b");
});

test("a link is copied with its address, once when its words are the address", () => {
  assert.equal(plainWords("See [the doc](https://a.example/x_y_z)."), "See the doc (https://a.example/x_y_z).");
  assert.equal(plainWords("[https://a.example](https://a.example) <https://b.example>"), "https://a.example https://b.example");
});

test("a press on the card's right side copies its plain text; a press on the words leaves them to the mouse", () => {
  const c = answer("Send:\n\n> Hi **all**, `x`"), [card] = cards(c), at = cx(c);
  c.press = { x: c.edges().left + 40, at: Date.now() };
  c.clickRow(card.id, c.rows(), at);
  assert.equal(c.clip, undefined);
  c.press = { x: c.edges().right - 20, at: Date.now() };
  c.clickRow(card.id, c.rows(), at);
  assert.equal(c.clip, "Hi all, x");
  assert.equal(c.copied, card.id);
});

test("the whole answer is copied and quoted as the agent wrote it, and the person's own quotes make no card", () => {
  const text = "Send:\n\n> Hi **all**";
  assert.equal(answer(text).rows().find((r) => r.kind === "band").bar.text, text);
  assert.deepEqual(cards(chatOf([{ kind: "user", id: "u1", text: "> mine" }])), []);
});

test("a card that is still being written keeps its row, so it grows in place", () => {
  const ids = ["Send:\n\n> Hi", "Send:\n\n> Hi all\n>\n> - one", "Send:\n\n> Hi all\n>\n> - one\n\nDone"].map((text) => cards(answer(text))[0].id);
  assert.equal(new Set(ids).size, 1);
});

test("the search finds the words of a card in the card's own row", () => {
  const text = "Send:\n\n> Hi all", hits = hitsOf([{ kind: "agent", id: "a5", text }], "hi all");
  assert.deepEqual(hits.map((h) => h.row), [cards(answer(text))[0].id]);
});

test("a long answer folds inside a card, and the card still copies whole", () => {
  const long = Array.from({ length: 60 }, (_, i) => `> line ${i}`).join("\n>\n"), c = answer(long), [card] = cards(c);
  assert.ok(card.clip > 0);
  c.press = { x: c.edges().right - 20, at: Date.now() };
  c.clickRow(card.id, c.rows(), cx(c));
  assert.ok(c.clip.endsWith("line 59"));
});

test("a diagram after a quote keeps the name its row has", () => {
  const x = { kind: "agent", id: "a5", text: "> Hi\n\n```mermaid\ngraph TD\nA-->B\n```" };
  assert.deepEqual(diagramParts([x]).map((d) => d.id), chatOf([x]).rows().filter((r) => r.kind === "diagram").map((r) => r.id));
});

test("a card measured before its words are laid out does not count", async () => {
  const { wordsNotLaidOut, CARD_CHROME, LINE_H } = await import("../ui/look.js");
  const row = { kind: "quote", id: "q", text: "Hi" };
  assert.equal(wordsNotLaidOut(row, CARD_CHROME), true);
  assert.equal(wordsNotLaidOut(row, CARD_CHROME - 12 + LINE_H), false);
});

test("a card's height before it is measured counts an empty line as the gap between paragraphs, so the card does not jump", () => {
  const c = chat(), high = (text) => c.guess({ kind: "quote", id: "q", text });
  assert.ok(high("one\n\ntwo") - high("one\ntwo") < 12);
});
