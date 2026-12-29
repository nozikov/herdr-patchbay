import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";
import { PICTURES_AT } from "../lib/world-mark.js";

const { worlds } = await import("../ui/settings-worlds.js");
const OLD = "w-1-old.png", NEW = "w-2-new.png";
const en = (k) => t("en", `settings.worlds.${k}`);
const at = (name) => `${PICTURES_AT}/${name}`;

function make({ picture = null, answer = { name: NEW }, picked = "/Users/me/logo.png", saves = true } = {}) {
  const raw = JSON.stringify({ worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [], ...(picture ? { picture } : {}) }, { id: "own", name: "Own", hue: 335, projects: [] }] });
  const asked = [], dropped = [];
  let tasks = [];
  const cx = { stop_propagation() {}, notify() {}, spawn(f) { const p = f(cx); tasks.push(p); return p; } };
  const get = (kind) => async (from, used) => { asked.push([kind, from, used]); return typeof answer === "function" ? answer() : answer; };
  const ctx = { tk: tokens(true), t: (k, p) => t("en", k, p), raw, config: parseConfig(raw, "/Users/me"), props: {}, state: {}, home: "/Users/me", folders: {},
    pictures: { fromSite: get("site"), fromFile: get("file"), pick: async () => picked, drop: (name) => { if (name) dropped.push(name); } },
    save: async (edit) => {
      if (!saves) return { ok: false, error: "disk" };
      ctx.raw = edit(ctx.raw); ctx.config = parseConfig(ctx.raw, "/Users/me");
      return { ok: true, changed: true };
    } };
  worlds.init(ctx);
  const settle = async () => { while (tasks.length) { const n = tasks; tasks = []; await Promise.all(n); await new Promise((r) => setImmediate(r)); } };
  const draw = () => { reset(); return worlds.render(ctx); };
  const press = (id) => { draw(); assert.ok(state.clicks[id], `${id} takes a click`); state.clicks[id]({}, cx); draw(); };
  const click = async (id) => { press(id); await settle(); draw(); };
  draw();
  return { ctx, cx, asked, dropped, settle, draw, press, click, site: ctx.state.inputs.site, saved: () => JSON.parse(ctx.raw).worlds[0]?.picture };
}

test("nothing is asked until Find; the found picture is shown first and saved only by Set", async () => {
  const m = make();
  m.site.set_value("example.com");
  m.draw();
  assert.deepEqual(m.asked, []);
  await m.click("pb-w-site-find");
  assert.deepEqual(m.asked, [["site", "example.com", []]]);
  assert.equal(m.saved(), undefined);
  assert.ok(state.images.includes(at(NEW)));
  await m.click("pb-w-pic-set");
  assert.equal(m.saved(), NEW);
  assert.deepEqual(m.dropped, []);
  assert.ok(state.ids.includes("pb-w-pic-del"));
});

test("Enter in the address field finds too", async () => {
  const m = make();
  m.site.set_value("example.com");
  m.site.fire("submit", m.cx);
  await m.settle();
  assert.equal(m.asked.length, 1);
});

test("a new picture replaces the old one and its file goes only after the save", async () => {
  const m = make({ picture: OLD });
  await m.click("pb-w-pic-file");
  assert.deepEqual(m.asked, [["file", "/Users/me/logo.png", [OLD]]]);
  assert.deepEqual(m.dropped, []);
  await m.click("pb-w-pic-set");
  assert.deepEqual([m.saved(), m.dropped], [NEW, [OLD]]);
});

test("a save that failed keeps the old file and the picture on offer", async () => {
  const m = make({ picture: OLD, saves: false });
  await m.click("pb-w-pic-file");
  await m.click("pb-w-pic-set");
  assert.deepEqual([m.saved(), m.dropped], [OLD, []]);
  assert.ok(state.ids.includes("pb-w-pic-set"));
});

test("Cancel, leaving the page, and another search drop the picture on offer", async () => {
  for (const away of [(m) => m.click("pb-w-pic-no"), (m) => worlds.leave(m.ctx), (m) => m.click("pb-w-site-find")]) {
    const m = make();
    await m.click("pb-w-site-find");
    await away(m);
    assert.deepEqual(m.dropped, [NEW]);
    assert.equal(m.saved(), undefined);
  }
});

test("Remove brings the square back and drops the file; so does deleting the world", async () => {
  const m = make({ picture: OLD });
  await m.click("pb-w-pic-del");
  assert.deepEqual([m.saved(), m.dropped, state.images], [undefined, [OLD], []]);
  const gone = make({ picture: OLD });
  await gone.click("pb-w-delete");
  await gone.click("pb-w-delete-yes");
  assert.deepEqual(gone.dropped, [OLD]);
});

test("every refusal is said in words under its row, and a file can still be chosen", async () => {
  for (const kind of ["address", "closed", "vpn", "silent", "none"]) {
    const m = make({ answer: { error: kind } });
    await m.click("pb-w-site-find");
    assert.ok(state.texts.includes(en(`err.pic.${kind}`)), kind);
    assert.ok(state.clicks["pb-w-pic-file"], kind);
  }
  for (const kind of ["file", "big"]) {
    const m = make({ answer: { error: kind } });
    await m.click("pb-w-pic-file");
    assert.ok(state.texts.includes(en(`err.pic.${kind}`)), kind);
  }
});

test("after a silent site the address stays and Find asks again; the words offer both ways out", async () => {
  const m = make({ answer: { error: "silent" } });
  m.site.set_value("example.com");
  await m.click("pb-w-site-find");
  await m.click("pb-w-site-find");
  assert.deepEqual(m.asked.map(([, from]) => from), ["example.com", "example.com"]);
  assert.match(t("en", "settings.worlds.err.pic.silent"), /try again or choose/i);
  assert.match(t("ru", "settings.worlds.err.pic.silent"), /Повторите или выберите файл/);
});

test("while it looks, the buttons are off; an answer that came after leaving is dropped, not shown", async () => {
  let give;
  const m = make({ answer: () => new Promise((r) => { give = r; }) });
  m.press("pb-w-site-find");
  assert.ok(state.texts.includes(en("site.finding")));
  assert.equal(state.clicks["pb-w-site-find"], undefined);
  worlds.leave(m.ctx);
  give({ name: NEW });
  await m.settle();
  m.draw();
  assert.deepEqual(m.dropped, [NEW]);
  assert.deepEqual(state.images, []);
});

test("closing the file picker changes nothing", async () => {
  const m = make({ picture: OLD, picked: null });
  await m.click("pb-w-pic-file");
  assert.deepEqual([m.asked, m.saved()], [[], OLD]);
});

test("another world starts with an empty address and no old error", async () => {
  const m = make({ answer: { error: "none" } });
  m.site.set_value("example.com");
  await m.click("pb-w-site-find");
  await m.click("pb-w-own");
  assert.equal(m.site.value(), "");
  assert.ok(!state.texts.includes(en("err.pic.none")));
});
