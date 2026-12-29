import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { NOW, deferred, make, has, en } from "./secrets-ui-kit.mjs";
import { formatClock, t } from "../lib/i18n.js";

const MIN = 60000;
const DAY = 86400000;
const line = (over) => ({ at: NOW - MIN, name: "JIRA_TOKEN", command: "tools/jira-sync.sh", project: "patrons", machine: "mac", result: "given", reason: null, ...over });
const LINES = [
  line(),
  line({ at: NOW - 2 * MIN, name: "GITLAB_TOKEN", command: "glab mr list", project: null, result: "denied", reason: "denied" }),
  line({ at: NOW - DAY, name: "OLD_KEY", command: "run.sh", project: "gone", result: "denied", reason: "timeout" }),
];

const open = async (over = {}) => {
  const m = await make({ secretsJournal: { lines: LINES }, ...over });
  await m.click("pb-sec-tabs-journal");
  return m;
};
const tipOf = (text) => state.calls.some((c) => c[0] === "tooltip" && c[1] === text);

test("journal: opening the tab asks for the last 500 lines", async () => {
  const m = await open();
  assert.deepEqual(m.named("secretsJournal"), [["secretsJournal", 500]]);
});

test("journal: rows are grouped by day with a head and a count", async () => {
  await open();
  assert.ok(has("Today"));
  assert.ok(has("Yesterday"));
  assert.ok(state.ids.includes("pb-sec-j-0"));
  assert.ok(state.ids.includes("pb-sec-j-2"));
  assert.ok(!state.ids.includes("pb-sec-j-3"));
});

test("journal: a row shows time, secret, command, project name and result", async () => {
  await open();
  for (const x of [formatClock(NOW - MIN), "JIRA_TOKEN", "tools/jira-sync.sh", "Patrons", "given"]) assert.ok(has(x), x);
});

test("journal: an unknown project id is shown as it is, no project as outside projects", async () => {
  await open();
  assert.ok(has("gone"));
  assert.ok(has("outside projects"));
});

const weightBefore = (word) => {
  const calls = state.calls.filter((c) => c[0] === "child" && c[1] === word).length;
  assert.ok(calls > 0, word);
  return state.calls.map((c, i) => (c[0] === "child" && c[1] === word ? state.calls.slice(0, i).findLast((x) => x[0] === "font_weight")[1] : null)).filter(Boolean);
};

test("journal: a denied result is bold, a given one is not", async () => {
  await open();
  assert.deepEqual(weightBefore("denied"), [600, 600]);
  assert.deepEqual(weightBefore("given"), [400]);
});

test("journal: a denied row explains the reason in words, a given row has no tooltip", async () => {
  await open();
  assert.ok(tipOf(en("settings.secrets.journal.reason.denied")));
  assert.ok(tipOf(en("settings.secrets.journal.reason.timeout")));
  const commands = new Set(LINES.map((l) => l.command));
  assert.equal(state.calls.filter((c) => c[0] === "tooltip" && !commands.has(c[1])).length, 2, "only the denied rows explain");
});

test("journal: every reason the program writes has its own words, anything else is the generic refusal", async () => {
  const reasons = ["denied", "timeout", "no-ui", "out-of-scope", "unknown", "unreadable"];
  const words = new Set();
  for (const r of reasons) {
    const key = `settings.secrets.journal.reason.${r}`;
    assert.notEqual(en(key), key, r);
    words.add(en(key));
  }
  assert.equal(words.size, reasons.length);
  await open({ secretsJournal: { lines: [line({ result: "denied", reason: "<weird>" })] } });
  assert.ok(tipOf(en("settings.secrets.journal.reason.other")));
  await open({ secretsJournal: { lines: [line({ result: "denied", reason: null })] } });
  assert.ok(tipOf(en("settings.secrets.journal.reason.other")));
});

test("journal: ids come from indexes, never from the text of a line", async () => {
  await open({ secretsJournal: { lines: [line({ name: "EVIL_NAME", command: "evil cmd" })] } });
  assert.ok(state.ids.every((id) => !String(id).includes("EVIL") && !String(id).includes("evil")));
});

