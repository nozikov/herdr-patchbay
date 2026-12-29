import { ScrollHandle } from "gpui-base";
import { props, settings, shared, setShared, closeOverlay, home, pickFolder, playSound, keys, appHome, knownAgents } from "herdr";
import { run, layout } from "./now.js";
import { t } from "../lib/i18n.js";
import { isDark, lightOf, LIGHT_THEMES } from "../lib/tokens.js";
import { findNode } from "../lib/narrow.js";
import { staleBoot } from "../lib/jump.js";
import {
  configDue, configStart, sectionOr, configFileOpen, UNDO_STALE, appearanceOf, sidebarWidthPlan, clampWidth,
  SIDEBAR_DEFAULT, soundsOf,
} from "../lib/settings.js";
import { rawWorlds, expandPath, errorKey } from "../lib/worlds.js";
import { SECTIONS, settingsView, runReset, runUndo, loadingSections } from "../ui/settings.js";
import {
  loadConfigRaw, loadHerdrSettingsRaw, configOf, configFile, saveConfig, saveHerdrSettings, isFolder, pickSound,
  readToken, writeToken, secretCalls, codexDefaults, knownClaudeModels, CONFIG_SIGNAL,
  pictureFromSite, pictureFromFile, dropPicture, pickPicture, withWholePictures, installedBrowsers,
} from "../io.js";
import { agentChoices } from "./new-create.js";
import {
  tok, SLICE_MS, CMD_TICK, FILES_OPEN, FILES_WAKE, SIDEBAR_WIDE, TASKS_STATE, TASKS_REFRESH, WT_REQ, FIND_HIGHLIGHT_MS,
} from "./shared.js";

const CODEX = "codex";
const PICTURES = { fromSite: pictureFromSite, fromFile: pictureFromFile, drop: dropPicture, pick: pickPicture };

const findOf = (p) => (typeof p.row === "string" && p.row ? { section: sectionOr(p.section), row: p.row, scrolled: false, timed: false } : null);

export function sidebarPx(wide, node) {
  if (Number.isFinite(wide)) return Math.round(wide);
  if (Number.isFinite(node)) return Math.round(node);
  return Math.round(SIDEBAR_DEFAULT);
}

export function hostCtx(view, st) {
  const wide = shared(SIDEBAR_WIDE), node = findNode(layout(), "sidebar")?.size?.px;
  return {
    herdr: { appearance: appearanceOf(st.herdrRaw), sounds: soundsOf(st.herdrRaw), light: lightOf(settings()) },
    setLight: (v, cx) => { if (LIGHT_THEMES[v]) run("app.theme", { name: LIGHT_THEMES[v] }); cx.notify(); },
    sidebar: { px: sidebarPx(wide, node) },
    home: home(), pickFolder: (prompt) => pickFolder({ prompt }), isFolder: (p) => isFolder(expandPath(p, home())),
    pickSound: (title) => pickSound(title), playSound: (sound) => playSound(sound),
    tokens: { has: async (account) => (await readToken(account)) != null, save: (account, token) => writeToken(account, token) },
    pictures: PICTURES,
    secrets: secretCalls(() => view.stLang()),
    tasksState: () => { const s = shared(TASKS_STATE); return staleBoot(s, st.start) ? null : s; },
    askRefresh: () => setShared(TASKS_REFRESH, { at: Date.now() }),
    keys: () => keys(), keysFile: `${appHome()}/keys.json`, openFile: (path, cx) => view.stOpenFile(path, cx),
    worktrees: (projectId) => setShared(WT_REQ, { projectId, at: Date.now() }),
  };
}

