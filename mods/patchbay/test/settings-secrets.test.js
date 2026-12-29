import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, InputState } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t, formatAge } from "../lib/i18n.js";
import { GRANT, LIST, en, deferred, make, has } from "./secrets-ui-kit.mjs";

const { secrets } = await import("../ui/settings-secrets.js");
const { SECTIONS } = await import("../ui/settings.js");
const { SECTION_IDS } = await import("../lib/settings.js");
const { forget } = await import("../ui/settings-secrets-act.js");

test("the section stands after trackers, is built, and has no reset (nothing of it lives in config)", () => {
  assert.equal(SECTION_IDS[SECTION_IDS.indexOf("trackers") + 1], "secrets");
  const s = SECTIONS.find((x) => x.id === "secrets");
  assert.equal(s, secrets);
  assert.equal(s.title(en), en("settings.section.secrets"));
  assert.equal(s.reset, undefined);
});

test("opening sweeps stale value files and lists; rows show the mono name and the meta", async () => {
  const m = await make();
  assert.equal(m.named("sweepValueFiles").length, 1);
  assert.equal(m.named("secretsList").length, 1);
  for (const id of ["pb-sec-tabs-list", "pb-sec-tabs-journal", "pb-sec-0", "pb-sec-1", "pb-sec-2", "pb-sec-add"]) assert.ok(state.ids.includes(id), id);
  assert.ok(has(en("settings.secrets.lead")));
  assert.ok(has(en("settings.secrets.thisMac")) && has("3") && has(en("settings.secrets.keychain")));
  assert.ok(has("JIRA_TOKEN"));
  assert.ok(has(`${en("settings.secrets.commands.many", { n: 2 })}${en("sep")}${en("settings.secrets.ago", { age: formatAge("en", 3 * 60000) })}`));
  assert.ok(has(en("settings.secrets.never")));
  assert.ok(has(en("settings.secrets.unreadable")));
});

test("a missing program never runs a list; each reason has its own note and no list", async () => {
  const none = await make({ hasIssuer: false });
  assert.equal(none.named("secretsList").length, 0);
  assert.ok(has(en("settings.secrets.state.noIssuer")));
  assert.ok(!state.ids.includes("pb-sec-add"));
  for (const code of ["notRunning", "otherBuild", "testMode", "failed"]) {
    const m = await make({ secretsList: { error: code } });
    m.draw();
    assert.ok(has(en(`settings.secrets.state.${code}`)), code);
    assert.ok(!state.ids.includes("pb-sec-1") && !state.ids.includes("pb-sec-add"), code);
  }
});

test("loading shows a quiet line; an empty list a note and the add button", async () => {
  const wait = deferred();
  const m = await make({ secretsList: () => wait.promise });
  m.draw();
  assert.ok(has(en("settings.secrets.loading")));
  wait.resolve({ secrets: [] });
  await m.settle(); m.draw();
  assert.ok(has(en("settings.secrets.empty")));
  assert.ok(state.ids.includes("pb-sec-add"));
});

test("an open readable secret: static name, dots, eye and pencil, project names, grant labels, trash", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  for (const id of ["pb-sec-1-env", "pb-sec-1-value", "pb-sec-1-show", "pb-sec-1-change", "pb-sec-1-remove",
    "pb-sec-1-projects", "pb-sec-1-projects-add", "pb-sec-1-grants"]) assert.ok(state.ids.includes(id), id);
  assert.ok(has("Patrons") && has("gone"), "a known project by name, an unknown one by id");
  assert.ok(has("~/w/patrons/tools/export.sh") && has("db-mcp"));
  const tips = state.calls.filter((c) => c[0] === "tooltip").map((c) => c[1]);
  assert.ok(tips.includes(GRANT.file), "the full path");
  assert.ok(!tips.some((tip) => tip.includes(GRANT.file) && tip.includes("Patrons")), "no project: «Always» holds in every project of the secret");
  assert.ok(tips.includes(en("settings.secrets.show")) && tips.includes(en("settings.secrets.change")) && tips.includes(en("settings.secrets.remove")));
});