test("journal: loading shows a quiet line until the answer comes", async () => {
  const d = deferred();
  const m = await make({ secretsJournal: () => d.promise });
  await m.click("pb-sec-tabs-journal");
  assert.ok(has(en("settings.secrets.journal.loading")));
  d.resolve({ lines: LINES });
  await m.settle();
  m.draw();
  assert.ok(!has(en("settings.secrets.journal.loading")));
  assert.ok(has("JIRA_TOKEN"));
});

test("journal: an empty journal says nobody has asked yet", async () => {
  await open({ secretsJournal: { lines: [] } });
  assert.ok(has("No secret has been asked for yet"));
});

test("journal: a program problem is shown as the list shows it", async () => {
  await open({ secretsJournal: { error: "notRunning" } });
  assert.ok(has(en("settings.secrets.state.notRunning")));
  await open({ secretsJournal: { error: "weird" } });
  assert.ok(has(en("settings.secrets.state.failed")));
});

test("journal: a missing program is the not installed state", async () => {
  await open({ hasIssuer: false });
  assert.ok(has(en("settings.secrets.state.noIssuer")));
});

test("journal: exactly 500 lines add the quiet last line, fewer do not", async () => {
  await open({ secretsJournal: { lines: Array.from({ length: 500 }, (_x, i) => line({ at: NOW - i * 1000 })) } });
  assert.ok(has("The last 500 are shown"));
  await open();
  assert.ok(!has("The last 500 are shown"));
});

test("journal: the journal reloads each time the tab is opened", async () => {
  const m = await open();
  await m.click("pb-sec-tabs-list");
  await m.click("pb-sec-tabs-journal");
  assert.equal(m.named("secretsJournal").length, 2);
});

test("journal: a late answer of an earlier open does not replace a later one", async () => {
  const first = deferred(), second = deferred();
  const answers = [first.promise, second.promise];
  const m = await make({ secretsJournal: () => answers.shift() });
  await m.click("pb-sec-tabs-journal");
  await m.click("pb-sec-tabs-list");
  await m.click("pb-sec-tabs-journal");
  second.resolve({ lines: [line({ name: "NEW_ONE" })] });
  await m.settle();
  first.resolve({ lines: [line({ name: "OLD_ONE" })] });
  await m.settle();
  m.draw();
  assert.ok(has("NEW_ONE"));
  assert.ok(!has("OLD_ONE"));
});

test("journal: a re-init while a read is in flight does not let the stale answer pass", async () => {
  const stale = deferred();
  const answers = [stale.promise, { lines: [line({ name: "FRESH" })] }];
  const m = await make({ secretsJournal: () => answers.shift() });
  await m.click("pb-sec-tabs-journal");
  const { secrets } = await import("../ui/settings-secrets.js");
  secrets.init(m.ctx, m.acx());
  await m.settle();
  assert.equal(m.st.jloads, 1);
  await m.click("pb-sec-tabs-journal");
  assert.equal(m.st.jloads, 2);
  stale.resolve({ lines: [line({ name: "STALE" })] });
  await m.settle();
  assert.deepEqual(m.st.journal.map((x) => x.name), ["FRESH"]);
});

test("journal: a late answer after switching to the list leaves the list state alone", async () => {
  const d = deferred();
  const m = await make({ secretsJournal: () => d.promise });
  await m.click("pb-sec-tabs-journal");
  await m.click("pb-sec-tabs-list");
  const before = JSON.stringify({ s: m.st.secrets, o: m.st.open, e: m.st.error, t: m.st.tab });
  d.resolve({ lines: LINES });
  await m.settle();
  assert.equal(JSON.stringify({ s: m.st.secrets, o: m.st.open, e: m.st.error, t: m.st.tab }), before);
  m.draw();
  assert.ok(has("GITLAB_TOKEN"));
});

const headsOf = () => state.calls.filter((c) => c[0] === "child" && typeof c[1] === "string");

test("journal: a line 8 days old is under Older and makes no date head", async () => {
  await open({ secretsJournal: { lines: [line({ at: NOW - 8 * DAY })] } });
  assert.ok(has("Older"));
  const months = en("chat.months").split(",");
  assert.ok(!headsOf().some((c) => months.some((mo) => c[1].endsWith(` ${mo}`))));
});

