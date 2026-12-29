import { InputState } from "../dom-stub.mjs";
import { imp, both, text, tr, handlers } from "./kit.mjs";
import { TASKS, tasksModel, T_CFG, T_SESSIONS } from "./tasks.mjs";

const D = text("epic");
const { tasksView } = await imp("ui/tasks.js");
const { buildEpic } = await imp("lib/epic.js");
const { repoIndex } = await imp("lib/tasks.js");
const { paneFacts } = await imp("lib/task-detail.js");
const { epicSubject } = await imp("lib/task-subject.js");
const HOUR = 3600000;
const OWNER = "Eastley";
const REF = `github:${OWNER}/eastley-backend#428`;
const JIRA_REF = `jira:${D.jira.key}`;
const AGENT = { key: "claude", name: "Claude", icon: "icons/claude.svg" };
const NO_APPROVAL = { state: "none", have: null, need: null };
export const full = (short) => `${OWNER}/eastley-${short}`;
const repoOf = (key) => full(key.split("#")[0]);
const CONFIG = { worlds: [{ id: "fw", name: OWNER, hue: D.epic.hue,
  projects: D.repos.map(([repo, name]) => ({ id: repo, name, folder: `/r/${repo}` })) }] };
const REMOTES = Object.fromEntries(D.repos.map(([repo]) => [`/r/${repo}`, `github.com/${full(repo)}`]));
const GITHUB = { config: CONFIG, index: repoIndex(CONFIG, REMOTES) };
const IDLE = { id: "ts9", tab: "tt9", task: D.jira.idle, state: "idle", projectId: "patrons", lastAt: 1, program: T_SESSIONS[0].program };
const JIRA = { config: T_CFG, index: repoIndex(T_CFG, {}), sessions: [...T_SESSIONS, IDLE], mrs: [] };
const checksOf = (list) => list.map(([name, outcome]) => ({ name, outcome }));

export const item = (over) => ({ url: "", done: false, status: "", type: "", parent: null, assignee: null, deps: [], updatedAt: 1, repo: null, ...over });

export function githubEpic(st) {
  const closed = new Set(st.closed);
  const items = D.tasks.map(([key, title, deps]) => item({ key: full(key), repo: repoOf(key), title, done: closed.has(key),
    deps: deps.map((d) => ({ key: full(d), done: closed.has(d) })) }));
  return { ref: REF, source: "github", key: full("backend#428"), title: D.epic.title, url: "https://github.com", at: 1, error: null, items };
}

function jiraEpic() {
  const person = (name) => (name ? { name, me: false } : { name: "", me: true });
  const items = D.jira.stories.flatMap((s) => [item({ key: s.key, title: s.title, status: s.status }),
    ...s.closed.map((key) => item({ key, title: "", done: true, parent: s.key })),
    ...s.open.map(([key, title, who, status]) => item({ key, title, status, parent: s.key, assignee: person(who) }))]);
  return { ref: JIRA_REF, source: "jira", key: D.jira.key, title: D.jira.title, url: "https://jira.example", at: 1, error: null, items };
}

const sessionsOf = (st) => Object.entries(st.sessions).map(([key, [state, line]], i) => ({ id: `es${i}`, tab: `et${i}`, task: full(key), review: null,
  state, line, program: AGENT, projectId: null, lastAt: i }));

const pr = (key, { iid, branch, checks, approval }) => ({ source: "github", id: `github:${repoOf(key)}!${iid}`, iid, repo: repoOf(key),
  title: `#${key.split("#")[1]}`, url: `https://github.com/${repoOf(key)}/pull/${iid}`, mine: true, draft: false, branch, updatedAt: 1, checks, approval });

const prsOf = (st) => st.prs.map((key) => pr(key, { iid: Number(key.split("#")[1]) + 1, branch: `${key.split("#")[1]}-work`,
  checks: [{ name: "build", outcome: "ok" }], approval: { state: "approved", have: 1, need: 1 } }));

const taskPr = () => pr(D.task.key, { iid: D.task.pr[0], branch: D.task.pr[1], checks: checksOf(D.task.checks), approval: NO_APPROVAL });