test("twin grants of one command from two projects are one chip and one in the count; its ✕ revokes the first", async () => {
  const twin = { ...GRANT, id: "2F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B", project: "prints" };
  const twins = [{ name: "JIRA_TOKEN", projects: [], grants: [GRANT, twin], lastGiven: null, unreadable: false }];
  const m = await make({ secretsList: { secrets: twins } });
  assert.ok(has(`${en("settings.secrets.commands.one", { n: 1 })}${en("sep")}${en("settings.secrets.never")}`), "one command, not two");
  await m.click("pb-sec-0");
  assert.ok(state.ids.includes("pb-sec-0-grants-x-0"));
  assert.ok(!state.ids.includes("pb-sec-0-grants-x-1"), "the twin has no chip of its own");
  await m.click("pb-sec-0-grants-x-0");
  assert.deepEqual(m.named("grantRevoke"), [["grantRevoke", GRANT.id]]);
});

test("an empty project list reads as all projects", async () => {
  const m = await make();
  await m.click("pb-sec-0");
  assert.ok(has(en("settings.secrets.allProjects")));
});

test("eye shows the value and eye-off drops it from the state", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  assert.deepEqual(m.named("secretShow"), [["secretShow", "JIRA_TOKEN"]]);
  assert.ok(has("s3cr3t-value"));
  assert.ok(state.calls.some((c) => c[0] === "tooltip" && c[1] === en("settings.secrets.hide")));
  await m.click("pb-sec-1-show");
  assert.ok(!JSON.stringify(m.st).includes("s3cr3t-value"));
  assert.ok(!has("s3cr3t-value"));
});

test("leave drops the shown value, and a show that answers after leave is not kept", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  secrets.leave({ state: m.st }, { closing: false });
  assert.ok(!JSON.stringify(m.st).includes("s3cr3t-value"));
  const late = deferred();
  const n = await make({ secretShow: () => late.promise });
  await n.click("pb-sec-1");
  n.press("pb-sec-1-show");
  secrets.leave({ state: n.st }, { closing: true });
  late.resolve({ value: "late-value" });
  await n.settle();
  assert.ok(!JSON.stringify(n.st).includes("late-value"));
});

test("closing the card or switching to the journal drops the shown value", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  await m.click("pb-sec-1");
  assert.ok(!JSON.stringify(m.st).includes("s3cr3t-value"));
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  await m.click("pb-sec-tabs-journal");
  assert.ok(!JSON.stringify(m.st).includes("s3cr3t-value"));
  assert.ok(state.ids.includes("pb-sec-journal"));
  assert.ok(!state.ids.includes("pb-sec-add"));
});

test("pencil opens a masked field; save sends the typed value, releases the field and reloads", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-change");
  const f = m.st.inputs.value;
  assert.ok(f.masked);
  assert.ok(state.ids.includes("pb-sec-1-new-value"));
  await m.click("pb-sec-1-save");
  assert.ok(has(en("settings.secrets.err.empty")));
  assert.equal(m.named("secretSet").length, 0);
  f.set_value("new-one");
  await m.click("pb-sec-1-save");
  assert.deepEqual(m.named("secretSet"), [["secretSet", "JIRA_TOKEN", "new-one"]]);
  assert.equal(f.released, 1);
  assert.equal(f.value(), "");
  assert.equal(m.st.inputs.value, undefined);
  assert.equal(m.named("secretsList").length, 2);
  assert.ok(state.ids.includes("pb-sec-1-change"));
});

