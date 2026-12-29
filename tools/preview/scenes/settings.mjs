import { InputState } from "../dom-stub.mjs";
import { imp, both, text, tr, HOME, NOW, handlers, parseConfig } from "./kit.mjs";
import { CONFIG_JSON, CONFIG_RAW } from "./fixtures.mjs";

const { SECTIONS, settingsView } = await imp("ui/settings.js");
const { SETTINGS_SIZE } = await imp("roles/shared.js");
const OWN = "layout:patchbay", GLOBAL = "global";
const KEYS = [
  ...[["cmd-shift-f", "find"], ["cmd-k", "jump"], ["cmd-e", "next"], ["cmd-t", "new-now"], ["cmd-n", "new"], ["cmd-,", "settings"], ["cmd-shift-k", "tasks"], ["cmd-shift-j", "sessions"],
    ["cmd-shift-v", "view"], ["cmd-.", "side"], ["cmd-shift-.", "side-new"], ["cmd-i", "ideas"], ["cmd-shift-h", "history"], ["cmd-shift-a", "theme"]].map(([keys, a]) => ({ section: OWN, keys, action: `patchbay.${a}` })),
  { section: OWN, keys: "cmd-shift-u", action: "patchbay-ports.open" },
  { section: OWN, keys: "cmd-[", action: "patchbay.back" },
  { section: OWN, keys: "cmd-]", action: "patchbay.forward" },
  { section: GLOBAL, keys: "cmd-b", action: "layout.toggle:sidebar" },
  ...Array.from({ length: 9 }, (_, i) => ({ section: GLOBAL, keys: `cmd-${i + 1}`, action: `tab.select:${i + 1}` })),
];
const HERDR_SETTINGS = { appearance: "dark", light: "warm", sounds: { enabled: true, done: null, blocked: `${HOME}/Music/ping-soft.mp3` } };
const answerTokenChecksNow = (state, savedTokens) => {
  for (const k of Object.keys(savedTokens)) state.has[k] = savedTokens[k];
};
const SECRETS = [
  { name: "GITLAB_TOKEN", projects: [], grants: [], lastGiven: NOW - 3600000, unreadable: false },
  { name: "JIRA_TOKEN", projects: ["patrons", "prints"], grants: [{ id: "0F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B", file: `${HOME}/IdeaProjects/Ashdown/patrons-OPC/tools/export.sh`, project: "patrons" }],
    lastGiven: NOW - 86400000, unreadable: false },
  { name: "DB_PASSWORD", projects: ["backend"], grants: [], lastGiven: null, unreadable: false },
];
const done = async () => ({ ok: true });
export const FAKE_SECRETS = { hasIssuer: async () => true, secretsList: async () => ({ secrets: SECRETS }), secretsJournal: async () => ({ lines: [] }),
  secretAdd: done, secretSet: done, secretShow: async () => ({ value: "preview-value" }), secretRemove: done, secretProjects: done, grantRevoke: done,
  sweepValueFiles: async () => {}, varsList: async () => ({ vars: [], off: false }), varAdd: done, varSet: done, varRemove: done };
