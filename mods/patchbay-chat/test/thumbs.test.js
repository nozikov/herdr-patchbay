import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMIT, shrinkArgv, pickShrink, findTool } from "../thumbs.js";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];

test("shrinkArgv: sips and magick, the paths as single arguments", () => {
  assert.deepEqual(shrinkArgv("sips", "/a b.png", "/t/x.jpg"), ["sips", "-Z", "1600", "-s", "format", "jpeg", "/a b.png", "--out", "/t/x.jpg"]);
  assert.deepEqual(shrinkArgv("magick", "/a b.png", "/t/x.jpg"), ["magick", "/a b.png", "-resize", "1600x1600>", "-quality", "85", "/t/x.jpg"]);
  assert.equal(LIMIT, 256000);
});

function fakeShrinkIo({ files, tool = "sips", out = null, code = 0 }) {
  const runs = [];
  return {
    runs,
    stat: async (p) => (files[p] ? { file: true, size: files[p].size } : null),
    head: async (p, n) => (files[p]?.head ?? []).slice(0, n),
    tail: async (p, size, n) => (files[p]?.tail ?? [0xff, 0xd9]).slice(-n),
    tool: async () => tool,
    dest: async () => "/h/data/patchbay/chat-attach/pasted-small.jpg",
    run: async (argv) => { runs.push(argv); if (out) files[argv.at(-1)] = out; return { code }; },
  };
}

test("pickShrink: a big PNG is shrunk with the tool into a smaller JPEG", async () => {
  const io = fakeShrinkIo({ files: { "/p/a.png": { size: 900000, head: PNG } }, out: { size: 120000, head: JPEG } });
  assert.equal(await pickShrink(io, "/p/a.png"), "/h/data/patchbay/chat-attach/pasted-small.jpg");
  assert.deepEqual(io.runs, [shrinkArgv("sips", "/p/a.png", "/h/data/patchbay/chat-attach/pasted-small.jpg")]);
});

test("pickShrink: small, GIF, no tool, failing tool, not smaller, not a JPEG, a JPEG cut short without its FF D9 end: the original", async () => {
  const big = { "/p/a.png": { size: 900000, head: PNG } };
  const cutShortAtItsTimeLimit = fakeShrinkIo({ files: { ...big }, out: { size: 10, head: JPEG, tail: [0x12, 0x34] } });
  const cases = [
    fakeShrinkIo({ files: { "/p/a.png": { size: LIMIT, head: PNG } }, out: { size: 10, head: JPEG } }),
    fakeShrinkIo({ files: { "/p/a.png": { size: 900000, head: GIF } }, out: { size: 10, head: JPEG } }),
    fakeShrinkIo({ files: { ...big }, tool: null, out: { size: 10, head: JPEG } }),
    fakeShrinkIo({ files: { ...big }, code: 1, out: { size: 10, head: JPEG } }),
    fakeShrinkIo({ files: { ...big } }),
    fakeShrinkIo({ files: { ...big }, out: { size: 900000, head: JPEG } }),
    fakeShrinkIo({ files: { ...big }, out: { size: 10, head: PNG } }),
    fakeShrinkIo({ files: {}, out: { size: 10, head: JPEG } }),
    cutShortAtItsTimeLimit,
  ];
  for (const io of cases) assert.equal(await pickShrink(io, "/p/a.png"), "/p/a.png");
  assert.equal(cases[0].runs.length + cases[1].runs.length + cases[2].runs.length, 0);
  assert.equal(await pickShrink(fakeShrinkIo({ files: { "-a.png": { size: 900000, head: PNG } }, out: { size: 10, head: JPEG } }), "-a.png"), "-a.png");
});

test("findTool: sips where macOS keeps it, else magick when it runs, else none", async () => {
  const io = (sips, magick) => ({ exists: async (p) => sips && p === "/usr/bin/sips", run: async () => (magick ? { code: 0 } : null) });
  assert.equal(await findTool(io(true, true)), "sips");
  assert.equal(await findTool(io(false, true)), "magick");
  assert.equal(await findTool(io(false, false)), null);
});