test("a cancelled Touch ID is a calm line under the row and the typed value is released", async () => {
  const m = await make({ secretSet: { error: "cancelled" } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-change");
  const f = m.st.inputs.value;
  f.set_value("typed");
  await m.click("pb-sec-1-save");
  assert.equal(f.released, 1);
  assert.ok(has(en("settings.secrets.err.cancelled")));
  const c = tokens(true).color;
  const colorBefore = (text) => {
    const i = state.calls.findIndex((x) => x[0] === "child" && x[1] === text);
    return state.calls.slice(0, i).findLast((x) => x[0] === "text_color")[1];
  };
  assert.equal(colorBefore(en("settings.secrets.err.cancelled")), c.fg3);
  const bad = await make({ secretSet: { error: "store" } });
  await bad.click("pb-sec-1");
  await bad.click("pb-sec-1-change");
  bad.st.inputs.value.set_value("typed");
  await bad.click("pb-sec-1-save");
  assert.ok(has(en("settings.secrets.err.store")));
  assert.equal(colorBefore(en("settings.secrets.err.store")), c.wait);
});

test("while a Touch ID call runs the control waits and every other action is off", async () => {
  const wait = deferred();
  const m = await make({ secretShow: () => wait.promise });
  await m.click("pb-sec-1");
  m.press("pb-sec-1-show");
  assert.ok(has(en("settings.secrets.waiting")));
  assert.ok(!state.clicks["pb-sec-1-change"], "pencil off");
  assert.ok(!state.clicks["pb-sec-1-remove"], "trash off");
  assert.ok(!state.clicks["pb-sec-1-projects-add"], "no project add");
  assert.ok(!state.clicks["pb-sec-1-grants-x-0"], "no revoke");
  assert.ok(!state.clicks["pb-sec-add"], "no add");
  assert.ok(!state.clicks["pb-sec-0"], "no other card");
  wait.resolve({ value: "v" });
  await m.settle(); m.draw();
  assert.ok(state.clicks["pb-sec-1-change"]);
  assert.equal(m.named("secretShow").length, 1);
});

test("projects: a pick adds through Touch ID, a cross removes; grants revoke by id", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-projects-add");
  assert.ok(state.ids.includes("pb-sec-1-pick-1") && state.ids.includes("pb-sec-1-pick-2"));
  assert.ok(!state.ids.includes("pb-sec-1-pick-0"), "only the remaining ones");
  await m.click("pb-sec-1-pick-2");
  assert.deepEqual(m.named("secretProjects").at(-1), ["secretProjects", "JIRA_TOKEN", ["patrons", "gone", "herdr"]]);
  await m.click("pb-sec-1-projects-x-1");
  assert.deepEqual(m.named("secretProjects").at(-1), ["secretProjects", "JIRA_TOKEN", ["patrons"]]);
  await m.click("pb-sec-1-grants-x-0");
  assert.deepEqual(m.named("grantRevoke"), [["grantRevoke", GRANT.id]]);
});

test("trash asks in the row; yes removes, no goes back", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-remove");
  assert.ok(has(en("settings.secrets.removeAsk", { name: "JIRA_TOKEN" })));
  await m.click("pb-sec-1-remove-no");
  assert.ok(state.ids.includes("pb-sec-1-remove"));
  assert.equal(m.named("secretRemove").length, 0);
  await m.click("pb-sec-1-remove");
  await m.click("pb-sec-1-remove-yes");
  assert.deepEqual(m.named("secretRemove"), [["secretRemove", "JIRA_TOKEN"]]);
  assert.equal(m.st.open, null);
});

test("an unreadable secret: the line, a masked field and save; no eye, pencil, projects or grants", async () => {
  const m = await make();
  await m.click("pb-sec-2");
  assert.ok(has(en("settings.secrets.unreadableBody")));
  for (const id of ["pb-sec-2-again", "pb-sec-2-again-save", "pb-sec-2-remove"]) assert.ok(state.ids.includes(id), id);
  for (const id of ["pb-sec-2-show", "pb-sec-2-change", "pb-sec-2-projects", "pb-sec-2-grants"]) assert.ok(!state.ids.includes(id), id);
  const f = m.st.inputs.value;
  assert.ok(f.masked);
  f.set_value("again-value");
  await m.click("pb-sec-2-again-save");
  assert.deepEqual(m.named("secretAdd"), [["secretAdd", "OLD_KEY", "again-value", ["prints"]]]);
  assert.equal(f.released, 1);
});

