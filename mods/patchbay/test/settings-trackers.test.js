import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { trackers } = await import("../ui/settings-trackers.js");
const HOME = "/Users/me";
const SECRET = "glpat-SECRETSECRET1234";
const RAW = `{
  "language": "en",
  "trackers": {
    "gitlab": { "url": "https://gitlab.example" },
    "reviewRepos": ["gitlab:grp/proj", "github:acme/*"],
    "freshDays": 7,
    "refresh": 5
  }
}
`;

function make(raw = RAW, { has = { jira: false, gitlab: true }, saveResult = { ok: true }, tasks = null, lang = "en" } = {}) {
  const writes = [], saved = [], asks = [];
  let pending = [];
  const cx = { stop_propagation() {}, notify() {}, spawn(f) { const p = f(cx); pending.push(p); return p; } };
  const ctx = {
    tk: tokens(true), t: (k, p) => t(lang, k, p), raw, config: parseConfig(raw, HOME), props: {}, state: {}, home: HOME,
    save: (edit) => {
      try {
        const next = edit(ctx.raw);
        if (next !== ctx.raw) { writes.push(next); ctx.raw = next; ctx.config = parseConfig(next, HOME); }
        return Promise.resolve({ ok: true, changed: true, text: next });
      } catch (e) { return Promise.resolve({ ok: false, error: e.message }); }
    },
    tokens: { has: async (a) => has[a] === true, save: async (a, tok) => { saved.push([a, tok]); return saveResult; } },
    tasksState: () => tasks,
    askRefresh: () => asks.push(1),
  };
  trackers.init(ctx, cx);
  const settle = async () => { while (pending.length) { const n = pending; pending = []; await Promise.all(n); } };
  const draw = () => { reset(); return trackers.render(ctx); };
  draw();
  const click = async (id) => { draw(); assert.ok(state.clicks[id], `${id} takes a click`); state.clicks[id]({}, cx); await settle(); draw(); };
  const fire = async (input, ev) => { input.fire(ev, cx); await settle(); draw(); };
  return { ctx, writes, saved, asks, cx, settle, draw, click, fire, inputs: ctx.state.inputs, st: ctx.state };
}

test("the section draws from the tokens: the mono family, the state dot of led size, GitHub's field as a field", async () => {
  const m = make();
  await m.settle();
  const base = tokens(true);
  m.ctx.tk = { ...base, font: { ...base.font, mono: "TestMono" }, size: { ...base.size, led: 10 } };
  m.draw();
  const calls = (name) => state.calls.filter((c) => c[0] === name);
  assert.ok(calls("font_family").some((c) => c[1] === "TestMono"), "tk.font.mono");
  assert.ok(!calls("font_family").some((c) => c[1] === "JetBrains Mono" ), "no family of its own");
  assert.ok(calls("size").some((c) => c[1] === 10) && calls("rounded").some((c) => c[1] === 5), "the dot is tk.size.led, round");
  assert.ok(!calls("size").some((c) => c[1] === 8), "no literal dot size");
});

test("the section is built: ids, heading first, GitHub row has no button", async () => {
  const m = make();
  await m.settle();
  m.draw();
  assert.equal(state.texts[0], t("en", "settings.trackers.sources"));
  for (const id of ["pb-tr-jira-url", "pb-tr-gitlab-url", "pb-tr-jira-token", "pb-tr-gitlab-token", "pb-tr-fresh-7", "pb-tr-refresh-0"]) {
    assert.ok(state.ids.includes(id), id);
  }
  assert.ok(!state.ids.some((id) => id.startsWith("pb-tr-github-") && !["pb-tr-github-url", "pb-tr-github-state"].includes(id)), "no button or token field on GitHub");
  assert.ok(!state.clicks["pb-tr-github-url"], "GitHub's address is not editable here");
  assert.ok(!state.ids.includes("pb-tr-github-token"));
});

