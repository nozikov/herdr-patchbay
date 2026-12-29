import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatOf } from "./rows-snapshot.mjs";
import { result } from "./log-rows.mjs";
import { Conversation } from "../conversation.js";
import { wholeOf } from "../whole-log.js";
import { hitsOf } from "../find.js";

const LOG = "/logs/s.jsonl";
const at = "2026-12-29T10:00:00.000Z";
const use = (id, name, input, stop = "tool_use") => ({ type: "assistant", timestamp: at, message: { id: `m-${id}`, model: "claude-opus-5-6", stop_reason: stop, content: [{ type: "tool_use", id, name, input }] } });
const said = (id, text) => ({ type: "assistant", timestamp: at, message: { id, model: "claude-opus-5-6", stop_reason: "end_turn", content: [{ type: "text", text }] } });
const prompt = { type: "user", timestamp: at, message: { role: "user", content: "show me" } };

function convOf(...steps) {
  const conv = new Conversation("claude");
  conv.feed(steps.map((s, i) => (typeof s === "string" ? result(i * 10, s.replace("ERR ", ""), { failed: s.startsWith("ERR ") }) : { off: i * 10, kind: "line", data: JSON.stringify(s) })));
  return conv;
}
const kinds = (conv) => conv.items.map((x) => x.kind);
const SENT = { files: ["/w/a.png", "/w/b.png", "/w/page.html", "/w/report.xlsx"], caption: "Two shots", status: "normal" };

function chatWith(items, known = {}) {
  const c = chatOf(items);
  Object.assign(c, { tail: { start: 0, path: LOG }, machine: null, files: [], shown: true, t: { foreground: { cwd: "/w" } } });
  c.pictures = new Map(Object.entries(known).map(([k, v]) => [`${LOG}|${k}`, { at: Date.now(), looks: 1, ...v }]));
  return c;
}
const pic = (name) => ({ state: "ok", pics: [{ path: `data/${name}`, w: 100, h: 50 }] });

test("files an agent sent stand in the conversation as their own entry once the send succeeds", () => {
  const conv = convOf(prompt, use("s1", "SendUserFile", SENT), "s1");
  assert.deepEqual(kinds(conv), ["user", "tools", "sent"]);
  const item = conv.items.at(-1);
  assert.equal(item.text, "Two shots");
  assert.deepEqual(item.files, SENT.files);
  assert.equal(item.call, "s1");
});

test("a send that failed, or has no answer yet, shows nothing as sent", () => {
  assert.deepEqual(kinds(convOf(prompt, use("s1", "SendUserFile", SENT), "ERR s1")), ["user", "tools"]);
  assert.deepEqual(kinds(convOf(prompt, use("s1", "SendUserFile", SENT))), ["user", "tools"]);
  assert.deepEqual(kinds(convOf(prompt, use("s1", "SendUserFile", { __unparsedToolInput: {} }), "s1")), ["user", "tools"]);
});

test("the brief mode's message is shown the same way, with its attachments", () => {
  const conv = convOf(prompt, use("s1", "SendUserMessage", { message: "Here it is", attachments: ["/w/a.png"] }), "s1");
  assert.deepEqual([conv.items.at(-1).text, conv.items.at(-1).files], ["Here it is", ["/w/a.png"]]);
});

test("what was sent is not folded into the work of the turn", () => {
  const conv = convOf(prompt, use("r1", "Read", { file_path: "/w/x" }), "r1", use("s1", "SendUserFile", SENT), "s1", use("r2", "Read", { file_path: "/w/y" }), "r2", said("end", "Done"));
  const rows = chatWith(conv.items).rows();
  const caption = rows.find((r) => r.text === "Two shots");
  assert.ok(caption, "the caption is a row");
  assert.equal(rows.filter((r) => r.kind === "tools").length, 0, "the steps are folded");
});

test("pictures stand side by side, a page is a card, another file is a chip, the caption is above them", () => {
  const conv = convOf(prompt, use("s1", "SendUserFile", SENT), "s1");
  const id = conv.items.at(-1).id;
  const chat = chatWith(conv.items, {
    [`${id}|/w/a.png`]: pic("1.png"), [`${id}|/w/b.png`]: pic("2.png"),
    [`${id}|/w/page.html`]: { state: "ok", file: "/w/page.html", shot: { path: null } },
  });
  const rows = chat.rows().filter((r) => r.blk === id);
  assert.deepEqual(rows.map((r) => r.kind), ["agent", "pics", "page", "files"]);
  assert.deepEqual(rows[1].pics.map((p) => p.path), ["data/1.png", "data/2.png"]);
  assert.equal(rows[1].pics[0].want.job.kind, "sent");
  assert.equal(rows[1].pics[0].want.job.of, `${LOG}|s1|/w/a.png`);
  assert.deepEqual(rows[3].chips.map((c) => [c.src, c.name]), [["/w/report.xlsx", "report.xlsx"]]);
});

test("a sent file that is gone is a quiet line with its name, whatever its kind", () => {
  const conv = convOf(prompt, use("s1", "SendUserFile", { files: ["/w/a.png", "/w/p.html", "/w/r.pdf"] }), "s1");
  const id = conv.items.at(-1).id;
  const chat = chatWith(conv.items, { [`${id}|/w/a.png`]: { state: "gone" }, [`${id}|/w/p.html`]: { state: "gone" }, [`${id}|there:/w/r.pdf`]: { state: "part", found: { "/w/r.pdf": null } } });
  const notes = chat.rows().filter((r) => r.kind === "picnote");
  assert.deepEqual(notes.map((r) => [r.note, r.name]), [["picture.gone", "a.png"], ["sent.gone", "p.html"], ["sent.gone", "r.pdf"]]);
});

test("a path relative to the session's folder is read from there", () => {
  const conv = convOf(prompt, use("s1", "SendUserFile", { files: ["out/r.pdf"] }), "s1");
  const chip = chatWith(conv.items).rows().find((r) => r.kind === "files").chips[0];
  assert.equal(chip.src, "/w/out/r.pdf");
});

test("a page the turn wrote and then sent is shown once, where it was sent", () => {
  const conv = convOf(prompt, use("w1", "Write", { file_path: "/w/page.html", content: "<p>" }), "w1", use("s1", "SendUserFile", { files: ["/w/page.html"] }), "s1", said("end", "Done"));
  const sent = conv.items.find((x) => x.kind === "sent"), answer = conv.items.at(-1);
  const page = { state: "ok", file: "/w/page.html", shot: { path: null } };
  const rows = chatWith(conv.items, { [`${sent.id}|/w/page.html`]: page, [`${answer.id}|/w/page.html`]: page }).rows();
  assert.deepEqual(rows.filter((r) => r.kind === "page").map((r) => r.blk), [sent.id]);
});

test("search and the whole conversation find a caption", () => {
  const conv = convOf(prompt, use("s1", "SendUserFile", SENT), "s1");
  const all = wholeOf(null, conv.items, 0);
  assert.deepEqual(hitsOf(all, "two shots").map((h) => h.row), [conv.items.at(-1).id]);
});