function settingsCtx(section, tk, state = {}, { raw = CONFIG_RAW, tasks = null, savedTokens = {}, secrets = FAKE_SECRETS, browsers = [] } = {}) {
  const ctx = { tk, t: tr, config: parseConfig(raw, HOME), raw,
    tokens: { has: async (a) => savedTokens[a] === true, save: async () => ({ ok: true }) }, secrets,
    tasksState: () => tasks, askRefresh() {}, run: () => null, props: {}, state,
    herdr: HERDR_SETTINGS, sidebar: { px: 288 }, save: async () => ({ ok: true }), saveHerdr: async () => ({ ok: true }),
    setSidebarWidth() {}, close() {}, home: HOME, pickFolder: async () => null, isFolder: async () => true,
    folders: { "~/IdeaProjects/Ashdown/patrons-OPC": true, "~/IdeaProjects/Ashdown/prints-gateway": false },
    goto() {}, pickSound: async () => null, playSound() {}, keys: () => KEYS, keysFile: `${HOME}/.config/herdr-app/keys.json`, openFile() {},
    worktrees() {}, browsers };
  section.init?.(ctx, { notify() {} });
  answerTokenChecksNow(state, savedTokens);
  return ctx;
}
export function settings(tk, id, { afterInit, status = null, undo = false, ctxOpts, sections = SECTIONS, find = null } = {}) {
  const section = sections.find((s) => s.id === id);
  const state = {};
  const ctx = settingsCtx(section, tk, state, ctxOpts);
  afterInit?.(state, ctx);
  return settingsView({ sections, current: id, ctx, status, undo, find }, tk, tr, handlers());
}
export const SET = { ...SETTINGS_SIZE, bg: (tk) => tk.color.canvas };
const WORLDS = "worlds", GENERAL = "general";
const sectionScene = (id, afterInit, size = SET) => both(`settings-${id}`, size, (tk) => ({ build: () => settings(tk, id.split("_")[0], { afterInit }) }));
for (const id of [GENERAL, "sidebar", WORLDS, "notifications", "chat", "shortcuts"]) sectionScene(id);
const WHOLE_PAGE_HEIGHT = 2400;
sectionScene("shortcuts_whole-page", undefined, { ...SET, height: WHOLE_PAGE_HEIGHT });
sectionScene("general_select-open", (st) => { st.list = "launch"; });
sectionScene("general_width-focused", (st) => { st.widthFocus = true; });
sectionScene("sidebar_select-open", (st) => { st.list = "start"; });
sectionScene("chat_select-open", (st) => { st.list = "model"; });
const patronsOpen = (st) => { st.world = "sh"; st.open = "patrons"; };
sectionScene("worlds_project-open", patronsOpen);
sectionScene("worlds_project-base", patronsOpen, { ...SET, height: 1000 });
sectionScene("worlds_project-open-type", (st) => { patronsOpen(st); st.list = "type"; });
sectionScene("worlds_add-project", (st) => {
  st.world = "os"; st.adding = "project"; st.inputs.newName.set_value("Herdr docs"); st.inputs.newId.set_value("herdr-docs");
  st.newFolder = "~/IdeaProjects/herdr-docs"; st.focus.newName = true; st.err.newId = null; });
sectionScene("worlds_add-world-error", (st) => { st.world = "fw"; st.adding = "world"; st.err.newWorld = "settings.worlds.err.name"; });
sectionScene("worlds_delete-confirm", (st) => { st.world = "fw"; st.confirm = true; });
const FOUND = text("settings").found;
both("settings-general_found", SET, (tk) => ({ about: FOUND.about, note: FOUND.note,
  build: () => settings(tk, GENERAL, { find: "settings.general.density" }) }));
both("settings-general_reset-undo", SET, (tk) => ({ build: () => settings(tk, GENERAL, { undo: true }) }));
both("settings-general_error", SET, (tk) => ({ build: () => settings(tk, GENERAL,
  { status: { text: tr("settings.error", { error: "config.json: Unexpected token } in JSON at position 312" }), error: true } }) }));

const TRACKERS_RAW = JSON.stringify({ ...CONFIG_JSON, trackers: { gitlab: { url: "https://gitlab.example" },
  reviewRepos: ["gitlab:ashdown/patrons-OPC", "gitlab:ashdown/patrons-SVC", "github:eastley/*"], freshDays: 14, refresh: 15 } }, null, 2);
const TR_STATE = { boot: NOW, at: NOW, busy: false, badge: 0, sources: { jira: { connected: false, error: null },
  gitlab: { connected: true, error: null }, github: { connected: true, error: null } } };
const TR = { raw: TRACKERS_RAW, tasks: TR_STATE, savedTokens: { gitlab: true } };
both("settings-trackers", SET, (tk) => ({ build: () => settings(tk, "trackers", { ctxOpts: TR }) }));
both("settings-trackers_token", SET, (tk) => ({ build: () => settings(tk, "trackers", { ctxOpts: TR, afterInit: (st) => {
  const f = InputState.new({ value: "token-goes-here", placeholder: tr("settings.trackers.tokenHint") });
  f.set_masked(true);
  st.inputs.token = f; st.editing = "jira"; } }) }));
