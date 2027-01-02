import { settings, shared, setShared, openOverlay, closeOverlay } from "herdr";
import { focused, terminals } from "./now.js";
import { projectForCwd } from "../lib/config.js";
import { fileScope } from "../lib/find-files.js";
import { isDark } from "../lib/tokens.js";
import { currentRow } from "../lib/jump.js";
import { freshRequest } from "../lib/new-session.js";
import { prefillFor, lastProjectOfWorld } from "../lib/tasks-start.js";
import { parentOf } from "../lib/side.js";
import {
  FIND_WIDTH, FIND_CLOSED, FIND_FLIP, FIND_SHOW, FIND_SEEN, findHeight, tok, NEW_WIDTH, NEW_CLOSED, NEW_REQ, LATE, IDEAS_CLOSED, IDEAS_REQ, SETTINGS_SIZE, SETTINGS_CLOSED, SETTINGS_REQ,
  TASKS_SEEN, TASKS_SIZE, TASKS_REQ, TASKS_START, TASKS_SHOW, TASKS_TAB, newerAt, closeIfOpen,
} from "./shared.js";

function asksToSwitch(view, tab) {
  if (!view.tasksId || shared(TASKS_SEEN)?.id === view.tasksId) return false;
  const shown = shared(TASKS_TAB);
  if (shown?.id !== view.tasksId || shown.tab === tab) return false;
  const unanswered = (view.tasksShowAt ?? 0) > (shown.at ?? 0);
  return !unanswered;
}

function askOpenFind(tab) {
  const at = Date.now();
  if (tab) setShared(FIND_SHOW, { tab, at });
  else setShared(FIND_FLIP, { at });
  return at;
}

function findAnswered(view) {
  const seen = shared(FIND_SEEN);
  return seen?.id === view.findId && seen.at >= view.findAskAt;
}

const findGone = (view) => view.findAskAt > 0 && !findAnswered(view) && Date.now() - view.findAskAt > LATE;

function askFind(view, tab) {
  const at = askOpenFind(tab);
  if (!view.findAskAt || findAnswered(view)) view.findAskAt = at;
}

const idOrNull = (x) => (typeof x === "string" && x ? x : null);

const only = (key, value) => (value ? { [key]: value } : {});

export function reopenFor(view, field, closedKey, wanted) {
  const id = view[field];
  if (id && shared(closedKey)?.id !== id) {
    if (!wanted) return false;
    closeOverlay(id);
  }
  view[field] = null;
  return true;
}

function findSessionProps(view) {
  const f = focused();
  const all = view.keysRows().rows;
  const row = currentRow(all, f);
  const projectId = row?.projectId ?? projectForCwd(view.config, f?.cwd)?.projectId ?? null;
  const scope = fileScope(view.config, { projectId, dir: row?.dir, cwd: row?.cwd ?? f?.cwd });
  const rows = all.map(({ address, projectId: _p, view: _v, ...r }) => r);
  return { rows, scope, sessionId: row?.id ?? null };
}

export function newRequest(view) {
  const req = freshRequest(shared(NEW_REQ), view.newReqAt);
  if (!req) return;
  view.newReqAt = req.at;
  if (Date.now() - req.at > LATE) return;
  const prefill = req.prefill && typeof req.prefill === "object" ? req.prefill : null;
  view.openNew(req.projectId, prefill, req.create ? { worldId: req.worldId ?? null } : null);
}