test("the add form says invalid and exists before any call", async () => {
  const m = await make();
  await m.click("pb-sec-add");
  for (const id of ["pb-sec-new-name", "pb-sec-new-value", "pb-sec-new-projects", "pb-sec-new-add", "pb-sec-new-cancel"]) assert.ok(state.ids.includes(id), id);
  const { form } = m.st;
  assert.ok(form.value.masked);
  assert.ok(!form.name.masked);
  form.name.set_value("bad name");
  form.value.set_value("x");
  await m.click("pb-sec-new-add");
  assert.ok(has(en("settings.secrets.err.badName")));
  form.name.set_value("JIRA_TOKEN");
  await m.click("pb-sec-new-add");
  assert.ok(has(en("settings.secrets.err.exists")));
  assert.equal(m.named("secretAdd").length, 0);
});

test("add sends the typed value with the picked projects and releases both fields", async () => {
  const m = await make();
  await m.click("pb-sec-add");
  const { form } = m.st;
  await m.click("pb-sec-new-projects-add");
  await m.click("pb-sec-new-pick-0");
  form.name.set_value("NEW_TOKEN");
  form.value.set_value("typed-secret");
  await m.click("pb-sec-new-add");
  assert.deepEqual(m.named("secretAdd"), [["secretAdd", "NEW_TOKEN", "typed-secret", ["patrons"]]]);
  assert.equal(form.value.released, 1);
  assert.equal(form.value.value(), "");
  assert.equal(form.name.released, 1);
  assert.equal(m.st.form, null);
  assert.ok(state.ids.includes("pb-sec-add"));
});

test("a failed add keeps the form, releases the typed value and gives an empty field", async () => {
  const m = await make({ secretAdd: { error: "cancelled" } });
  await m.click("pb-sec-add");
  const first = m.st.form.value;
  m.st.form.name.set_value("NEW_TOKEN");
  first.set_value("typed-secret");
  await m.click("pb-sec-new-add");
  assert.equal(first.released, 1);
  assert.notEqual(m.st.form.value, first);
  assert.equal(m.st.form.value.value(), "");
  assert.ok(has(en("settings.secrets.err.cancelled")));
});

test("leave drops the form and every value field", async () => {
  const m = await make();
  await m.click("pb-sec-add");
  const { form } = m.st;
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-change");
  const f = m.st.inputs.value;
  secrets.leave({ state: m.st }, { closing: true });
  assert.equal(m.st.form, null);
  assert.equal(m.st.inputs.value, undefined);
  assert.equal(f.released, 1);
  assert.equal(form.value.released, 1);
  assert.equal(form.name.released, 1);
});

test("a long name in the delete question truncates and the meta steps aside, so the head never overflows", async () => {
  const long = `A${"B".repeat(63)}`;
  const m = await make({ secretsList: { secrets: [{ name: long, projects: [], grants: [], lastGiven: null, unreadable: false }] } });
  await m.click("pb-sec-0");
  await m.click("pb-sec-0-remove");
  const ask = en("settings.secrets.removeAsk", { name: long });
  const i = state.calls.findIndex((x) => x[0] === "child" && x[1] === ask);
  assert.ok(i > 0);
  assert.ok(state.calls.slice(Math.max(0, i - 6), i).some((x) => x[0] === "truncate"), "the question truncates");
  assert.ok(!has(en("settings.secrets.never")), "no meta while asking");
});

test("a shown value can be hidden while another call waits for Touch ID", async () => {
  const wait = deferred();
  const m = await make({ secretProjects: () => wait.promise });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  m.press("pb-sec-1-projects-x-1");
  assert.ok(has(en("settings.secrets.waiting")));
  m.press("pb-sec-1-show");
  assert.ok(!JSON.stringify(m.st).includes("s3cr3t-value"));
  assert.ok(!state.clicks["pb-sec-1-show"], "eye is off again while busy");
  wait.resolve({ ok: true });
  await m.settle();
});