both("settings-trackers_error", SET, (tk) => ({ build: () => settings(tk, "trackers", {
  ctxOpts: { ...TR, tasks: { ...TR_STATE, sources: { ...TR_STATE.sources, gitlab: { connected: true, error: "HTTP 401" }, github: { connected: false, error: null } } },
    raw: TRACKERS_RAW.replace('"gitlab": {', '"jira": { "url": "https://jira.example" }, "gitlab": {') },
  afterInit: (st) => { st.inputs.jiraUrl.set_value("http://jira.example"); st.err.jiraUrl = "settings.trackers.err.address"; st.adding = true; st.inputs.repo.set_value("grp/proj"); st.err.repo = "settings.trackers.err.repo"; } }) }));

const FM = text("settings").firstMessage;
const FIRST_SIZE = { ...SET, height: 1100 };
const firstScene = (state, messages) => both(`SettingsFirstMessage${state}`, FIRST_SIZE, (tk) => ({
  about: FM.about, note: FM.notes[state === "" ? "default" : state.slice(1)],
  build: () => settings(tk, "trackers", { ctxOpts: { ...TR, raw: JSON.stringify({ ...JSON.parse(TRACKERS_RAW),
    trackers: { ...JSON.parse(TRACKERS_RAW).trackers, messages } }, null, 2) } }) }));
firstScene("", {});
firstScene("_own", { start: "{url}", review: "/review {url}", estimate: "" });

const CO = text("settings").coordinator;
const MY_AGENTS = [
  ["claude", "Claude Code"], ["codex", "Codex"], ["pi", "Pi"], ["opencode", "OpenCode"],
  ["antigravity", "Antigravity"], ["hermes", "Hermes"], ["omp", "oh-my-pi"],
].map(([key, name]) => ({ key, name }));
const CODEX_LOW = "low", CODEX_SOL = "gpt-6.2-sol";
const CODEX = { model: CODEX_SOL, effort: CODEX_LOW,
  models: [[CODEX_SOL, "GPT-6.2-Sol"], ["gpt-6.2-astra", "GPT-6.2-Astra"], ["gpt-6.1-terra", "GPT-6.1 Terra"]]
    .map(([id, name]) => ({ id, name, efforts: [CODEX_LOW, "medium", "high", "xhigh"], defaultEffort: CODEX_LOW })) };
const CO_SIZE = { ...SET, height: 720 };
const coordinatorScene = (state, values, list = null, starts = {}) => both(`CoordinatorSettings${state}`, CO_SIZE, (tk) => ({
  about: CO.about, note: CO.notes[state === "" ? "default" : state.slice(1)],
  build: () => settings(tk, "coordinator", {
    afterInit: (st, ctx) => {
      ctx.config = { ...ctx.config, coordinator: { ...ctx.config.coordinator, ...values },
        sessionStarts: { ...ctx.config.sessionStarts, ...starts } };
      ctx.agents = MY_AGENTS;
      ctx.codex = CODEX;
      st.list = list;
    },
  }) }));
coordinatorScene("", { model: "opus", effort: "high" });
coordinatorScene("_agents", { model: "opus", effort: "high" }, "agent");
coordinatorScene("_codex", { agent: "codex", model: CODEX_SOL, effort: "high" }, null, { agent: "codex", perm: "review" });
coordinatorScene("_pi", { agent: "pi" });
coordinatorScene("_off", {}, null, { on: false });

const ST = text("settings").starts;
const startsScene = (state, values = {}, list = null) => both(`SessionStarts${state}`, SET, (tk) => ({
  about: ST.about, note: ST.notes[state === "" ? "default" : state.slice(1)],
  build: () => settings(tk, "starts", {
    afterInit: (st, ctx) => {
      ctx.config = { ...ctx.config, sessionStarts: { ...ctx.config.sessionStarts, ...values } };
      ctx.agents = MY_AGENTS;
      ctx.codex = CODEX;
      st.list = list;
    },
  }) }));
startsScene("", { on: true, limit: 4, agent: "default", perm: "full" });
startsScene("_off", { on: false });