function paneModel(T, { id, column, title, subject }, m) {
  const comments = T.comments.map(([author, hours, body]) => ({ author, at: m.now - hours * HOUR, body }));
  return { id, column, ref: T.key, key: T.key, title, url: "https://github.com", status: T.status, updatedAt: m.now - 3 * HOUR,
    facts: paneFacts(subject), detail: { body: T.body, comments, error: null }, lang: m.lang, now: m.now };
}

const barOf = (b) => ({ kind: "epic", hue: b.hue, key: b.key, title: b.title, done: b.done, all: b.all, url: b.url });

export function epicModel(epic, data, { doneOpen = false, pane = null } = {}) {
  const built = buildEpic(epic, data);
  const m = tasksModel();
  const tabs = m.tabs.map((x) => (x.id === built.ref ? { ...x, count: `${built.done}/${built.all}` } : x));
  const task = pane && pane(m, epic, data);
  return { ...m, tab: built.ref, tabs, bar: barOf(built), epic: built, doneOpen, task };
}

export const githubData = (st, extra = []) => ({ ...GITHUB, mrs: [...prsOf(st), ...extra], sessions: sessionsOf(st) });

function epicPane(m, epic, data) {
  const id = full(D.task.key);
  const found = epic.items.find((x) => x.key === id);
  const subject = epicSubject(epic, id, { mrs: data.mrs, prUrl: taskPr().url });
  return paneModel(D.task, { id, column: null, title: found.title, subject }, m);
}

function boardPane(m) {
  const T = D.boardTask;
  const card = m.board.columns.flatMap((col) => col.cards).find((x) => x.key === T.key);
  const approval = { state: "none", have: T.approval[0], need: T.approval[1] };
  const mr = { source: "gitlab", iid: T.mr[0], branch: T.mr[1], checks: checksOf(T.checks), approval };
  const subject = { kind: "jira", item: null, mr, story: { key: T.story[0], title: T.story[1] }, person: { name: "", me: true } };
  return paneModel(T, { id: card.id, column: card.column, title: card.title, subject }, m);
}

function addModel() {
  const items = D.found.map(([key, title, hue]) => ({ ref: key, key, title, hue }));
  const pinned = D.found.filter((x) => x[3]).map(([key]) => key);
  const input = InputState.new({ placeholder: tr("epic.add.ph") });
  return { ...tasksModel(), add: { open: true, items, pinned, loading: false, error: null, bad: false, focused: true, input } };
}

function boardWithPane() {
  const m = tasksModel();
  return { ...m, task: boardPane(m) };
}

const NOW = D.states.now, NEXT = D.states.next;
const OPEN_DONE_ROOM = 120;
const JIRA_HEIGHT = 420;
const card = (name, model, extra, size = TASKS) => both(name, size, (tk) => ({ ...extra, build: () => tasksView(model(), tk, tr, handlers()) }));

card("tasks-epic", () => epicModel(githubEpic(NOW), githubData(NOW)), { about: D.about.epic, note: D.note.now });
card("tasks-epic_next", () => epicModel(githubEpic(NEXT), githubData(NEXT)), { note: D.note.next });
card("tasks-epic_done", () => epicModel(githubEpic(NOW), githubData(NOW), { doneOpen: true }), { note: D.note.done }, { ...TASKS, height: TASKS.height + OPEN_DONE_ROOM });
card("tasks-epic_jira", () => epicModel(jiraEpic(), JIRA), { about: D.about.jira }, { ...TASKS, height: JIRA_HEIGHT });
card("tasks-epic_add", addModel, { about: D.about.add });
card("tasks-epic_task", () => epicModel(githubEpic(NOW), githubData(NOW, [taskPr()]), { pane: epicPane }), { about: D.about.pane, note: D.note.epicTask });
card("tasks-board_task", boardWithPane, { note: D.note.boardTask });
card("tasks-epic_finished-dot", () => epicModel(githubEpic(D.states.finished), githubData(D.states.finished)), { about: D.about.finishedDot, note: D.note.finishedDot });
