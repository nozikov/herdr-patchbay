import test from "node:test";
import assert from "node:assert/strict";
import { contextPct, quoteOf, swapIn, imagePaths } from "../quote.js";

test("contextPct: whole percent, clamped, null without both numbers", () => {
  assert.equal(contextPct(50000, 200000), 25);
  assert.equal(contextPct(0, 200000), null);
  assert.equal(contextPct(5, undefined), null);
  assert.equal(contextPct(300000, 200000), 100);
});

test("quoteOf: every line prefixed, blank lines bare, one empty line after", () => {
  assert.equal(quoteOf("a\n\nb"), "> a\n>\n> b\n\n");
});

test("quoteOf: at most 40 lines, then an ellipsis line", () => {
  const text = Array.from({ length: 50 }, (_, i) => `l${i}`).join("\n");
  const lines = quoteOf(text).trimEnd().split("\n");
  assert.equal(lines.length, 41);
  assert.equal(lines[40], "> …");
  assert.equal(lines[0], "> l0");
});

const make = (text, files) => ({ id: "new", text, files, failed: null });
const q3 = [{ id: "a", text: "A", files: [] }, { id: "b", text: "B", files: ["/x.png"] }, { id: "c", text: "C", files: [] }];

test("swapIn: an empty draft just takes the message out", () => {
  const r = swapIn(q3, q3[1], { text: " ", files: [] }, make);
  assert.deepEqual(r.queue.map((m) => m.id), ["a", "c"]);
  assert.deepEqual(r.box, { text: "B", files: ["/x.png"] });
});

test("swapIn: a draft takes the message's place; inputs are not mutated", () => {
  const before = JSON.stringify(q3);
  const r = swapIn(q3, q3[1], { text: "draft", files: [] }, make);
  assert.deepEqual(r.queue.map((m) => m.id), ["a", "new", "c"]);
  assert.equal(r.queue[1].failed, null);
  assert.equal(r.queue[1].text, "draft");
  assert.equal(JSON.stringify(q3), before);
});

test("swapIn: a draft with only files counts", () => {
  const r = swapIn(q3, q3[0], { text: "", files: ["/y.png"] }, make);
  assert.equal(r.queue[0].id, "new");
});

test("swapIn: sending or unknown message gives null", () => {
  assert.equal(swapIn([{ id: "a", sending: true }], { id: "a", sending: true }, { text: "", files: [] }, make), null);
  assert.equal(swapIn(q3, { id: "zz" }, { text: "", files: [] }, make), null);
});

test("imagePaths: trailing image paths only", () => {
  assert.deepEqual(imagePaths("look\n/tmp/a b.png\n/tmp/c.txt"), ["/tmp/a b.png"]);
  assert.deepEqual(imagePaths("see /tmp/a.png inline"), []);
  assert.deepEqual(imagePaths("hi\n\n/tmp/a.png\n\n/tmp/b.JPG"), ["/tmp/a.png", "/tmp/b.JPG"]);
});

test("imagePaths: at most 6", () => {
  const t = `x\n${Array.from({ length: 8 }, (_, i) => `/t/${i}.png`).join("\n")}`;
  assert.equal(imagePaths(t).length, 6);
});

test("imagePaths reads what queue.js compose writes: one absolute path per line after the words, pictures only", async () => {
  const { compose } = await import("../queue.js");
  assert.deepEqual(imagePaths(compose("look\nhere", ["/a b.png", "/b.txt", "/c.HEIC"])), ["/a b.png", "/c.HEIC"]);
  assert.deepEqual(imagePaths(compose("", ["/a.png"])), ["/a.png"]);
});

test("imagePaths takes a path as a picture by attach.js's own extensions (its IMAGE copied, as attach.js imports the host)", async () => {
  await import("./stubs/hooks.mjs");
  const { isImage } = await import("../attach.js");
  for (const p of ["/a.png", "/a.JPEG", "/a.jpg", "/a.gif", "/a.webp", "/a.bmp", "/a.tif", "/a.tiff", "/a.heic", "/a.svg", "/a.txt", "/a.png.txt"]) {
    assert.equal(imagePaths(`x\n${p}`).length === 1, isImage(p), p);
  }
});
