import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEpic, shortRepos } from "../lib/epic.js";
import { repoIndex } from "../lib/tasks.js";
import { prefillFor } from "../lib/tasks-start.js";

const OWNER = "Eastley";
const full = (short) => {
  const [repo, n] = short.split("#");
  return `${OWNER}/eastley-${repo}#${n}`;
};

const TASKS = [
  ["backend#555", "Абонементы филиала", []],
  ["backend#556", "Лимит книг по абонементу", ["backend#555"]],
  ["backend#557", "Вид билета", []],
  ["backend#558", "Приведение билета к одному виду", ["backend#557"]],
  ["backend#559", "Код подтверждения почты", ["backend#558"]],
  ["backend#560", "Запись по коду", ["backend#555", "backend#559"]],
  ["backend#561", "Конец срока выдачи", ["backend#560"]],
  ["backend#562", "Восстановление пароля", ["backend#559"]],
  ["backend#563", "Хочу продлить", ["backend#561"]],
  ["backend#564", "Закрытие записи", ["backend#560"]],
  ["backend#565", "Перевод читателя в другой филиал", ["backend#560"]],
  ["backend#566", "Путь читателя по сайту", ["backend#560"]],
  ["management#209", "Абонементы в карточке филиала", ["backend#555", "backend#556"]],
  ["management#210", "Билет с видом", ["backend#557"]],
  ["management#211", "Перевод читателя", ["backend#565"]],
  ["management#212", "Кабинет библиотекаря одного зала", ["management#210"]],
  ["app#369", "Счётчик шагов экскурсии", []],
  ["app#370", "Экран входа", ["backend#558", "backend#562"]],
  ["app#371", "Запись в приложении", ["backend#560", "app#370"]],
  ["app#372", "Экран «Срок вышел»", ["backend#561", "backend#563"]],
  ["app#373", "Закрытие записи из приложения", ["backend#564"]],
  ["web#76", "Кнопки залов", []],
  ["web#77", "Форма записи на сайте", ["backend#560", "app#370"]],
];

const NOW = {
  closed: ["backend#555", "backend#556", "backend#557", "backend#558"],
  sessions: { "backend#559": ["waiting", "Лимит кодов считать на почту?"], "management#210": ["working", ""], "web#76": ["working", ""] },
  prs: ["app#369"],
};

const CONFIG = { worlds: [{ id: "prod", name: "Prod", hue: 250, projects: [{ id: "be", name: "Бэкенд", folder: "/r/backend" }] }] };
const REMOTES = { "/r/backend": "github.com/Eastley/eastley-backend" };
const INDEX = repoIndex(CONFIG, REMOTES);

function githubEpic(closed) {
  const shut = new Set(closed);
  const items = TASKS.map(([key, title, deps]) => {
    const k = full(key);
    return {
      key: k, repo: k.split("#")[0], title, url: `https://github.com/${k.replace("#", "/issues/")}`, done: shut.has(key),
      status: shut.has(key) ? "closed" : "open", type: "", parent: null, assignee: null,
      deps: deps.map((d) => ({ key: full(d), done: shut.has(d) })), updatedAt: 1,
    };
  });
  return { ref: `github:${OWNER}/eastley-backend#428`, source: "github", key: `${OWNER}/eastley-backend#428`, title: "Самозапись", url: "", at: 5, error: null, items };
}

const sessionsOf = (st) => Object.entries(st.sessions).map(([key, [state, line]], i) => ({
  id: `s${i}`, tab: `t${i}`, task: full(key), review: null, state, projectId: null, lastAt: i, line,
}));

const prOf = (key, checks = [{ name: "build", outcome: "ok" }]) => {
  const [repo, n] = full(key).split("#");
  return { source: "github", id: `github:${repo}!9${n}`, iid: Number(`9${n}`), repo, title: "Демо", url: `https://github.com/${repo}/pull/9${n}`,
    mine: true, draft: false, branch: `feature/${n}-demo`, updatedAt: 1, checks, approval: null };
};

const build = (st, extra = {}) => buildEpic(githubEpic(st.closed), {
  mrs: st.prs.map((k) => prOf(k)), sessions: sessionsOf(st), config: CONFIG, index: INDEX, ...extra,
});

const keys = (rows) => rows.map((r) => r.key);

