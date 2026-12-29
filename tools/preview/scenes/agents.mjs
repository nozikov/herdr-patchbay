import { VirtualListScrollHandle } from "../dom-stub.mjs";
import { imp, both, cx0, tr, tokens, text, LANG, NOW, handlers, buildSidebar, buildStatus, sidebarHost, railView, railModel, taskCard,
  worktreesView, groupRows } from "./kit.mjs";
import { CFG, S } from "./fixtures.mjs";
import { findInput } from "./search.mjs";
import { tabsHost, TABS_SIZE, paneHead, PANE_SIZE, claude } from "./tabs.mjs";

const TX = text("agents");
const ABOUT = TX.about;
const PROJECT = "herdr-patchbay", WORLDS = "worlds";
const LIST = TX.sessions.map((row) => S(row));
const model = (tab) => {
  const status = buildStatus(LIST, CFG, { t: tr });
  return { tab, waiting: status.count, worlds: buildSidebar(LIST, CFG, PROJECT, [], { collapsedWorlds: ["sh", "fw"] }),
    status: tab === "status" ? status : undefined };
};
const size = { width: 288, height: 520, bg: (tk) => tk.color.side };
const { jumpRows } = await imp("lib/jump.js");
const { sessionRow } = await imp("roles/find.js");
const { findView } = await imp("ui/find.js");
const { FIND_WIDTH, findHeight } = await imp("roles/shared.js");
const search = (tk) => {
  const rows = jumpRows(LIST, CFG).map((r) => sessionRow(r));
  const ui = { tab: "sessions", wide: false, input: findInput("", tr("find.placeholder")), scroll: VirtualListScrollHandle.new(),
    current: rows[0]?.id ?? null, selected: rows[0] ?? null, empty: tr("find.empty") };
  return findView(rows, ui, tk, LANG, handlers());
};
const review = LIST[1];
const card = (tk) => taskCard({ id: "agent", key: "!1260", title: review.name, state: review.state, program: review.program, meta: null, note: null },
  tk, tr, handlers(), { lang: LANG, now: NOW });
for (const density of ["normal", "compact"]) {
  const suffix = density === "compact" ? "_compact" : "";
  both(`sidebar-worlds_agents${suffix}`, { ...size, density }, (tk) => ({ about: ABOUT, note: TX.cell, build: () => sidebarHost(tk, model(WORLDS)) }));
  both(`sidebar-status_agents${suffix}`, { ...size, height: 640, density }, (tk) => ({ about: ABOUT, note: TX.cell, build: () => sidebarHost(tk, model("status")) }));
  both(`search-agents${suffix}`, { width: FIND_WIDTH, height: findHeight(tokens(false, density).size), density }, (tk) => ({ build: () => search(tk) }));
  both(`rail-agents${suffix}`, { width: 76, height: 200, density }, (tk) => ({
    build: () => railView(railModel(buildStatus([{ ...review, state: "waiting" }], CFG)), tk, LANG, handlers()) }));
  both(`tasks-card_agents${suffix}`, { width: 320, density }, (tk) => ({ build: () => card(tk) }));
  both(`worktree-list_agents${suffix}`, { width: 640, density }, (tk) => ({
    build: () => worktreesView({ project: PROJECT, groups: groupRows([{ id: "agent", name: "review-1260", busy: review }]) }, tk, LANG, handlers()) }));
}

both("tabs-bar_agents", TABS_SIZE, (tk, dark) => ({ about: ABOUT,
  note: TX.tabsNote, build: () => tabsHost(tk, dark).render(cx0) }));
const oc = { agent: true, key: "opencode", name: "OpenCode", icon: "icons/opencode.svg", tint: true };
const cdx = { agent: true, key: "codex", name: "Codex", icon: "icons/codex.svg", tint: false };
const LIGHTS = [["working", claude, "working"], ["blocked", cdx, "blocked"], ["done", oc, "done"], ["idle", claude, "idle"]];
for (const [sfx, base] of [["", PANE_SIZE], ["_compact", { ...PANE_SIZE, density: "compact" }]]) {
  for (const [st, program, status] of LIGHTS) {
    both(`pane-header-agent_${st}${sfx}`, base, (tk, d) => ({ about: ABOUT, note: TX.paneNote,
      build: () => paneHead(tk, d, { program, status }) }));
  }
}
both("tabs-bar_agents_compact", { ...TABS_SIZE, density: "compact" }, (tk, d) => ({ about: ABOUT, build: () => tabsHost(tk, d).render(cx0) }));
