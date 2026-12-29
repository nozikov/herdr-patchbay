import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { VARS, make, has, en } from "./secrets-ui-kit.mjs";
import { formatAge } from "../lib/i18n.js";

const { secrets } = await import("../ui/settings-secrets.js");

const COPIED_MS = 2500;
const ROW = "pb-sec-var-0";
const WAITING = "settings.secrets.waiting";

const open = async (over = {}) => {
  const m = await make(over);
  await m.click("pb-sec-tabs-vars");
  return m;
};
const tipOn = (id) => {
  const at = state.calls.findIndex((c) => c[0] === "id" && c[1] === id);
  const next = state.calls.findIndex((c, i) => i > at && c[0] === "id");
  return state.calls.slice(at, next < 0 ? undefined : next).find((c) => c[0] === "tooltip")?.[1] ?? null;
};
const fill = (m, name, value) => {
  if (name != null) m.st.varForm.name.set_value(name);
  m.st.varForm.value.set_value(value);
};

test("opening the tab reads the variables once; rows show the mono name, the value, the copy icon, the time and two actions", async () => {
  const m = await make();
  assert.equal(m.named("varsList").length, 0, "the list tab reads no variables");
  await m.click("pb-sec-tabs-vars");
  assert.equal(m.named("varsList").length, 1);
  for (const id of [ROW, `${ROW}-value`, `${ROW}-copy`, `${ROW}-change`, `${ROW}-remove`, "pb-sec-var-1", "pb-sec-var-add"]) assert.ok(state.ids.includes(id), id);
  assert.ok(has(en("settings.secrets.vars.lead")));
  assert.ok(has("DB_TEST_CONNECTION") && has(VARS[0].value) && has("JIRA_URL") && has("https://jira.example"));
  assert.ok(has(en("settings.secrets.ago", { age: formatAge("en", 3 * 60000) })));
  assert.equal(tipOn(`${ROW}-copy`), en("settings.secrets.vars.copy"));
});

test("an off reply shows only the off line and «Добавить переменную», no rows", async () => {
  await open({ varsList: { vars: [], off: true } });
  assert.ok(has(en("settings.secrets.vars.off")));
  assert.ok(state.ids.includes("pb-sec-var-add"));
  assert.ok(!state.ids.includes(ROW));
  assert.ok(!has(en("settings.secrets.vars.empty")));
});

test("copy writes the value to the clipboard; the icon becomes check with «Скопировано» and comes back after 2.5 s", async () => {
  const m = await open();
  await m.click(`${ROW}-copy`);
  assert.deepEqual(m.notes.clipboard, [VARS[0].value]);
  assert.equal(tipOn(`${ROW}-copy`), en("chat.copied"));
  assert.equal(tipOn("pb-sec-var-1-copy"), en("settings.secrets.vars.copy"));
  assert.deepEqual(m.notes.timers.map((x) => x.ms), [COPIED_MS]);
  m.st.copiedAt -= COPIED_MS;
  m.notes.timers[0].run();
  m.draw();
  assert.equal(tipOn(`${ROW}-copy`), en("settings.secrets.vars.copy"));
});

test("add sends name and value, releases both fields and reloads the variables", async () => {
  const m = await open();
  await m.click("pb-sec-var-add");
  const f = m.st.varForm;
  fill(m, " TRELLO_BOARD_ID ", "64f0c0ffee");
  await m.click("pb-sec-var-save");
  assert.deepEqual(m.named("varAdd"), [["varAdd", "TRELLO_BOARD_ID", "64f0c0ffee"]]);
  assert.equal(f.name.released, 1);
  assert.equal(f.value.released, 1);
  assert.equal(m.st.varForm, null);
  assert.equal(m.named("varsList").length, 2);
  assert.equal(m.named("secretsList").length, 1, "a variable change does not read the secrets");
});

test("the add form says badName, exists, empty, oneLine before any call", async () => {
  const m = await open();
  await m.click("pb-sec-var-add");
  const cases = [
    ["bad-name", "v", en("settings.secrets.err.badName")],
    ["JIRA_TOKEN", "v", en("settings.secrets.vars.err.exists")],
    ["OLD_KEY", "v", en("settings.secrets.vars.err.exists")],
    ["JIRA_URL", "v", en("settings.secrets.vars.err.exists")],
    ["FRESH", "", en("settings.secrets.err.empty")],
    ["FRESH", "a\tb", en("settings.secrets.vars.err.oneLine")],
    ["FRESH", "x".repeat(16385), en("settings.secrets.vars.err.tooLong")],
  ];
  for (const [name, value, text] of cases) {
    fill(m, name, value);
    await m.click("pb-sec-var-save");
    assert.ok(has(text), `${name} ${value.slice(0, 8)}`);
  }
  assert.equal(m.named("varAdd").length, 0);
});

