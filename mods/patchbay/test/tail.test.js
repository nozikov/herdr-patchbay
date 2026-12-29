import { test } from "node:test";
import assert from "node:assert/strict";
import { utf8Length, planRead, takeLines, byteBefore, grownSince, COUNT_AT_ONCE } from "../lib/tail.js";

test("utf8Length counts UTF-8 bytes, a surrogate pair as one four-byte character", () => {
  assert.equal(utf8Length("abc"), 3);
  assert.equal(utf8Length("Жё"), 4);
  assert.equal(utf8Length("€"), 3);
  assert.equal(utf8Length("😀"), 4);
  assert.equal(utf8Length(""), 0);
});

test("utf8Length: half of a surrogate pair is three bytes, as the sign it is written with, and does not throw as encodeURIComponent does; two halves apart do not become a pair", () => {
  assert.equal(utf8Length("a\ud83db"), 5);
  assert.equal(utf8Length("a\ude00b"), 5);
  assert.equal(utf8Length("\ud83dabc\ude00"), 9);
});

test("planRead: first read takes the whole small file, or the last CAP bytes", () => {
  assert.deepEqual(planRead(null, 100, 1000), { start: 0, fresh: true });
  assert.deepEqual(planRead(null, 5000, 1000), { start: 4000, fresh: true });
});

test("planRead: unchanged size reads nothing; growth reads the delta; a big jump or shrink starts fresh", () => {
  assert.equal(planRead({ offset: 100 }, 100, 1000), null);
  assert.deepEqual(planRead({ offset: 100 }, 300, 1000), { start: 100, fresh: false });
  assert.deepEqual(planRead({ offset: 100 }, 5000, 1000), { start: 4000, fresh: true });
  assert.deepEqual(planRead({ offset: 900 }, 50, 1000), { start: 0, fresh: true });
  assert.deepEqual(planRead({ offset: 100 }, 5000, 1000, 4900), { start: 100, fresh: false }, "growth may have a cap of its own, wider than a first read's");
  assert.deepEqual(planRead({ offset: 100 }, 5001, 1000, 4900), { start: 4001, fresh: true });
});

test("takeLines: a fresh read from 0 keeps the first line; a partial last line waits", () => {
  const text = "a\nЖ\npart";
  const sizeAtStat = utf8Length(text);
  const r = takeLines({ start: 0, fresh: true }, sizeAtStat, text);
  assert.deepEqual(r.lines, ["a", "Ж"]); assert.equal(r.offset, 5);
});

test("takeLines: a fresh read from the middle drops the partial first line", () => {
  const text = 'ial}\n{"x":1}\n{"y"';
  const r = takeLines({ start: 10, fresh: true }, 10 + utf8Length(text), text);
  assert.deepEqual(r.lines, ['{"x":1}']); assert.equal(r.offset, 10 + utf8Length('ial}\n{"x":1}\n'));
});

test("takeLines: a delta gives its whole lines; nothing whole yet keeps the offset", () => {
  assert.deepEqual(takeLines({ start: 2, fresh: false }, 5, "b\nc"), { lines: ["b"], offset: 4 });
  assert.deepEqual(takeLines({ start: 4, fresh: false }, 5, "c"), { lines: [], offset: 4 });
  assert.deepEqual(takeLines({ start: 4, fresh: false }, 7, "Жc\n"), { lines: ["Жc"], offset: 7 });
});

test("takeLines: a fresh read with no complete line skips to the end (one huge line makes progress)", () => {
  assert.deepEqual(takeLines({ start: 10, fresh: true }, 20, "0123456789"), { lines: [], offset: 20 });
  assert.deepEqual(takeLines({ start: 10, fresh: true }, 20, "tail\nhuge"), { lines: [], offset: 20 });
  assert.deepEqual(takeLines({ start: 0, fresh: true }, 4, "huge"), { lines: [], offset: 4 });
});

test("planRead: after a huge line was skipped to the end, the next read at the same size reads nothing rather than the same CAP bytes again", () => {
  assert.deepEqual(planRead({ offset: 20 }, 20, 1000), null);
});