test("row states: no state from this run is never 'connected'; checking when address and token exist", async () => {
  const none = make(RAW, { has: {} });
  await none.settle(); none.draw();
  assert.equal(state.texts.filter((x) => x === t("en", "settings.trackers.state.off")).length, 2, "Jira and GitLab");
  const checking = make(RAW);
  await checking.settle(); checking.draw();
  assert.ok(state.texts.includes(t("en", "settings.trackers.state.checking")), "GitLab has an address and a token");
  assert.ok(!state.texts.includes(t("en", "settings.trackers.state.on")), "not 'connected' from booleans alone");
  assert.ok(state.ids.includes("pb-tr-gitlab-token") && state.texts.includes(t("en", "settings.trackers.change")), "has only picks the button");
  const jiraToo = RAW.replace('"gitlab":', '"jira": { "url": "https://jira.example" }, "gitlab":');
  const live = { boot: 1, at: 2, sources: { jira: { connected: true, error: null }, gitlab: { connected: true, error: "HTTP 401" }, github: { connected: true, error: null } } };
  const m = make(jiraToo, { tasks: live });
  await m.settle(); m.draw();
  assert.ok(state.texts.includes(t("en", "settings.trackers.state.on")));
  assert.ok(state.texts.includes(t("en", "settings.trackers.state.error", { error: "HTTP 401" })));
  assert.ok(state.texts.includes(t("en", "settings.trackers.state.gh")));
  const off = make(RAW, { tasks: { boot: 1, at: 2, sources: { github: { connected: false, error: null } } } });
  await off.settle(); off.draw();
  assert.ok(state.texts.includes(t("en", "settings.trackers.state.noGh")));
});

test("an address that is not https is refused and nothing is written", async () => {
  const m = make();
  await m.settle();
  for (const bad of ["http://jira.example", "jira.example", "https://user:pw@jira.example", "ftp://x"]) {
    m.inputs.jiraUrl.set_value(bad);
    await m.fire(m.inputs.jiraUrl, "submit");
    assert.equal(m.writes.length, 0, bad);
    assert.ok(state.texts.includes(t("en", "settings.trackers.err.address")), bad);
  }
  assert.equal(m.asks.length, 0);
  m.inputs.jiraUrl.set_value("http://localhost:8080");
  await m.fire(m.inputs.jiraUrl, "blur");
  assert.equal(m.writes.length, 1, "localhost may be http; blur saves too");
  assert.equal(m.ctx.config.trackers.jira.url, "http://localhost:8080");
  assert.ok(!state.texts.includes(t("en", "settings.trackers.err.address")), "the error goes with a good value");
  assert.equal(m.asks.length, 1, "a changed address asks for a refresh");
});

test("an address is saved on Enter (normalized) and clearing it removes it", async () => {
  const m = make();
  await m.settle();
  m.inputs.jiraUrl.set_value("https://jira.example/");
  await m.fire(m.inputs.jiraUrl, "submit");
  assert.equal(m.ctx.config.trackers.jira.url, "https://jira.example");
  m.inputs.gitlabUrl.set_value("  ");
  await m.fire(m.inputs.gitlabUrl, "submit");
  assert.equal(m.ctx.config.trackers.gitlab.url, null);
  assert.ok(!JSON.parse(m.ctx.raw).trackers.gitlab.url, "the key is gone");
  assert.equal(m.asks.length, 2);
});

test("saving a token calls writeToken, clears the field and asks for a refresh; the token is nowhere else", async () => {
  const m = make();
  await m.settle();
  await m.click("pb-tr-jira-token");
  assert.ok(m.inputs.token, "the token field is open");
  assert.equal(m.inputs.token.masked, true, "masked");
  assert.ok(state.ids.includes("pb-tr-jira-save") && state.ids.includes("pb-tr-jira-cancel"));
  assert.ok(!state.ids.includes("pb-tr-jira-url"), "the row's right side is the token field now");
  const field = m.inputs.token;
  field.set_value(SECRET);
  await m.click("pb-tr-jira-save");
  assert.deepEqual(m.saved, [["jira", SECRET]]);
  assert.equal(field.value(), "", "cleared");
  assert.ok(field.released > 0, "released");
  assert.equal(m.inputs.token, undefined);
  assert.equal(m.asks.length, 1);
  assert.equal(m.writes.length, 0, "config.json is not written");
  const everything = JSON.stringify([m.st, m.ctx.raw, state.texts, m.ctx.config]);
  assert.ok(!everything.includes(SECRET), "the token is in no model field, text or file");
  assert.ok(!state.ids.includes("pb-tr-jira-save"), "back to the address");
  assert.equal(m.st.has.jira, true, "only a boolean is kept");
});