test("a no-secret refusal shows its line under the form", async () => {
  const m = await open({ varAdd: { error: "noSecret" } });
  await m.click("pb-sec-var-add");
  fill(m, "FRESH", "v");
  await m.click("pb-sec-var-save");
  assert.ok(has(en("settings.secrets.vars.err.noSecret")));
  assert.ok(m.st.varForm, "the form stays with what was typed");
  assert.equal(m.st.varForm.value.value(), "v");
});

test("editing shows the name read-only and the current value; save sends var-set", async () => {
  const m = await open();
  await m.click(`${ROW}-change`);
  assert.equal(m.st.varForm.editing, "DB_TEST_CONNECTION");
  assert.equal(m.st.varForm.value.value(), VARS[0].value);
  assert.ok(has("DB_TEST_CONNECTION"));
  fill(m, null, "jdbc:oracle:thin:@//db-new.example:1521/X");
  await m.click("pb-sec-var-save");
  assert.deepEqual(m.named("varSet"), [["varSet", "DB_TEST_CONNECTION", "jdbc:oracle:thin:@//db-new.example:1521/X"]]);
  assert.equal(m.named("varAdd").length, 0);
  assert.equal(m.st.varForm, null);
});

test("remove calls var-remove at once and shows «Ждём Touch ID…» in place of the actions; the other actions are off", async () => {
  let finish;
  const m = await open({ varRemove: () => new Promise((r) => { finish = r; }) });
  m.press(`${ROW}-remove`);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(m.named("varRemove"), [["varRemove", "DB_TEST_CONNECTION"]]);
  m.draw();
  assert.ok(has(en(WAITING)));
  assert.ok(!state.ids.includes(`${ROW}-remove`) && !state.ids.includes(`${ROW}-change`));
  for (const id of ["pb-sec-var-1-remove", "pb-sec-var-1-change", "pb-sec-var-add"]) assert.ok(!state.clicks[id], id);
  assert.ok(state.clicks["pb-sec-var-1-copy"], "copying stays on");
  finish({ ok: true });
  await m.settle();
  m.draw();
  assert.ok(!has(en(WAITING)));
  assert.equal(m.named("varsList").length, 2);
});

test("a refusal shows the variable wording under its row, store included; unknown and off reload", async () => {
  for (const code of ["store", "cancelled"]) {
    const m = await open({ varRemove: { error: code } });
    await m.click(`${ROW}-remove`);
    const key = code === "cancelled" ? "settings.secrets.err.cancelled" : `settings.secrets.vars.err.${code}`;
    assert.ok(has(en(key)), code);
    assert.equal(m.named("varsList").length, 1, code);
  }
  let list = { vars: VARS, off: false };
  const gone = await open({ varsList: () => list, varRemove: () => { list = { vars: [VARS[1]], off: false }; return { error: "unknown" }; } });
  await gone.click(`${ROW}-remove`);
  assert.equal(gone.named("varsList").length, 2);
  assert.ok(!has("DB_TEST_CONNECTION") && has("JIRA_URL"), "the gone row left the list");
  assert.ok(!has(en("settings.secrets.vars.err.unknown")), "its line went with it");
  list = { vars: VARS, off: false };
  const off = await open({ varsList: () => list, varRemove: () => { list = { vars: [], off: true }; return { error: "off" }; } });
  await off.click(`${ROW}-remove`);
  assert.equal(off.named("varsList").length, 2);
  assert.ok(has(en("settings.secrets.vars.off")));
  assert.ok(!state.ids.includes(ROW) && state.ids.includes("pb-sec-var-add"));
});

test("a reload that comes back off drops an open editing form", async () => {
  let list = { vars: VARS, off: false };
  const m = await open({ varsList: () => list, varSet: () => { list = { vars: [], off: true }; return { error: "off" }; } });
  await m.click(`${ROW}-change`);
  const f = m.st.varForm;
  await m.click("pb-sec-var-save");
  assert.equal(m.st.varForm, null);
  assert.equal(f.value.released, 1);
  assert.ok(has(en("settings.secrets.vars.off")));
});