test("the now state sorts the 23 tasks into need, auto, ready, queue and done", () => {
  const e = build(NOW);
  assert.deepEqual([e.groups.need.length, e.groups.auto.length, e.groups.ready.length, e.queue.count, e.doneRows.length], [2, 2, 1, 14, 4]);
  assert.deepEqual(e.queue.top, { key: "backend#560", n: 6 });
  assert.deepEqual([e.done, e.all, e.loaded], [4, 23, true]);
  assert.deepEqual(keys(e.groups.need), ["backend#559", "app#369"]);
  assert.deepEqual(keys(e.groups.ready), ["management#209"]);
  assert.equal(e.key, "backend#428");
  assert.equal(e.hue, 250);
});

test("a waiting session asks, a working one runs, a PR without a session asks for review", () => {
  const e = build(NOW);
  const ask = e.groups.need.find((r) => r.key === "backend#559");
  assert.deepEqual(ask.words, { kind: "ask", text: "Лимит кодов считать на почту?", pr: null });
  assert.deepEqual([ask.state, ask.action, ask.session, ask.waits, ask.chip], ["waiting", "open", { id: "s0", tab: "t0" }, 2, null]);
  const pr = e.groups.need.find((r) => r.key === "app#369");
  assert.equal(pr.words.kind, "pr");
  assert.deepEqual(pr.words.pr, { label: "PR #9369", checks: [{ name: "build", outcome: "ok" }], approval: null });
  assert.deepEqual([pr.action, pr.prUrl, pr.chip], ["review", "https://github.com/Eastley/eastley-app/pull/9369", null]);
  assert.deepEqual(e.groups.auto.map((r) => [r.key, r.words.kind, r.action]), [["management#210", "working", "open"], ["web#76", "working", "open"]]);
});

test("a ready row starts a new session with the board card's fields", () => {
  const row = build(NOW).groups.ready[0];
  assert.deepEqual([row.words.kind, row.action, row.waits], ["ready", "start", 0]);
  assert.deepEqual(
    { key: row.card.key, taskKey: row.card.taskKey, kind: row.card.kind, id: row.card.id },
    { key: "#209", taskKey: "Eastley/eastley-management#209", kind: "issue", id: "issue:Eastley/eastley-management#209" },
  );
  const p = prefillFor(row.card, "start", { config: CONFIG });
  assert.equal(p.task, "#209");
  assert.match(p.branch, /^209(-|$)/);
});

test("the backend card carries its Patchbay project", () => {
  const e = build({ ...NOW, closed: [...NOW.closed, "backend#559"], sessions: {} });
  const row = e.groups.ready.find((r) => r.key === "backend#560");
  assert.deepEqual([row.card.projectId, row.card.repoFolder, row.card.worldId, row.card.hue], ["be", "/r/backend", "prod", 250]);
});

test("closing #559 moves #560 and #562 to ready", () => {
  const e = build({ ...NOW, closed: [...NOW.closed, "backend#559"], sessions: { "management#210": ["working", ""], "web#76": ["working", ""] } });
  assert.deepEqual(keys(e.groups.ready), ["backend#560", "backend#562", "management#209"]);
  assert.equal(e.doneRows.length, 5);
});

test("an item's own state wins over the stale done flag of a dependency", () => {
  const epic = githubEpic(NOW.closed);
  epic.items.find((i) => i.key === full("backend#559")).done = true;
  const e = buildEpic(epic, { mrs: [], sessions: [], config: CONFIG, index: INDEX });
  assert.ok(keys(e.groups.ready).includes("backend#560"));
});

test("a running check keeps a PR task in auto, a failed one puts it in need", () => {
  const run = build({ ...NOW, prs: [] }, { mrs: [prOf("app#369", [{ name: "build", outcome: "ok" }, { name: "test", outcome: "run" }])] });
  const auto = run.groups.auto.find((r) => r.key === "app#369");
  assert.equal(auto.words.kind, "pr");
  assert.equal(auto.action, "review");
  const fail = build({ ...NOW, prs: [] }, { mrs: [prOf("app#369", [{ name: "test", outcome: "fail" }])] });
  const need = fail.groups.need.find((r) => r.key === "app#369");
  assert.equal(need.words.kind, "pr");
});