export const keysOpenMethods = {
  openNew(projectId, prefill = null, create = null) {
    if (!this.config) return;
    if (closeIfOpen(this, "newId", NEW_CLOSED) && !prefill) return;
    this.newId = openOverlay({ mod: "patchbay", kind: "popup", width: NEW_WIDTH,
      props: { role: "new", projectId: projectId ?? null, lang: this.config.language,
        dark: isDark(this.config.theme, settings()?.dark), density: this.config.density, ...(prefill ? { prefill } : {}), ...(create ? { create } : {}) } });
  },

  tasksStartTick() {
    const req = shared(TASKS_START);
    if (!newerAt(req, this.tasksStartAt)) return;
    this.tasksStartAt = req.at;
    if (Date.now() - req.at > LATE || !this.config) return;
    const config = this.config;
    const prefill = prefillFor(req.card, req.action, { config, lang: config.language,
      lastProjectOfWorld: (worldId) => lastProjectOfWorld(this.store, config, worldId) });
    if (prefill) this.openNew(prefill.projectId, prefill);
  },

  openSettings(section, row = null) {
    if (closeIfOpen(this, "settingsId", SETTINGS_CLOSED)) return;
    this.settingsId = openOverlay({ mod: "patchbay", kind: "dialog", modal: true, frame: "none", ...SETTINGS_SIZE,
      props: { role: "settings", section: section ?? null, ...only("row", row), lang: this.config?.language ?? "en",
        dark: isDark(this.config?.theme, settings()?.dark), density: this.config?.density, boot: this.keysStart ?? null } });
  },

  settingsRequestTick() {
    const req = shared(SETTINGS_REQ);
    if (!newerAt(req, this.settingsReqAt)) return;
    this.settingsReqAt = req.at;
    if (Date.now() - req.at > LATE) return;
    const section = idOrNull(req.section);
    if (reopenFor(this, "settingsId", SETTINGS_CLOSED, section)) this.openSettings(section, idOrNull(req.row));
  },

  ideasRequestTick() {
    const req = shared(IDEAS_REQ);
    if (!newerAt(req, this.ideasReqAt)) return;
    this.ideasReqAt = req.at;
    if (Date.now() - req.at > LATE) return;
    const idea = idOrNull(req.idea);
    if (idea && !reopenFor(this, "ideasId", IDEAS_CLOSED, idea)) return;
    this.openIdeas(idea);
  },

  openTasks(tab = "board", card = null) {
    if (asksToSwitch(this, tab)) {
      this.tasksShowAt = Date.now();
      setShared(TASKS_SHOW, { tab, at: this.tasksShowAt });
      return;
    }
    if (closeIfOpen(this, "tasksId", TASKS_SEEN)) return;
    this.tasksId = openOverlay({ mod: "patchbay", kind: "dialog", modal: false, frame: "none", ...TASKS_SIZE,
      props: { role: "tasks", tab, ...only("card", card), opened: Date.now(), lang: this.config?.language ?? "en", dark: isDark(this.config?.theme, settings()?.dark),
        density: this.config?.density, boot: this.keysStart ?? null } });
  },

  tasksRequestTick() {
    const req = shared(TASKS_REQ);
    if (!newerAt(req, this.tasksOpenAt)) return;
    this.tasksOpenAt = req.at;
    if (Date.now() - req.at > LATE) return;
    const card = idOrNull(req.card);
    if (!reopenFor(this, "tasksId", TASKS_SEEN, card)) return;
    if (card) this.openTasks("board", card);
    else this.openTasks();
  },

  openFind(tab = null) {
    if (!this.config) return;
    if (this.findId && shared(FIND_CLOSED)?.id !== this.findId) {
      if (!findGone(this)) { askFind(this, tab); return; }
      closeOverlay(this.findId);
    }
    this.findAskAt = 0;
    const dark = isDark(this.config.theme, settings()?.dark), density = this.config.density;
    this.findId = openOverlay({ mod: "patchbay", kind: "dialog", modal: false, frame: "none", width: FIND_WIDTH, height: findHeight(tok(dark, density).size),
      props: { role: "find", tab, ...findSessionProps(this), lang: this.config.language, dark, density,
        boot: this.keysStart ?? null, openedAt: Date.now() } });
  },

  openIdeas(idea = null) {
    if (!this.config) return;
    if (closeIfOpen(this, "ideasId", IDEAS_CLOSED)) return;
    const f = focused();
    const row = currentRow(this.keysRows().rows, f);
    const projectId = row?.projectId ?? projectForCwd(this.config, f?.cwd)?.projectId ?? null;
    const session = parentOf(terminals(), f?.terminal) ?? row?.id ?? null;
    this.ideasId = openOverlay({ mod: "patchbay", kind: "dialog", modal: false, frame: "none", ...TASKS_SIZE,
      props: { role: "ideas", lang: this.config.language, dark: isDark(this.config.theme, settings()?.dark),
        density: this.config.density, projectId, session, ...only("idea", idea), boot: this.keysStart ?? null } });
  },
};