test("the token field's row has no key: no error line under it, even with an error filed under \"null\" or \"undefined\"", async () => {
  const m = make();
  await m.settle();
  await m.click("pb-tr-jira-token");
  m.st.err.null = "settings.trackers.err.token";
  m.st.err.undefined = "settings.trackers.err.token";
  m.draw();
  assert.ok(state.ids.includes("pb-tr-jira-save"), "the token field is open");
  assert.ok(!state.texts.includes(t("en", "settings.trackers.err.token")));
});

test("a token the keychain refuses: said inline, field cleared, no refresh; Cancel clears too", async () => {
  const bad = make(RAW, { saveResult: { ok: false, error: "bad-token" } });
  await bad.settle();
  await bad.click("pb-tr-gitlab-token");
  bad.inputs.token.set_value("nope nope");
  await bad.click("pb-tr-gitlab-save");
  assert.ok(state.texts.includes(t("en", "settings.trackers.err.token")));
  assert.equal(bad.asks.length, 0);
  assert.equal(bad.inputs.token, undefined);
  const other = make(RAW, { saveResult: { ok: false, error: "the keychain did not take the token" } });
  await other.settle();
  await other.click("pb-tr-jira-token");
  other.inputs.token.set_value(SECRET);
  await other.click("pb-tr-jira-save");
  assert.ok(state.texts.includes(t("en", "settings.trackers.err.keychain")));
  assert.ok(!JSON.stringify([other.st, state.texts]).includes(SECRET));
  assert.ok(!JSON.stringify([other.st, state.texts]).includes("did not take"), "the error text is ours, not the keychain's");
  await other.click("pb-tr-jira-token");
  const f = other.inputs.token;
  f.set_value(SECRET);
  await other.click("pb-tr-jira-cancel");
  assert.equal(f.value(), "");
  assert.equal(other.inputs.token, undefined);
  assert.equal(other.saved.length, 1);
});

test("repo chips: add, remove, a bare group/project is refused", async () => {
  const m = make();
  await m.settle();
  m.draw();
  assert.ok(state.ids.includes("pb-tr-repos-x-gitlab:grp/proj"));
  await m.click("pb-tr-repos-x-gitlab:grp/proj");
  assert.deepEqual(m.ctx.config.trackers.reviewRepos, ["github:acme/*"]);
  await m.click("pb-tr-repos-add");
  assert.ok(m.st.adding && m.inputs.repo.placeholder === "gitlab:group/project");
  m.inputs.repo.set_value("grp/proj");
  const before = m.writes.length;
  await m.fire(m.inputs.repo, "submit");
  assert.equal(m.writes.length, before);
  assert.ok(state.texts.includes(t("en", "settings.trackers.err.repo")));
  assert.ok(t("en", "settings.trackers.err.repo").includes("gitlab:group/project") && t("en", "settings.trackers.err.repo").includes("github:owner/*"));
  for (const ok of ["github:me/repo", "gitlab:g/sub/p"]) {
    m.inputs.repo.set_value(ok);
    await m.fire(m.inputs.repo, "submit");
    assert.ok(m.ctx.config.trackers.reviewRepos.includes(ok), ok);
    await m.click("pb-tr-repos-add");
  }
  m.inputs.repo.set_value("github:me/repo");
  await m.fire(m.inputs.repo, "submit");
  assert.equal(m.ctx.config.trackers.reviewRepos.filter((x) => x === "github:me/repo").length, 1, "deduplicated");
  m.inputs.repo.set_value("");
  await m.fire(m.inputs.repo, "blur");
  assert.equal(m.st.adding, false, "blur on an empty input cancels");
});

test("fresh MRs and refresh segments write the number", async () => {
  const m = make();
  await m.settle();
  await m.click("pb-tr-fresh-30");
  await m.click("pb-tr-refresh-0");
  assert.equal(m.ctx.config.trackers.freshDays, 30);
  assert.equal(m.ctx.config.trackers.refresh, 0);
});