export const settingsMethods = {
  initSettings(cx) {
    const p = props() ?? {};
    this.st = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, current: sectionOr(p.section), find: findOf(p), scroll: ScrollHandle.new(),
      start: typeof p.boot === "number" ? p.boot : Date.now(), config: null, raw: null, herdrRaw: null, loaded: false, status: null, agents: [], codex: null, states: {} };
    this.configAt = configStart(shared(CONFIG_SIGNAL));
    for (const s of SECTIONS) {
      this.st.states[s.id] = {};
      s.init?.(this.stCtx(s, tok(this.st.dark, this.st.density)), cx);
    }
    const read = async () => {
      try {
        const [c, herdrRaw] = await Promise.all([loadConfigRaw(), loadHerdrSettingsRaw()]);
        Object.assign(this.st, c, { herdrRaw });
      } catch (e) {
        this.st.status = { text: t(this.stLang(), "settings.error", { error: e?.message ?? e }), error: true };
      }
      this.st.loaded = true;
    };
    const reread = async (cx) => { await read(); this.stFindClock(cx); cx.notify(); await this.stFolders(cx); };
    cx.spawn(reread);
    cx.spawn((cx) => this.stAgents(cx));
    cx.timer.every(CMD_TICK, (cx) => {
      const due = configDue(shared(CONFIG_SIGNAL), this.configAt);
      this.configAt = due.at;
      if (due.reload) cx.spawn(reread);
    });
  },

  stFindClock(cx) {
    const find = this.st.find;
    if (!find || find.timed) return;
    find.timed = true;
    cx.timer.after(FIND_HIGHLIGHT_MS, (cx) => { if (this.st.find === find) this.st.find = null; cx.notify(); });
  },

  stFound(index) {
    const find = this.st.find;
    if (!find || find.scrolled) return;
    find.scrolled = true;
    this.st.scroll.scroll_to_item(index);
  },

  async stAgents(cx) {
    let programs = [];
    try { programs = await knownAgents(); } catch (e) {
      console.log(`patchbay: settings: knownAgents failed: ${e?.message ?? e}`);
    }
    this.st.programs = programs;
    this.st.agents = agentChoices(programs);
    this.st.claude = await knownClaudeModels();
    this.st.browsers = await installedBrowsers();
    if (this.st.agents.some((a) => a.key === CODEX)) this.st.codex = await codexDefaults();
    cx.notify();
  },

  async stFolders(cx) {
    const out = {};
    let since = Date.now();
    for (const w of rawWorlds(this.st.raw)) {
      for (const p of w.projects) {
        if (!p.folder || p.folder in out) continue;
        out[p.folder] = await isFolder(expandPath(p.folder, home()));
        if (Date.now() - since > SLICE_MS) { await cx.sleep(0); since = Date.now(); }
      }
    }
    this.st.folders = out;
    cx.notify();
  },

  stLang() { return this.st.config?.language ?? this.st.lang; },

  stSave(write, cx, then, toHerdrSettings = false) {
    return new Promise((resolve) => cx.spawn(async (cx) => {
      let r;
      try { r = await write(cx); } catch (e) { r = { ok: false, error: String(e?.message ?? e) }; }
      if (!r.ok) this.st.status = { text: this.stErrorText(r.error), error: true };
      else if (!toHerdrSettings) this.st.status = null;
      if (!toHerdrSettings) this.st.undo = null;
      then?.(r, cx);
      cx.notify();
      resolve(r);
    }));
  },

  stErrorText(error) {
    const key = errorKey(error), lang = this.stLang();
    return t(lang, "settings.error", { error: key ? t(lang, key) : error });
  },

  stConfig(edit, cx, then) {
    return this.stSave(async () => {
      const r = await saveConfig(edit);
      if (r.ok && r.changed) { this.st.raw = r.text; this.st.config = await withWholePictures(configOf(r.text)); }
      return r;
    }, cx, then);
  },

  stReset(section, cx) {
    if (!section.reset || !this.st.config) return;
    cx.spawn(async (cx) => {
      const undo = await runReset(section, this.stCtx(section, null), cx);
      this.st.undo = undo ? { ...undo, section: section.id } : null;
      cx.notify();
    });
  },

  stUndo(cx) {
    const u = this.st.undo;
    this.st.undo = null;
    const section = SECTIONS.find((s) => s.id === u?.section);
    if (!section) return;
    cx.spawn(async (cx) => {
      const r = await runUndo(section, this.stCtx(section, null), cx, u);
      if (r.error === UNDO_STALE) this.st.status = { text: t(this.stLang(), "settings.undoStale"), error: true };
      cx.notify();
    });
  },

  stOpenConfig(cx) { this.stOpenFile(configFile(), cx); },

  stOpenFile(path, cx) {
    const plan = configFileOpen(layout(), path, Date.now());
    if (!plan) { this.st.status = { text: t(this.stLang(), "settings.nopanel"), error: true }; cx.notify(); return; }
    for (const [name, args] of plan.runs) run(name, args);
    setShared(FILES_OPEN, plan.post);
    run(FILES_WAKE);
    closeOverlay(props().overlay);
  },

  stCtx(section, tk) {
    const st = this.st, lang = this.stLang();
    return { tk, t: (k, params) => t(lang, k, params), config: st.config, raw: st.raw, run, props: props() ?? {},
      state: (st.states[section.id] ??= {}),
      ...hostCtx(this, st),
      save: (edit, cx) => this.stConfig(edit, cx),
      saveHerdr: (edit, cx) => this.stSave(async (cx) => {
        const r = await saveHerdrSettings(edit, { sleep: (ms) => cx.sleep(ms) });
        if (r.changed && typeof r.text === "string") st.herdrRaw = r.text;
        return r;
      }, cx, null, true),
      setSidebarWidth: (px, cx) => this.stSidebarWidth(px, cx),
      close: () => closeOverlay(props().overlay),
      folders: (st.folders ??= {}),
      agents: st.agents ?? [], programs: st.programs ?? [],
      codex: st.codex ?? null, claude: st.claude ?? null, browsers: st.browsers ?? [],
      goto: (id, cx) => this.stPick(id, cx) };
  },

  stPick(id, cx) {
    const left = SECTIONS.find((s) => s.id === this.st.current);
    if (left && left.id !== sectionOr(id) && left.leave) left.leave(this.stCtx(left, null), { closing: false });
    Object.assign(this.st, { current: sectionOr(id), status: null, undo: null, find: null });
    cx.notify();
  },

  stSidebarWidth(px, cx) {
    const plan = sidebarWidthPlan(clampWidth(px), shared(SIDEBAR_WIDE));
    if (plan?.resize) run("layout.resize", { id: "sidebar", px: plan.resize });
    if (plan?.wide) setShared(SIDEBAR_WIDE, plan.wide);
    cx.notify();
  },

  renderSettings() {
    const st = this.st, lang = this.stLang();
    const tk = tok(isDark(st.config?.theme, settings()?.dark ?? st.dark), st.config?.density ?? st.density);
    const tr = (k, params) => t(lang, k, params);
    const section = SECTIONS.find((s) => s.id === st.current) ?? SECTIONS[0];
    const ctx = this.stCtx(section, tk);
    const sections = st.loaded && st.config ? SECTIONS : loadingSections(SECTIONS, tk, tr("settings.loading"));
    const find = st.find?.section === section.id ? st.find.row : null;
    return settingsView({ sections, current: section.id, ctx, status: st.status, undo: Boolean(st.undo), find }, tk, tr, {
      scroll: st.scroll,
      landed: (index) => this.stFound(index),
      pick: (id, cx) => this.stPick(id, cx),
      reset: (cx) => this.stReset(section, cx),
      undo: (cx) => this.stUndo(cx),
      openConfig: (cx) => this.stOpenConfig(cx),
      close: () => closeOverlay(props().overlay),
    });
  },
};
