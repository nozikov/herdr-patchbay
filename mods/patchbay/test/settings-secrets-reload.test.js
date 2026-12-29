import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIST, deferred, make, has, en } from "./secrets-ui-kit.mjs";

const { act, load } = await import("../ui/settings-secrets-act.js");

test("review 2: a reload forgets state of names that are gone, and a shown value of a secret that became unreadable", async () => {
  let list = LIST;
  const m = await make({ secretsList: () => ({ secrets: list }) });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  m.st.confirm = "JIRA_TOKEN"; m.st.widen = "JIRA_TOKEN"; m.st.list = "JIRA_TOKEN";
  list = LIST.filter((x) => x.name !== "JIRA_TOKEN");
  await m.click("pb-sec-refresh");
  for (const k of ["shown", "open", "confirm", "widen", "list"]) assert.equal(m.st[k], null, k);
  list = LIST;
  await m.click("pb-sec-refresh");
  await m.click("pb-sec-1");
  assert.ok(!has("s3cr3t-value"));
  await m.click("pb-sec-1-change");
  const f = m.st.inputs.value;
  list = LIST.filter((x) => x.name !== "JIRA_TOKEN");
  await m.click("pb-sec-refresh");
  assert.equal(m.st.inputs.value, undefined);
  assert.equal(f.released, 1);
  list = LIST;
  await m.click("pb-sec-refresh");
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  list = LIST.map((x) => (x.name === "JIRA_TOKEN" ? { ...x, unreadable: true } : x));
  await m.click("pb-sec-refresh");
  assert.equal(m.st.shown, null);
});

test("review 2: an unknown answer to a show reloads the list too", async () => {
  const m = await make({ secretShow: { error: "unknown" } });
  await m.click("pb-sec-1");
  await m.click("pb-sec-1-show");
  assert.equal(m.named("secretsList").length, 2);
});

test("review 2: a release that throws still clears busy, reloads and redraws", async () => {
  const lists = [];
  const st = { err: {}, epoch: 0, busy: null };
  const v = { st, sec: { hasIssuer: async () => true, secretsList: async () => { lists.push(1); return { secrets: [] }; } } };
  let notified = 0, job;
  const cx = { notify() { notified++; }, spawn(f) { job = f(cx); } };
  act(v, "k", async () => ({ ok: true }), cx, { release: () => { throw new Error("boom"); } });
  await job.catch(() => {});
  assert.equal(st.busy, null);
  assert.equal(lists.length, 1);
  assert.equal(notified, 2);
});

test("review 2: overlapping list reads apply only the latest", async () => {
  const first = deferred(), second = deferred();
  const answers = [first.promise, second.promise];
  const st = {};
  const sec = { hasIssuer: async () => true, secretsList: () => answers.shift() };
  const a = load(st, sec), b = load(st, sec);
  await new Promise((r) => setImmediate(r));
  second.resolve({ secrets: [{ name: "NEW", projects: [], grants: [], lastGiven: null, unreadable: false }] });
  await b;
  first.resolve({ secrets: [{ name: "OLD", projects: [], grants: [], lastGiven: null, unreadable: false }] });
  await a;
  assert.deepEqual(st.secrets.map((x) => x.name), ["NEW"]);
});

const JOURNAL = [{ at: Date.now() - 60000, name: "JIRA_TOKEN", command: "tools/jira-sync.sh", project: "patrons", machine: "mac", result: "given", reason: null }];

test("stale context: opening the journal shows loading, then draws the rows through a spawned context's notify", async () => {
  const d = deferred();
  const m = await make({ secretsJournal: () => d.promise });
  m.press("pb-sec-tabs-journal");
  assert.ok(has(en("settings.secrets.journal.loading")));
  const before = m.notes.spawned;
  d.resolve({ lines: JOURNAL });
  await m.settle();
  assert.ok(m.notes.spawned > before, "the rows are drawn by a notify on the spawned context");
  m.draw();
  assert.ok(has("tools/jira-sync.sh"));
});

test("stale context: the refresh button redraws the new list through a spawned context's notify", async () => {
  let list = LIST;
  const m = await make({ secretsList: () => ({ secrets: list }) });
  list = LIST.filter((x) => x.name !== "GITLAB_TOKEN");
  const before = m.notes.spawned;
  await m.click("pb-sec-refresh");
  assert.ok(m.notes.spawned > before);
  assert.ok(!has("GITLAB_TOKEN"));
});

test("stale context: coming back to the secrets tab redraws the list through a spawned context's notify", async () => {
  const m = await make();
  await m.click("pb-sec-tabs-journal");
  const before = m.notes.spawned;
  await m.click("pb-sec-tabs-list");
  assert.ok(m.notes.spawned > before);
  assert.ok(has("GITLAB_TOKEN"));
});

test("an issuer problem note carries the refresh button, which asks for the program again and reads the list", async () => {
  let issuer = false;
  let list = { error: "notRunning" };
  const m = await make({ hasIssuer: () => issuer, secretsList: () => list });
  assert.ok(has(en("settings.secrets.state.noIssuer")));
  await m.click("pb-sec-refresh");
  assert.equal(m.named("hasIssuer").length, 2);
  issuer = true;
  await m.click("pb-sec-refresh");
  assert.ok(has(en("settings.secrets.state.notRunning")));
  list = { secrets: LIST };
  await m.click("pb-sec-refresh");
  assert.equal(m.named("hasIssuer").length, 4);
  assert.ok(has("GITLAB_TOKEN"));
  for (const problem of ["otherBuild", "testMode", "failed"]) {
    list = { error: problem };
    await m.click("pb-sec-refresh");
    assert.ok(has(en(`settings.secrets.state.${problem}`)), problem);
  }
  list = { secrets: LIST };
  await m.click("pb-sec-refresh");
  assert.ok(has("GITLAB_TOKEN"));
});