test("reset leaves addresses and repos (and says so); freshDays and refresh go", () => {
  const raw = RAW.replace('"freshDays": 7', '"freshDays": 7, "mine": 1');
  const out = trackers.reset(raw);
  const tr = JSON.parse(out).trackers;
  assert.equal(tr.gitlab.url, "https://gitlab.example");
  assert.deepEqual(tr.reviewRepos, ["gitlab:grp/proj", "github:acme/*"]);
  assert.equal(tr.freshDays, undefined);
  assert.equal(tr.refresh, undefined);
  assert.equal(tr.mine, 1);
  assert.equal(trackers.reset("{}"), "{}");
  for (const lang of ["en", "ru"]) {
    const m = make(RAW, { lang });
    m.draw();
    assert.ok(state.texts.includes(t(lang, "settings.trackers.note")));
  }
  assert.ok(/keychain/i.test(t("en", "settings.trackers.note")) && /keep/i.test(t("en", "settings.trackers.note")));
});

test("leaving the section or closing the window with a token typed clears it first", async () => {
  const m = make();
  await m.settle();
  await m.click("pb-tr-jira-token");
  const field = m.inputs.token;
  let atRelease = null;
  const rel = field.release;
  field.release = () => { atRelease = field.value(); return rel.call(field); };
  field.set_value(SECRET);
  trackers.leave(m.ctx);
  assert.equal(field.value(), "");
  assert.equal(atRelease, "", "cleared before it was released");
  assert.equal(m.st.editing, null);
  assert.equal(m.inputs.token, undefined);
  m.draw();
  assert.ok(!state.ids.includes("pb-tr-jira-save"), "back on Trackers the field is closed");
  assert.doesNotThrow(() => trackers.leave(m.ctx), "leaving with nothing open is harmless");
});

test("Enter then blur saves once and asks for one refresh; nothing after the window closed", async () => {
  const m = make();
  await m.settle();
  m.inputs.jiraUrl.set_value("https://jira.example");
  m.inputs.jiraUrl.fire("submit", m.cx);
  m.inputs.jiraUrl.fire("blur", m.cx);
  await m.settle();
  assert.equal(m.writes.length, 1);
  assert.equal(m.asks.length, 1);
  m.draw();
  m.inputs.jiraUrl.fire("blur", m.cx);
  await m.settle();
  assert.equal(m.writes.length, 1, "the same value is not written again");
  assert.equal(m.asks.length, 1);
  m.inputs.gitlabUrl.set_value("https://gl2.example");
  trackers.leave(m.ctx, { closing: true });
  m.inputs.gitlabUrl.fire("blur", m.cx);
  await m.settle();
  assert.equal(m.writes.length, 1, "nothing is written after the window closed");
});

test("the source rows' columns line up: each button sits in a cell of one width whatever its text, and GitHub's state spans the state, the gap and that cell", async () => {
  for (const lang of ["en", "ru"]) {
    const m = make(RAW, { lang });
    await m.settle();
    m.draw();
    const after = (id) => state.calls[state.calls.findIndex((c) => c[0] === "id" && c[1] === id) + 1];
    const STATE = after("pb-tr-jira-state")[1];
    assert.deepEqual(after("pb-tr-gitlab-state"), ["w", STATE]);
    const cells = state.calls.filter((c, i) => c[0] === "w" && state.calls[i + 3]?.[0] === "justify_end");
    const BUTTON = cells[0][1];
    assert.equal(cells.filter((c) => c[1] === BUTTON).length, 2, `${lang}: Connect and Change token in one cell width`);
    assert.deepEqual(after("pb-tr-github-state"), ["w", STATE + 12 + BUTTON]);
  }
});