test("takeLines: a multi-byte character cut at the end of a read (the rest ends in U+FFFD) is neither lost nor duplicated: the offset is counted forward", () => {
  const wholeFile = "a\nЖb\n";
  const sizeAtFirstStat = utf8Length("a\n") + 1;
  const r1 = takeLines({ start: 0, fresh: true }, sizeAtFirstStat, "a\n\uFFFD");
  assert.deepEqual(r1.lines, ["a"]); assert.equal(r1.offset, 2);
  const r2 = takeLines(planRead({ offset: r1.offset }, utf8Length(wholeFile), 1000), utf8Length(wholeFile), wholeFile.slice(r1.offset));
  assert.deepEqual(r2.lines, ["Жb"]); assert.equal(r2.offset, 6);
});

test("takeLines: a delta read cut inside a character after a whole line gives that line and keeps the offset at the cut line's start", () => {
  const r3 = takeLines({ start: 6, fresh: false }, 11, "x\nyy\uFFFD");
  assert.deepEqual(r3.lines, ["x"]); assert.equal(r3.offset, 8);
});

test("takeLines: a fresh read starting inside a character and cut at its end counts forward, the leading continuation byte (one U+FFFD) as one byte", () => {
  const firstLineFromInsideZhe = "\uFFFDb\n";
  const cutAtTheEnd = "d\uFFFD";
  const r = takeLines({ start: 1, fresh: true }, 7, `${firstLineFromInsideZhe}c\n${cutAtTheEnd}`);
  assert.deepEqual(r.lines, ["c"]); assert.equal(r.offset, 1 + 3 + 2);
});

test("byteBefore: tail counts bytes from 1, so the byte before offset n is its byte number n", () => {
  assert.equal(byteBefore(10), 10);
});

const noPause = async () => {};

test("grownSince: what a read from the byte before the offset gave: the line end the last read stopped at, then what was appended", async () => {
  assert.deepEqual(await grownSince(10, "\n", 100, noPause), { text: "", size: 10 }, "nothing appended");
  assert.deepEqual(await grownSince(10, "\n{\"a\":1}\n", 100, noPause), { text: "{\"a\":1}\n", size: 18 });
  assert.deepEqual(await grownSince(10, "\nя\n", 100, noPause), { text: "я\n", size: 13 }, "the size is in bytes");
});

test("grownSince: null, to be measured, when the file is gone or shorter (nothing read) or grew by more than the cap; replaced when there is no line end where the last read stopped", async () => {
  assert.equal(await grownSince(10, null, 100, noPause), null);
  assert.equal(await grownSince(10, "", 100, noPause), null);
  assert.deepEqual(await grownSince(10, "x\n", 100, noPause), { replaced: true });
  assert.equal(await grownSince(10, `\n${"x".repeat(101)}`, 100, noPause), null);
  assert.equal(await grownSince(10, `\n${"я".repeat(51)}`, 100, noPause), null, "the cap is in bytes too");
  assert.deepEqual(await grownSince(10, `\n${"x".repeat(100)}`, 100, noPause), { text: "x".repeat(100), size: 110 });
});

test("grownSince: megabytes are counted a part at a time with a pause between, since Herdr stopped the read that counted 3.8 MB of pictures at a stretch; more than the cap is not counted at all", async () => {
  let pauses = 0;
  const pause = async () => { pauses++; };
  const grown = `${"я😀".repeat(COUNT_AT_ONCE)}\n`;
  assert.equal((await grownSince(10, `\n${grown}`, Infinity, pause)).size, 10 + Buffer.byteLength(grown));
  assert.ok(pauses >= 3, `${pauses} pauses in ${grown.length} letters`);
  pauses = 0;
  assert.equal(await grownSince(10, `\n${"x".repeat(COUNT_AT_ONCE * 4)}`, COUNT_AT_ONCE, pause), null);
  assert.equal(pauses, 0);
  await grownSince(10, "\nan ordinary look\n", COUNT_AT_ONCE, pause);
  assert.equal(pauses, 0, "an ordinary look waits for nothing");
});