test("a PR with no checks field still asks for review", () => {
  const { checks, ...bare } = prOf("app#369");
  assert.ok(checks);
  const e = build({ ...NOW, prs: [] }, { mrs: [bare] });
  assert.deepEqual(e.groups.need.find((r) => r.key === "app#369").words.pr, { label: "PR #9369", checks: [], approval: null });
});

test("a draft, someone else's or another repo's PR does not belong to the task", () => {
  const other = { ...prOf("app#369"), repo: "Eastley/eastley-web" };
  const e = build({ ...NOW, prs: [] }, { mrs: [{ ...prOf("app#369"), draft: true }, { ...prOf("app#369"), mine: false }, other] });
  assert.ok(keys(e.groups.ready).includes("app#369"));
});

test("a PR matches by #N or N- in its title or branch, not by a longer number", () => {
  const pr = (branch, title) => ({ ...prOf("app#369"), branch, title });
  const groupOf = (mr) => {
    const e = build({ ...NOW, prs: [] }, { mrs: [mr] });
    return e.groups.need.some((r) => r.key === "app#369") ? "need" : "ready";
  };
  assert.equal(groupOf(pr("main", "Счётчик (#369)")), "need");
  assert.equal(groupOf(pr("369-demo", "Демо")), "need");
  assert.equal(groupOf(pr("feature/1369-demo", "Демо #3690")), "ready");
});

test("a dependency outside the epic keeps the task queued and is shown by its key", () => {
  const epic = githubEpic(NOW.closed);
  epic.items.find((i) => i.key === full("web#76")).deps = [{ key: "Other/thing#7", done: false }];
  const e = buildEpic(epic, { mrs: [], sessions: [], config: CONFIG, index: INDEX });
  const row = e.queue.repos.flatMap((r) => r.rows).find((r) => r.key === "web#76");
  assert.deepEqual(row.reason, { after: ["thing#7"] });
});

test("the queue lists repos in first-seen order with reasons and done counts", () => {
  const e = build(NOW);
  assert.deepEqual(e.queue.repos.map((r) => [r.name, r.done, r.all, r.rows.length]), [["Backend", 4, 12, 7], ["Management", 0, 4, 2], ["App", 0, 5, 4], ["Web", 0, 2, 1]]);
  const q = e.queue.repos[2].rows.find((r) => r.key === "app#371");
  assert.deepEqual(q, { id: full("app#371"), key: "app#371", title: "Запись в приложении", reason: { after: ["backend#560", "#370"] } });
});

test("a live session that is not working puts the task in the owner's hands, even a ready or queued one", () => {
  const e = build({ ...NOW, sessions: { ...NOW.sessions, "management#209": ["idle", ""], "app#370": ["done", ""] } });
  const idle = e.groups.need.find((r) => r.key === "management#209");
  assert.deepEqual([idle.words, idle.action, idle.state, idle.session], [{ kind: "idle", text: "", pr: null }, "open", null, { id: "s3", tab: "t3" }]);
  assert.deepEqual(e.groups.need.find((r) => r.key === "app#370").words.kind, "idle");
  assert.deepEqual([keys(e.groups.ready), e.queue.count], [[], 13]);
});

test("a ready row waited on by more tasks comes first, then by key", () => {
  const e = build({ closed: [...NOW.closed, "backend#559"], sessions: {}, prs: [] });
  assert.deepEqual(e.groups.ready.map((r) => [r.key, r.waits]),
    [["backend#560", 6], ["backend#562", 1], ["management#210", 1], ["app#369", 0], ["management#209", 0], ["web#76", 0]]);
});

test("a need row waited on by more tasks comes first", () => {
  const prs = ["backend#566", "management#212", "app#370"];
  const e = build({ ...NOW, sessions: {}, prs: [] }, { mrs: prs.map((k) => prOf(k)) });
  assert.deepEqual(e.groups.need.map((r) => [r.key, r.waits]), [["app#370", 2], ["backend#566", 0], ["management#212", 0]]);
});

test("a query keeps the rows whose key or title holds every word", () => {
  const e = build(NOW, { query: "билет" });
  assert.deepEqual(keys(e.groups.auto), ["management#210"]);
  assert.deepEqual(keys(e.doneRows), ["backend#557", "backend#558"]);
  assert.deepEqual([e.groups.need.length, e.groups.ready.length, e.queue.count], [0, 0, 0]);
  assert.deepEqual(keys(build(NOW, { query: "app#37" }).queue.repos[2].rows), ["app#370", "app#371", "app#372", "app#373"]);
  assert.deepEqual([e.done, e.all], [4, 23]);
});