test("the address fields show the config's value, unless typed in or holding a refused address", async () => {
  const m = make();
  await m.settle();
  m.draw();
  assert.equal(m.inputs.gitlabUrl.value(), "https://gitlab.example");
  m.inputs.gitlabUrl.fire("focus", m.cx);
  m.inputs.gitlabUrl.set_value("https://typ");
  m.draw();
  assert.equal(m.inputs.gitlabUrl.value(), "https://typ");
  m.inputs.jiraUrl.set_value("ftp://bad");
  await m.fire(m.inputs.jiraUrl, "submit");
  assert.equal(m.inputs.jiraUrl.value(), "ftp://bad");
});

const FIRST = [["firstStart", "start"], ["firstReview", "review"], ["firstEstimate", "estimate"]];

test("the First message group closes the page: heading, the note with its braces shown literally, three rows with their fields", async () => {
  for (const lang of ["en", "ru"]) {
    const m = make(RAW, { lang });
    await m.settle();
    m.draw();
    const T = (k) => t(lang, k);
    const texts = state.texts;
    assert.ok(texts.indexOf(T("settings.trackers.first")) > texts.indexOf(T("settings.trackers.refresh")), `${lang}: after the board group`);
    assert.ok(texts.includes(T("settings.trackers.first.note")));
    assert.ok(T("settings.trackers.first.note").includes("{url}") && T("settings.trackers.first.note").includes("{branch}"), "placeholders in the note");
    for (const [, k] of FIRST) {
      assert.ok(texts.includes(T(`settings.trackers.first.${k}`)) && texts.includes(T(`settings.trackers.first.${k}.sub`)), k);
      assert.ok(state.ids.includes(`pb-tr-first-${k}`), k);
    }
  }
});

test("the First message fields hold the collapsed config texts; one that is not focused follows the config, a focused one is left alone", async () => {
  const m = make();
  await m.settle();
  for (const [key] of FIRST) assert.equal(m.inputs[key].value(), "{url}", key);
  const own = make(RAW.replace('"trackers": {', '"trackers": { "messages": { "review": "/review\\n{url}", "estimate": "" },'));
  await own.settle();
  own.draw();
  assert.equal(own.inputs.firstStart.value(), "{url}");
  assert.equal(own.inputs.firstReview.value(), "/review {url}");
  assert.equal(own.inputs.firstEstimate.value(), "");
  own.inputs.firstStart.fire("focus", own.cx);
  own.inputs.firstStart.set_value("typing");
  own.draw();
  assert.equal(own.inputs.firstStart.value(), "typing");
  assert.equal(own.inputs.firstStart.placeholder, t("en", "settings.trackers.first.empty"));
});

const OWN = RAW.replace('"trackers": {', '"trackers": { "messages": { "review": "/review\\n{url}", "estimate": "a\\nb" },');

test("typing a text into a First message field and leaving it writes the text as typed", async () => {
  const m = make();
  await m.settle();
  m.inputs.firstReview.fire("focus", m.cx);
  m.inputs.firstReview.set_value("/review {url}");
  await m.fire(m.inputs.firstReview, "blur");
  assert.equal(m.writes.length, 1);
  assert.equal(JSON.parse(m.ctx.raw).trackers.messages.review, "/review {url}");
  assert.equal(m.inputs.firstReview.value(), "/review {url}");
});

test("clearing a First message field writes an empty text, which stays an empty text", async () => {
  const m = make();
  await m.settle();
  m.inputs.firstStart.fire("focus", m.cx);
  m.inputs.firstStart.set_value("");
  await m.fire(m.inputs.firstStart, "submit");
  assert.equal(JSON.parse(m.ctx.raw).trackers.messages.start, "");
  assert.equal(m.ctx.config.trackers.messages.start, "");
  assert.equal(m.inputs.firstStart.value(), "");
});

test("typing the language's default over a custom text removes the key from the file", async () => {
  for (const lang of ["en", "ru"]) {
    const m = make(OWN, { lang });
    await m.settle();
    m.inputs.firstReview.fire("focus", m.cx);
    m.inputs.firstReview.set_value("{url}");
    await m.fire(m.inputs.firstReview, "blur");
    assert.equal(m.writes.length, 1, lang);
    assert.ok(!("review" in JSON.parse(m.ctx.raw).trackers.messages), `${lang}: the key is gone`);
    assert.equal(m.ctx.config.trackers.messages.review, "{url}");
  }
});