test("review: eye-off while an add waits keeps the add's outcome: the form closes on success, its field is renewed on failure", async () => {
  for (const [result, closed] of [[{ ok: true }, true], [{ error: "cancelled" }, false]]) {
    const wait = deferred();
    const m = await make({ secretAdd: () => wait.promise });
    await m.click("pb-sec-1");
    await m.click("pb-sec-1-show");
    await m.click("pb-sec-add");
    const form = m.st.form;
    const first = form.value;
    form.name.set_value("NEW_TOKEN");
    first.set_value("typed");
    m.press("pb-sec-new-add");
    m.press("pb-sec-1-show");
    assert.equal(m.st.shown, null);
    wait.resolve(result);
    await m.settle(); m.draw();
    assert.equal(first.released, 1);
    if (closed) assert.equal(m.st.form, null);
    else {
      assert.notEqual(m.st.form.value, first);
      assert.equal(m.st.form.value.released, 0);
      assert.ok(has(en("settings.secrets.err.cancelled")));
    }
  }
});

test("review: after an eye-off in between, a failed revoke shows its line and a successful delete closes the card", async () => {
  const wait = deferred();
  const m = await make({ grantRevoke: () => wait.promise });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  m.press("pb-sec-1-grants-x-0");
  m.press("pb-sec-1-show");
  wait.resolve({ error: "store" });
  await m.settle(); m.draw();
  assert.ok(has(en("settings.secrets.err.store")));
  const del = deferred();
  const n = await make({ secretRemove: () => del.promise });
  await n.click("pb-sec-1");
  await n.click("pb-sec-1-show");
  await n.click("pb-sec-1-remove");
  n.press("pb-sec-1-remove-yes");
  n.press("pb-sec-1-show");
  del.resolve({ ok: true });
  await n.settle();
  assert.equal(n.st.open, null);
});

test("review: removing the last project asks first; Open widens, Cancel goes back, closing forgets the question", async () => {
  const one = [{ name: "ONE", projects: ["patrons"], grants: [], lastGiven: null, unreadable: false }];
  const m = await make({ secretsList: { secrets: one } });
  await m.click("pb-sec-0");
  await m.click("pb-sec-0-projects-x-0");
  assert.equal(m.named("secretProjects").length, 0);
  assert.ok(has(en("settings.secrets.widenAsk")));
  await m.click("pb-sec-0-widen-no");
  assert.ok(!has(en("settings.secrets.widenAsk")));
  await m.click("pb-sec-0-projects-x-0");
  await m.click("pb-sec-0");
  assert.equal(m.st.widen, null);
  await m.click("pb-sec-0");
  await m.click("pb-sec-0-projects-x-0");
  await m.click("pb-sec-0-widen-yes");
  assert.deepEqual(m.named("secretProjects"), [["secretProjects", "ONE", []]]);
  assert.equal(m.st.widen, null);
});

test("review: a late show answer does not come back after leave, nor after what a tab switch or a card close forget", async () => {
  const late = deferred();
  const m = await make({ secretShow: () => late.promise });
  await m.click("pb-sec-1");
  m.press("pb-sec-1-show");
  secrets.leave({ state: m.st }, { closing: false });
  late.resolve({ value: "late-1" });
  await m.settle();
  assert.ok(!JSON.stringify(m.st).includes("late-1"));
  const wait = deferred();
  const n = await make({ secretShow: () => wait.promise });
  await n.click("pb-sec-1");
  n.draw();
  const card = state.clicks["pb-sec-1"];
  n.press("pb-sec-1-show");
  state.clicks["pb-sec-tabs-journal"]({}, n.cx);
  card({}, n.cx);
  assert.equal(n.st.tab, "list", "no tab switch while the call runs");
  assert.equal(n.st.open, "JIRA_TOKEN", "no card close while the call runs");
  forget(n.st);
  wait.resolve({ value: "late-2" });
  await n.settle();
  assert.ok(!JSON.stringify(n.st).includes("late-2"), "what a tab switch and a card close call");
});

