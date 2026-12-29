import { InputState, VirtualListScrollHandle } from "gpui-base";
import { props, setShared, closeOverlay } from "herdr";
import { t } from "../lib/i18n.js";
import { filterChoices } from "../lib/new-session.js";
import { settingsChange, taskTitle } from "../lib/session-settings.js";
import { sessionSettingsView } from "../ui/session-settings.js";
import { readTasks } from "../io.js";
import { tok, PARK_REQ } from "./shared.js";
import { markOf } from "../lib/world-mark.js";
import { focusWhenShown } from "./focus.js";

const SAVE_ON_ENTER = ["name", "task"];

const sessionOf = (s) => (s && typeof s === "object" && typeof s.id === "string" && s.id ? s : null);

function inputsOf(view, s, lang) {
  const typed = { name: s?.name ?? "", task: s?.task ?? "", find: "" };
  const inputs = {};
  for (const key of Object.keys(typed)) {
    const field = InputState.new({ placeholder: key === "find" ? t(lang, "new.find.ph") : "" });
    field.set_value(typed[key]);
    field.on("submit", (_e, cx) => (SAVE_ON_ENTER.includes(key) ? view.ssSave() : view.ssPickFound(cx)));
    field.on("focus", (_e, cx) => { view.ss.focus = key; cx.notify(); });
    field.on("change", (_e, cx) => cx.notify());
    inputs[key] = field;
  }
  return inputs;
}

function projectOf(choices, id) {
  for (const w of choices) {
    const p = w.projects.find((x) => x.id === id);
    if (p) return { id: p.id, name: p.name, world: w.world, ...markOf(w) };
  }
  return null;
}

export const sessionSettingsMethods = {
  initSessionSettings(cx) {
    const p = props() ?? {};
    const session = sessionOf(p.session);
    const lang = p.lang ?? "en";
    this.ss = { lang, dark: p.dark !== false, density: p.density, session, choices: Array.isArray(p.choices) ? p.choices : [],
      projectId: session?.projectId ?? null, list: null, focus: "name", issues: [], listScroll: VirtualListScrollHandle.new() };
    this.ss.inputs = inputsOf(this, session, lang);
    focusWhenShown(cx, () => this.ss.inputs[this.ss.focus]);
    cx.spawn(async (cx) => {
      try { this.ss.issues = (await readTasks())?.issues ?? []; } catch { this.ss.issues = []; }
      cx.notify();
    });
  },

  ssChange() {
    const { session, inputs, projectId } = this.ss;
    return session ? settingsChange(session, { name: inputs.name.value(), task: inputs.task.value(), projectId }) : null;
  },

  ssSave() {
    const change = this.ssChange();
    if (!change) return;
    setShared(PARK_REQ, { at: Date.now(), id: this.ss.session.id, kind: "settings", ...change });
    closeOverlay(props().overlay);
  },

  ssPickFound(cx) {
    const first = filterChoices(this.ss.choices, this.ss.inputs.find.value())[0]?.projects[0];
    if (first) this.ssPick(first.id, cx);
  },

  ssPick(id, cx) {
    const ss = this.ss;
    ss.projectId = id;
    ss.list = null;
    ss.focus = "name";
    ss.inputs.name.focus();
    cx.notify();
  },

  ssToggleList(cx) {
    const ss = this.ss;
    ss.list = ss.list === "project" ? null : "project";
    if (ss.list) { ss.inputs.find.set_value(""); ss.focus = "find"; ss.inputs.find.focus(); ss.listScroll.scroll_to_item(0, "top"); }
    else if (ss.focus === "find") { ss.focus = "name"; ss.inputs.name.focus(); }
    cx.notify();
  },

  ssKeys(e, cx) {
    if (e.keystroke !== "escape") return;
    cx.stop_propagation();
    if (this.ss.list) { this.ssToggleList(cx); return; }
    closeOverlay(props().overlay);
  },

  ssModel() {
    const ss = this.ss, s = ss.session ?? {};
    const task = ss.inputs.task.value().trim();
    return { id: s.id, state: s.state ?? "idle", program: s.program ?? null, branch: s.branch ?? null, inputs: ss.inputs, focus: ss.focus, list: ss.list,
      choices: filterChoices(ss.choices, ss.inputs.find.value()), project: projectOf(ss.choices, ss.projectId), listScroll: ss.listScroll,
      fixedProject: s.fixedProject === true, taskGuessed: s.guessed === true && task === (s.task ?? ""), taskTitle: taskTitle(ss.issues, task), changed: Boolean(this.ssChange()) };
  },

  renderSessionSettings() {
    const ss = this.ss;
    return sessionSettingsView(this.ssModel(), tok(ss.dark, ss.density), ss.lang, {
      keys: (e, cx) => this.ssKeys(e, cx),
      close: () => closeOverlay(props().overlay),
      save: () => this.ssSave(),
      toggleList: (_which, cx) => this.ssToggleList(cx),
      pickProject: (id, cx) => this.ssPick(id, cx),
    });
  },
};