test("shortRepos drops the owner and the common dash prefix", () => {
  const m = shortRepos(["Eastley/eastley-backend", "Eastley/eastley-app"]);
  assert.deepEqual([m.get("Eastley/eastley-backend"), m.get("Eastley/eastley-app")], ["backend", "app"]);
  assert.equal(shortRepos(["o/eastley-backend"]).get("o/eastley-backend"), "eastley-backend");
  assert.deepEqual([...shortRepos(["o/shop-a", "o/shop-", "o/shop-a"]).values()], ["a", "shop-"]);
});

test("an epic not read yet is not loaded and has no rows", () => {
  const e = buildEpic({ ref: "github:o/r#1", source: "github", key: "o/r#1", title: "", url: "", at: 0, error: "boom", items: [] },
    { mrs: [], sessions: [], config: CONFIG, index: INDEX });
  assert.deepEqual([e.loaded, e.error, e.all, e.hue, e.queue.top, e.queue.repos, e.stories], [false, "boom", 0, null, null, [], []]);
});

const jiraItem = (key, parent, { done = false, status = "To Do", me = false, name = "ann" } = {}) => ({
  key, repo: null, title: `Задача ${key}`, url: `https://j/browse/${key}`, done, status, type: parent ? "Sub-task" : "Story",
  parent, assignee: name ? { name, me } : null, deps: [], updatedAt: 1,
});

const JIRA = {
  ref: "jira:AB-1", source: "jira", key: "AB-1", title: "Интеграция", url: "https://j/browse/AB-1", at: 3, error: null,
  items: [
    jiraItem("AB-10", null, { status: "In Progress" }),
    jiraItem("AB-11", "AB-10", { me: true, name: "me" }),
    jiraItem("AB-12", "AB-10", { status: "Ready to Dev" }),
    jiraItem("AB-13", "AB-10", { done: true, status: "Done" }),
    jiraItem("AB-14", "AB-10", { me: true, name: "me", status: "В тестировании" }),
    jiraItem("AB-20", null, { me: true, name: "me", status: "Backlog" }),
    jiraItem("AB-21", "AB-10", { me: true, name: "me", status: "In Progress" }),
  ],
};

test("Jira: only my tasks reach the left groups, stories hold every open subtask", () => {
  const sessions = [{ id: "s1", tab: "t1", task: "AB-21", review: null, state: "working", projectId: null, lastAt: 1 }];
  const mrs = [{ source: "gitlab", id: "gitlab:g/shop!7", iid: 7, repo: "g/shop", title: "AB-14 fix", url: "https://gl/7", mine: true, draft: false, branch: "feature/AB-14", updatedAt: 1,
    checks: [{ name: "pipeline", outcome: "fail" }], approval: { state: "none", have: 0, need: 1 } }];
  const e = buildEpic(JIRA, { mrs, sessions, config: CONFIG, index: INDEX });
  assert.deepEqual([keys(e.groups.need), keys(e.groups.auto), keys(e.groups.ready)], [["AB-14"], ["AB-21"], ["AB-11", "AB-20"]]);
  assert.equal(e.groups.need[0].words.pr.label, "MR !7");
  assert.deepEqual(e.groups.ready[0].words, { kind: "status", text: "To Do", pr: null });
  assert.deepEqual([e.groups.ready[0].chip, e.groups.ready[1].chip], ["Задача AB-10", "Задача AB-20"]);
  assert.deepEqual([e.done, e.all, e.queue], [1, 6, { count: 0, top: null, repos: [] }]);
  assert.deepEqual(e.stories.map((s) => [s.key, s.status, s.done, s.all, keys(s.rows)]),
    [["AB-10", "In Progress", 1, 5, ["AB-11", "AB-12", "AB-14", "AB-21"]], ["AB-20", "Backlog", 0, 1, ["AB-20"]]]);
  assert.deepEqual(e.stories[0].rows[1], { id: "AB-12", key: "AB-12", title: "Задача AB-12", person: "ann", mine: false, status: "Ready to Dev" });
  assert.deepEqual(e.groups.ready[0].card.key, "AB-11");
  assert.deepEqual(keys(e.doneRows), ["AB-13"]);
});