test("«Ждём Touch ID…» takes the place of the time and the actions, so the value column keeps its width", async () => {
  let finish;
  const m = await open({ varRemove: () => new Promise((r) => { finish = r; }) });
  const widths = () => state.calls.filter((c) => c[0] === "w").map((c) => c[1]);
  const before = widths();
  m.press(`${ROW}-remove`);
  m.draw();
  const after = widths();
  const waitingW = after.find((w) => !before.includes(w));
  assert.equal(waitingW, 88 + 8 + 2 * 28 + 8);
  finish({ ok: true });
  await m.settle();
});

test("deleting a secret refused as last-secret shows that line under the secret's row", async () => {
  const m = await make({ secretRemove: { error: "lastSecret" } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-remove");
  await m.click("pb-sec-1-remove-yes");
  assert.ok(has(en("settings.secrets.err.lastSecret")));
});

test("an issuer problem shows its note with the refresh button, which reads the variables again", async () => {
  let answer = { error: "notRunning" };
  const m = await open({ varsList: () => answer });
  assert.ok(has(en("settings.secrets.state.notRunning")));
  assert.ok(!state.ids.includes(ROW));
  answer = { error: "failed" };
  await m.click("pb-sec-refresh");
  assert.ok(has(en("settings.secrets.vars.state.failed")));
  answer = { vars: VARS, off: false };
  await m.click("pb-sec-refresh");
  assert.equal(m.named("varsList").length, 3);
  assert.equal(m.named("secretsList").length, 1);
  assert.ok(state.ids.includes(ROW));
  const none = await open({ hasIssuer: false });
  assert.equal(none.named("varsList").length, 0);
  assert.ok(has(en("settings.secrets.state.noIssuer")));
});

test("leave and a tab switch drop the form and the copied mark", async () => {
  const m = await open();
  await m.click(`${ROW}-copy`);
  await m.click("pb-sec-var-add");
  const f = m.st.varForm;
  secrets.leave(m.ctx);
  assert.equal(m.st.varForm, null);
  assert.equal(m.st.copied, null);
  assert.equal(f.name.released, 1);
  m.draw();
  await m.click(`${ROW}-copy`);
  await m.click(`${ROW}-change`);
  await m.click("pb-sec-tabs-journal");
  assert.equal(m.st.varForm, null);
  assert.equal(m.st.copied, null);
});

test("the value cell takes the free width", async () => {
  await open();
  const at = (pred, from = 0) => state.calls.findIndex((c, i) => i >= from && pred(c));
  const nameAt = at((c) => c[0] === "child" && c[1] === "DB_TEST_CONNECTION");
  const valueAt = at((c) => c[0] === "id" && c[1] === `${ROW}-value`);
  const copyAt = at((c) => c[0] === "id" && c[1] === `${ROW}-copy`);
  const names = (from, to) => state.calls.slice(from, to).map((c) => c[0]);
  const cell = names(nameAt + 1, valueAt);
  for (const k of ["flex_1", "min_w_0", "overflow_hidden"]) assert.ok(cell.includes(k), `cell ${k}`);
  const text = names(valueAt, at((c) => c[0] === "child", valueAt));
  for (const k of ["flex_shrink_1", "min_w_0", "truncate"]) assert.ok(text.includes(k), `value ${k}`);
  assert.ok(!text.includes("flex_1"), "a short value keeps its icon right after it");
  assert.ok(names(valueAt, copyAt).includes("flex_none"), "the copy wrapper does not shrink");
});

test("a cancelled remove's line does not move to another row after a row above is removed", async () => {
  const third = { name: "SENTRY_ORG", value: "example-org", changedAt: VARS[1].changedAt };
  let list = [...VARS, third];
  let answer = { error: "cancelled" };
  const m = await open({ varsList: () => ({ vars: list, off: false }), varRemove: () => answer });
  await m.click("pb-sec-var-1-remove");
  assert.ok(has(en("settings.secrets.err.cancelled")));
  answer = { ok: true };
  list = [VARS[1], third];
  await m.click(`${ROW}-remove`);
  assert.ok(!has(en("settings.secrets.err.cancelled")), "no row inherits the line of another");
});

test("an unknown on save keeps «This variable is gone» under the form after the reload drops the variable", async () => {
  let list = VARS;
  const m = await open({ varsList: () => ({ vars: list, off: false }), varSet: () => { list = [VARS[1]]; return { error: "unknown" }; } });
  await m.click(`${ROW}-change`);
  await m.click("pb-sec-var-save");
  assert.equal(m.named("varsList").length, 2);
  assert.ok(m.st.varForm, "the form stays");
  assert.ok(has(en("settings.secrets.vars.err.unknown")));
});