test("journal: a line 3 days old is under a dated head", async () => {
  await open({ secretsJournal: { lines: [line({ at: NOW - 3 * DAY })] } });
  const d = new Date(NOW - 3 * DAY);
  assert.ok(has(`${d.getDate()} ${en("chat.months").split(",")[d.getMonth()]}`));
});

test("journal: hostile lines render without throwing", async () => {
  const m = await open({ secretsJournal: { lines: [line({ at: 0, command: "", project: "", name: "X" }), line({ at: 0, command: "", project: null, result: "", reason: "" })] } });
  assert.ok(has("Older"));
  assert.ok(m.st.journal.length === 2);
});

test("journal: the head shows the count of its day", async () => {
  await open();
  assert.ok(has("2"));
  assert.ok(has("1"));
});

test("journal: columns run time, secret, command, project, result", async () => {
  await open({ secretsJournal: { lines: [line({ at: NOW - MIN })] } });
  const texts = state.texts;
  const order = [formatClock(NOW - MIN), "JIRA_TOKEN", "tools/jira-sync.sh", "Patrons", "given"].map((x) => texts.indexOf(x));
  assert.ok(order.every((i) => i >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("journal: the command cell is the widest flexible column, keeps a minimum and carries the full command as a tooltip", async () => {
  await open();
  assert.ok(state.ids.includes("pb-sec-j-0-cmd"));
  assert.ok(tipOf("tools/jira-sync.sh"));
  assert.ok(tipOf("glab mr list"));
  assert.ok(!state.calls.some((c) => c[0] === "w" && c[1] === 184), "no wide secret column");
  assert.ok(!state.calls.some((c) => c[0] === "w" && c[1] === 160), "no wide project column");
});

const tipAfterId = (id) => {
  const at = state.calls.findIndex((c) => c[0] === "id" && c[1] === id);
  assert.ok(at >= 0, id);
  const next = state.calls.findIndex((c, i) => i > at && c[0] === "id");
  return state.calls.slice(at, next < 0 ? undefined : next).find((c) => c[0] === "tooltip")?.[1] ?? null;
};

test("journal: the refusal reason sits on the word «denied», not on the row the command's tooltip covers", async () => {
  await open();
  assert.equal(tipAfterId("pb-sec-j-1"), null);
  assert.equal(tipAfterId("pb-sec-j-1-result"), en("settings.secrets.journal.reason.denied"));
  assert.equal(tipAfterId("pb-sec-j-2-result"), en("settings.secrets.journal.reason.timeout"));
  assert.equal(tipAfterId("pb-sec-j-0-result"), null);
});

test("journal: a moved row says handed over and an adopted one taken over, both in the quiet weight of a given one", async () => {
  await open({ secretsJournal: { lines: [line({ result: "moved", project: null }), line({ at: NOW - 3 * MIN, name: "B", result: "adopted", project: null })] } });
  assert.equal(en("settings.secrets.journal.moved"), "handed over");
  assert.equal(en("settings.secrets.journal.adopted"), "taken over");
  assert.deepEqual(weightBefore("handed over"), [400]);
  assert.deepEqual(weightBefore("taken over"), [400]);
  assert.ok(!has("denied"));
});

test("journal: added, removed and the variable forms of handed and taken show their own words, not bold", async () => {
  const rows = [["added", "JIRA_URL"], ["removed", "GITLAB_HOST"], ["moved-variable", "SENTRY_ORG"], ["adopted-variable", "LLM_BASE_URL"]];
  await open({ secretsJournal: { lines: rows.map(([result, name], i) => line({ at: NOW - (i + 1) * MIN, name, command: "Patchbay", result, project: null })) } });
  const ru = (k) => t("ru", k);
  assert.deepEqual([ru("settings.secrets.journal.added"), ru("settings.secrets.journal.removed"), ru("settings.secrets.journal.movedVariable"), ru("settings.secrets.journal.adoptedVariable")],
    ["добавлена", "удалена", "передана", "принята"]);
  for (const key of ["added", "removed", "movedVariable", "adoptedVariable"]) {
    const word = en(`settings.secrets.journal.${key}`);
    assert.ok(has(word), key);
    assert.deepEqual(weightBefore(word), [400], key);
  }
  assert.ok(!has(en("settings.secrets.journal.given")));
});
