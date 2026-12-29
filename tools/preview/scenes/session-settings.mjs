import { InputState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, handlers, menuScene, onApp, onAppWidth } from "./kit.mjs";
import { CFG, SESSIONS } from "./fixtures.mjs";

const D = text("session-settings");
const { sessionSettingsView, SESSION_SETTINGS_WIDTH } = await imp("ui/session-settings.js");
const { projectChoices } = await imp("lib/new-session.js");

const POPUP = { width: SESSION_SETTINGS_WIDTH };
const HOME_PROJECT = "patrons";
const session = SESSIONS.find((s) => s.projectId === HOME_PROJECT) ?? SESSIONS[0];

function inputsOf(typed) {
  const inputs = {};
  for (const key of ["name", "task", "find"]) {
    inputs[key] = InputState.new({ placeholder: key === "find" ? tr("new.find.ph") : "" });
    inputs[key].set_value(typed[key] ?? "");
  }
  return inputs;
}

function model(o = {}) {
  const choices = projectChoices(CFG);
  const w = choices.find((x) => x.projects.some((p) => p.id === HOME_PROJECT));
  const pr = w?.projects.find((p) => p.id === HOME_PROJECT);
  const task = o.coordinator ? "" : (o.task ?? D.session.task);
  const name = o.coordinator ? tr("sidebar.coordinator") : D.session.name;
  const program = o.coordinator ? { ...session.program, coordinator: true } : session.program;
  const branch = o.coordinator ? null : D.session.branch;
  return {
    state: session.state, program, branch, choices,
    project: pr ? { id: pr.id, name: pr.name, world: w.world, hue: w.hue } : null,
    inputs: inputsOf({ name, task }), focus: o.focus ?? null, list: o.list ?? null,
    fixedProject: o.coordinator === true,
    taskGuessed: task === D.session.task, taskTitle: o.taskTitle ?? (task === D.session.task ? D.session.taskTitle : null),
    changed: o.coordinator ? false : task !== D.session.task,
  };
}

const scene = (name, note, o, extra = {}) => both(name, POPUP, (tk) => ({ note, ...extra,
  build: () => sessionSettingsView(model(o), tk, LANG, handlers()) }));

menuScene("session-settings_menu", ["pin", "markUnread", "park", "-", "sessionSettings", "rename", "move", "copyId", "-", "finish"],
  "sessionSettings", { about: D.about, note: D.note.menu });
scene("session-settings_guessed", D.note.guessed, {});
scene("session-settings_changed", D.note.changed, { task: D.session.otherTask, taskTitle: D.session.otherTitle, focus: "task" });
scene("session-settings_empty", D.note.empty, { task: "", focus: "task" });
const PROJECT_HANG = 221;
both("session-settings_project", { width: onAppWidth(SESSION_SETTINGS_WIDTH), estimate: 615 }, (tk) => ({ note: D.note.project,
  build: () => onApp(tk, sessionSettingsView(model({ list: "project", focus: "find" }), tk, LANG, handlers()), PROJECT_HANG) }));
scene("session-settings_coordinator", D.note.coordinator, { coordinator: true });