test("a stored text with a line break, shown on one line and left untouched, is not written back", async () => {
  const m = make(OWN);
  await m.settle();
  assert.equal(m.inputs.firstEstimate.value(), "a b");
  m.inputs.firstEstimate.fire("focus", m.cx);
  await m.fire(m.inputs.firstEstimate, "blur");
  m.inputs.firstEstimate.fire("focus", m.cx);
  await m.fire(m.inputs.firstEstimate, "submit");
  assert.equal(m.writes.length, 0);
  assert.equal(JSON.parse(m.ctx.raw).trackers.messages.estimate, "a\nb");
});

test("after the window closed a First message field writes nothing; Enter then blur writes once; a text over the limit is cut", async () => {
  const m = make();
  await m.settle();
  m.inputs.firstStart.set_value("x".repeat(4100));
  m.inputs.firstStart.fire("submit", m.cx);
  m.inputs.firstStart.fire("blur", m.cx);
  await m.settle();
  assert.equal(m.writes.length, 1);
  assert.equal(JSON.parse(m.ctx.raw).trackers.messages.start.length, 4000);
  m.inputs.firstReview.set_value("y");
  trackers.leave(m.ctx, { closing: true });
  m.inputs.firstReview.fire("blur", m.cx);
  await m.settle();
  assert.equal(m.writes.length, 1);
});

function slowSave(m) {
  const real = m.ctx.save, held = [];
  m.ctx.save = (edit, cx) => new Promise((resolve) => held.push(() => resolve(real(edit, cx))));
  return { release: async () => { while (held.length) held.shift()(); await m.settle(); await new Promise((r) => setImmediate(r)); } };
}

test("a First message field keeps the typed text while its write is pending, and shows the stored text once it landed", async () => {
  const m = make();
  await m.settle();
  const slow = slowSave(m);
  m.inputs.firstReview.fire("focus", m.cx);
  m.inputs.firstReview.set_value("/review {url}");
  m.inputs.firstReview.fire("blur", m.cx);
  m.draw();
  assert.equal(m.inputs.firstReview.value(), "/review {url}");
  await slow.release();
  m.draw();
  assert.equal(m.inputs.firstReview.value(), "/review {url}");
  assert.equal(m.ctx.config.trackers.messages.review, "/review {url}");
});

test("a refused write of a First message field: the field goes back to the stored text and the next blur tries again", async () => {
  const m = make();
  await m.settle();
  const real = m.ctx.save;
  m.ctx.save = () => Promise.resolve({ ok: false, error: "no" });
  m.inputs.firstReview.fire("focus", m.cx);
  m.inputs.firstReview.set_value("/review {url}");
  await m.fire(m.inputs.firstReview, "blur");
  await new Promise((r) => setImmediate(r));
  m.draw();
  assert.equal(m.inputs.firstReview.value(), "{url}");
  m.ctx.save = real;
  m.inputs.firstReview.set_value("/review {url}");
  await m.fire(m.inputs.firstReview, "blur");
  assert.equal(m.ctx.config.trackers.messages.review, "/review {url}");
});

test("a typed text is collapsed like the stored one: written once as the field shows it, the next blur writes nothing", async () => {
  const m = make();
  await m.settle();
  m.inputs.firstReview.fire("focus", m.cx);
  m.inputs.firstReview.set_value(" /review {url} ");
  await m.fire(m.inputs.firstReview, "blur");
  assert.equal(JSON.parse(m.ctx.raw).trackers.messages.review, "/review {url}");
  assert.equal(m.writes.length, 1);
  m.inputs.firstReview.fire("focus", m.cx);
  await m.fire(m.inputs.firstReview, "blur");
  assert.equal(m.writes.length, 1);
});

test("a stored text with line breaks: a character typed and deleted again writes nothing", async () => {
  const m = make(OWN);
  await m.settle();
  m.inputs.firstEstimate.fire("focus", m.cx);
  m.inputs.firstEstimate.set_value("a bx");
  m.inputs.firstEstimate.set_value("a b");
  await m.fire(m.inputs.firstEstimate, "blur");
  assert.equal(m.writes.length, 0);
});