test("Jira: every open task of mine is on the left: a doing or todo status can be started, any other status goes on without me", () => {
  const items = [jiraItem("AB-30", null, { me: true, name: "me", status: "Review" }), jiraItem("AB-31", null, { me: true, name: "me", status: "In Progress" }),
    jiraItem("AB-32", null, { name: "ann", status: "In Progress" })];
  const e = buildEpic({ ...JIRA, items }, { mrs: [], sessions: [], config: CONFIG, index: INDEX });
  assert.deepEqual([keys(e.groups.need), keys(e.groups.auto), keys(e.groups.ready)], [[], ["AB-30"], ["AB-31"]]);
  assert.deepEqual(e.groups.auto[0].words, { kind: "status", text: "Review", pr: null });
  assert.deepEqual([e.groups.auto[0].action, e.groups.ready[0].action], [null, "start"]);
  assert.equal(e.stories[0].rows[0].mine, true);
});

test("Jira: my task with a session open but idle needs me, whatever its status", () => {
  const sessions = [{ id: "s1", tab: "t1", task: "AB-21", review: null, state: "idle", projectId: null, lastAt: 1 },
    { id: "s2", tab: "t2", task: "AB-14", review: null, state: "done", projectId: null, lastAt: 2 }];
  const e = buildEpic(JIRA, { mrs: [], sessions, config: CONFIG, index: INDEX });
  assert.deepEqual([keys(e.groups.need), keys(e.groups.auto), keys(e.groups.ready)], [["AB-14", "AB-21"], [], ["AB-11", "AB-20"]]);
  assert.deepEqual(e.groups.need.map((r) => [r.words.kind, r.action]), [["idle", "open"], ["idle", "open"]]);
  assert.equal(e.groups.need[0].chip, "Задача AB-10");
});

test("a dep typed in another case still counts as a wait on its task", () => {
  const epic = githubEpic(NOW.closed);
  for (const i of epic.items) i.deps = i.deps.map((d) => ({ ...d, key: d.key.toLowerCase() }));
  const e = buildEpic(epic, { mrs: [], sessions: sessionsOf(NOW), config: CONFIG, index: INDEX });
  const ask = e.groups.need.find((r) => r.id === full("backend#559"));
  assert.equal("eastley/eastley-backend#559", full("backend#559").toLowerCase());
  assert.equal(ask.waits, 2);
});

test("row titles are the tracker's own; the epic's title loses its tag and the epic word; a task with no deps says so", () => {
  const item = (n, title, deps = []) => ({ key: `o/r#${n}`, repo: "o/r", title, url: "u", done: false, status: "open", type: "", parent: null, assignee: null, deps, updatedAt: 0 });
  const epic = { ref: "github:o/r#1", source: "github", key: "o/r#1", title: "[DEV] Epic: holds (v1)", url: "u", at: 1, error: null,
    items: [item(2, "[DEV] One"), item(3, "[DEV] Two", [{ key: "o/r#2", done: false }]), item(4, "Three", [{ key: "o/r#9", done: true }])] };
  const e = buildEpic(epic, { mrs: [], sessions: [], config: CONFIG, index: INDEX });
  assert.equal(e.title, "Holds (v1)");
  assert.deepEqual(e.groups.ready.map((r) => [r.title, r.words.kind]), [["[DEV] One", "free"], ["Three", "ready"]]);
  assert.equal(e.queue.repos[0].rows[0].title, "[DEV] Two");
});

test("a session whose stored task is another key (say the epic's) is still the row's when its worktree folder names the row's number in the row's project", () => {
  const at = (folderTask, projectId) => [{ id: "s1", tab: "t1", task: "#428", folderTask, review: null, state: "working", projectId, lastAt: 1, line: "" }];
  const own = buildEpic(githubEpic([]), { mrs: [], sessions: at("#555", "be"), config: CONFIG, index: INDEX });
  assert.deepEqual(own.groups.auto.map((r) => [r.key, r.session?.id]), [["backend#555", "s1"]]);
  const other = buildEpic(githubEpic([]), { mrs: [], sessions: at("#555", "web"), config: CONFIG, index: INDEX });
  assert.ok(![...other.groups.auto, ...other.groups.need].some((r) => r.session), "the same number in another project is another task");
});
