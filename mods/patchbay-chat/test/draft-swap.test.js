import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { default: Chat } = await import("../main.js");
const { Drafts } = await import("../drafts.js");

const A = "0a1b2c3d-5555-4222-8333-444455556666", B = "d26f5102-c8e7-4a9c-8680-a5a25cf1bbbd";
const stored = (files) => JSON.stringify({ text: files.text, files: files.files ?? [] });

function chatWith(files = {}) {
  const c = Object.create(Chat.prototype);
  let value = "";
  const box = { value: () => value, set_value(v) { value = v; }, set_rows() {}, focus() {} };
  const drafts = new Drafts({
    read: async (n) => files[n] ?? null,
    write: async (n, t) => { files[n] = t; },
    remove: async (n) => { delete files[n]; },
    exists: async () => true,
  });
  Object.assign(c, { box, files: [], drafts, draftKey: null, draftLoading: null, draftSig: "" });
  c.sizeBox = () => {};
  const tasks = [];
  const cx = { spawn: (fn) => { tasks.push(fn(cx)); }, notify() {} };
  return { c, cx, files, settle: () => Promise.all(tasks) };
}

test("enterDraft: just switched here with an empty box, the stored draft comes in", async () => {
  const s = chatWith({ [`${A}.json`]: stored({ text: "kept words" }) });
  s.c.enterDraft(A, s.cx);
  await s.settle();
  assert.equal(s.c.box.value(), "kept words");
  assert.equal(s.c.draftLoading, null);
});

test("enterDraft: words typed while the stored draft is read in stay; the stored one does not replace them", async () => {
  const s = chatWith({ [`${A}.json`]: stored({ text: "kept words" }) });
  s.c.enterDraft(A, s.cx);
  s.c.box.set_value("typed meanwhile");
  await s.settle();
  assert.equal(s.c.box.value(), "typed meanwhile");
});

test("enterDraft: the same terminal with a new session (/clear, a resume): the box's words stay and go with the new session", async () => {
  const s = chatWith();
  s.c.draftKey = A;
  s.c.box.set_value("half typed");
  s.c.enterDraft(B, s.cx);
  await s.settle();
  assert.equal(s.c.box.value(), "half typed");
  assert.deepEqual(await s.c.drafts.load(B), { text: "half typed", files: [] });
  assert.deepEqual(await s.c.drafts.load(A), { text: "", files: [] });
});

test("enterDraft: the session before still being read in had nothing in the box to move: its stored draft stays, the new one is read", async () => {
  const s = chatWith({ [`${A}.json`]: stored({ text: "for A" }), [`${B}.json`]: stored({ text: "for B" }) });
  s.c.draftKey = A;
  s.c.draftLoading = A;
  s.c.enterDraft(B, s.cx);
  await s.settle();
  assert.equal(s.c.box.value(), "for B");
  assert.equal(s.files[`${A}.json`], stored({ text: "for A" }));
});

test("draftTick and leaveDraft keep nothing while that session's draft is still being read in (the box is not its yet)", async () => {
  const s = chatWith({ [`${A}.json`]: stored({ text: "for A" }) });
  s.c.draftKey = A;
  s.c.draftLoading = A;
  s.c.draftTick(Date.now() + 60000);
  s.c.leaveDraft();
  assert.equal(s.files[`${A}.json`], stored({ text: "for A" }));
  assert.equal(s.c.draftKey, null);
});

test("leaveDraft: what the box holds is written at once under the session it was for, and the box empties", () => {
  const s = chatWith();
  s.c.draftKey = A;
  s.c.box.set_value("before the switch");
  s.c.leaveDraft();
  assert.equal(JSON.parse(s.files[`${A}.json`]).text, "before the switch");
  assert.equal(s.c.box.value(), "");
});