test("review: a second call cannot start while one runs, by a stale click or by Enter", async () => {
  const wait = deferred();
  const m = await make({ secretShow: () => wait.promise });
  await m.click("pb-sec-add");
  m.st.form.name.set_value("NEW_TOKEN");
  m.st.form.value.set_value("v");
  await m.click("pb-sec-1");
  m.draw();
  const eye = state.clicks["pb-sec-1-show"];
  eye({}, m.cx);
  eye({}, m.cx);
  assert.equal(m.named("secretShow").length, 1);
  m.st.act.add(m.cx);
  m.st.editing = "JIRA_TOKEN";
  m.st.inputs.value = m.st.form.value;
  m.st.act.value(m.cx);
  assert.equal(m.named("secretAdd").length, 0);
  assert.equal(m.named("secretSet").length, 0);
  wait.resolve({ value: "x" });
  await m.settle();
});

test("review: an unknown answer reloads the list; refresh reloads; coming back to the tab reloads", async () => {
  const m = await make({ secretRemove: { error: "unknown" } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-remove");
  await m.click("pb-sec-1-remove-yes");
  assert.equal(m.named("secretsList").length, 2);
  await m.click("pb-sec-refresh");
  assert.equal(m.named("secretsList").length, 3);
  assert.ok(state.calls.some((c) => c[0] === "tooltip" && c[1] === en("settings.secrets.refresh")));
  await m.click("pb-sec-tabs-journal");
  await m.click("pb-sec-tabs-list");
  assert.equal(m.named("secretsList").length, 4);
});

test("review: closing a card and leaving clear the error lines", async () => {
  const m = await make({ grantRevoke: { error: "store" } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-grants-x-0");
  assert.ok(has(en("settings.secrets.err.store")));
  await m.click("pb-sec-1");
  await m.click("pb-sec-1");
  assert.ok(!has(en("settings.secrets.err.store")));
  await m.click("pb-sec-1-grants-x-0");
  secrets.leave({ state: m.st }, { closing: false });
  assert.deepEqual(m.st.err, {});
});

test("review: while busy the edit row, the delete and widen questions and the tabs take no click", async () => {
  const wait = deferred();
  const m = await make({ secretShow: () => wait.promise, secretsList: { secrets: [...LIST, { name: "ZED", projects: ["patrons"], grants: [], lastGiven: null, unreadable: false }] } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-remove");
  m.st.editing = "JIRA_TOKEN";
  m.st.inputs.value = InputState.new({});
  m.st.widen = "JIRA_TOKEN";
  m.st.busy = "ZED:show";
  m.draw();
  for (const id of ["pb-sec-1-save", "pb-sec-1-cancel", "pb-sec-1-remove-yes", "pb-sec-1-remove-no", "pb-sec-1-widen-yes", "pb-sec-1-widen-no"]) {
    assert.ok(state.ids.includes(id), id);
    assert.ok(!state.clicks[id], id);
  }
  state.clicks["pb-sec-tabs-journal"]({}, m.cx);
  assert.equal(m.st.tab, "list");
  m.st.busy = null;
});

test("review: a record whose name the program would refuse is a row without actions, and ids never carry list text", async () => {
  const odd = [{ name: "rm -rf $HOME", projects: ["x y"], grants: [{ id: "0F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B", file: "/a b", project: null }], lastGiven: null, unreadable: false }];
  const m = await make({ secretsList: { secrets: [...odd, ...LIST] } });
  assert.ok(has("rm -rf $HOME") && has(en("settings.secrets.badName")));
  assert.ok(state.ids.includes("pb-sec-0"));
  assert.ok(!state.clicks["pb-sec-0"]);
  await m.click("pb-sec-2");
  assert.ok(state.ids.every((id) => !/JIRA|GITLAB|patrons|0F8E|rm -rf/.test(id)), state.ids.join(" "));
});

test("review: the delete question takes its own click, so the card stays open", async () => {
  const m = await make();
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-remove");
  await m.click("pb-sec-1-remove-ask");
  assert.equal(m.st.open, "JIRA_TOKEN");
  assert.equal(m.st.confirm, "JIRA_TOKEN");
});

test("review: a refused value or project reads neutrally; the name rule is the add form's own line", () => {
  assert.notEqual(en("settings.secrets.err.invalid"), en("settings.secrets.err.badName"));
  assert.equal(t("ru", "settings.secrets.err.invalid"), "Программа не приняла значение или проект");
});
