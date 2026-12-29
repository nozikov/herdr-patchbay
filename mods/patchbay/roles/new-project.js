import { home, pickFolder } from "herdr";
import { t } from "../lib/i18n.js";
import { HUES } from "../lib/config.js";
import { tilde } from "../lib/new-session.js";
import { expandPath } from "../lib/worlds.js";
import { projectsRoot, folderFor, newProjectError, projectType, addNewProject } from "../lib/new-project.js";
import { isFolder, makeFolder, gitInfo, saveConfig, loadConfig } from "../io.js";
import { markOf } from "../lib/world-mark.js";
import { missingFormKey } from "../lib/agent-pick.js";

export const CREATE_INPUTS = ["pname", "wname", "folder"];

export function createModel(view) {
  const ns = view.ns, cr = ns.create, worlds = ns.config?.worlds ?? [];
  const world = worlds.find((w) => w.id === cr.worldId) ?? null;
  return { worldNew: cr.worldNew, list: cr.list, there: cr.there,
    world: world ? { id: world.id, name: world.name || world.id, ...markOf(world) } : null,
    worlds: worlds.map((w) => ({ id: w.id, name: w.name || w.id, ...markOf(w) })),
    hue: HUES.find((h) => !worlds.some((w) => w.hue === h)) ?? HUES[0] };
}

export function createHint(view, agentName) {
  const ns = view.ns, lang = ns.lang;
  const program = (ns.programs ?? []).find((p) => p?.key === ns.agent && p.installed !== false && p.run?.length);
  const error = newProjectError(view.createInput(), ns.config) ?? (program ? null : missingFormKey(ns.programs));
  if (error) return { hint: { text: t(lang, error, { agent: agentName }), error: error !== "new.error.project-name" }, warn: null, canCreate: false };
  if (ns.busy) return { hint: { text: t(lang, "new.creating", { path: ns.inputs.folder.value() }), error: false }, warn: null, canCreate: false };
  const key = ns.create.there ? "new.addsProject" : "new.createsProject";
  return { hint: { text: t(lang, key, { agent: agentName }), error: false }, warn: null, canCreate: true };
}

export const newProjectMethods = {
  startCreate(worldId) {
    const ns = this.ns, worlds = ns.config?.worlds ?? [];
    const own = worlds.find((w) => w.projects.some((p) => p.id === ns.projectId))?.id;
    const id = [worldId, own, worlds[0]?.id].find((x) => x && worlds.some((w) => w.id === x)) ?? null;
    ns.create = { worldId: id, worldNew: !id, list: null, typed: false, auto: "", there: null, checked: null };
    ns.list = null;
    ns.where = "project";
    this.followName();
    ns.focus = "pname";
    ns.inputs.pname.focus();
  },

  followName() {
    const ns = this.ns, cr = ns.create;
    if (!cr || cr.typed) return;
    const root = projectsRoot(ns.config, home(), cr.worldNew ? null : cr.worldId);
    cr.auto = tilde(folderFor(ns.inputs.pname.value(), root), home());
    ns.inputs.folder.set_value(cr.auto);
  },

  folderChanged() {
    const cr = this.ns.create;
    if (cr && this.ns.inputs.folder.value() !== cr.auto) cr.typed = true;
  },

  createInput() {
    const ns = this.ns, cr = ns.create;
    return { name: ns.inputs.pname.value(), worldId: cr.worldId, worldNew: cr.worldNew, worldName: ns.inputs.wname.value(),
      folder: expandPath(ns.inputs.folder.value(), home()) };
  },

  folderTick(cx) {
    const cr = this.ns.create;
    if (!cr) return;
    const path = this.createInput().folder;
    if (!path || path === cr.checked) return;
    cr.checked = path;
    cx.spawn(async (cx) => {
      const there = await isFolder(path);
      if (this.ns.create === cr && cr.checked === path) { cr.there = there; cx.notify(); }
    });
  },

  createHandlers() {
    const ns = this.ns;
    return {
      createProject: (cx) => {
        const typed = ns.inputs.find.value().trim();
        this.startCreate(null);
        if (typed) { ns.inputs.pname.set_value(typed); this.followName(); }
        cx.notify();
      },
      pickWorld: (id, cx) => { Object.assign(ns.create, { worldId: id, worldNew: false, list: null }); this.followName(); cx.notify(); },
      createWorld: (cx) => {
        Object.assign(ns.create, { worldNew: true, list: null });
        this.followName();
        ns.focus = "wname"; ns.inputs.wname.focus();
        cx.notify();
      },
      changeFolder: (cx) => cx.spawn(async (cx) => {
        const picked = await pickFolder({ prompt: t(ns.lang, "new.folder.pick") });
        if (!picked || !ns.create) return;
        ns.create.typed = true;
        ns.inputs.folder.set_value(tilde(picked, home()));
        cx.notify();
      }),
    };
  },

  async createProject() {
    const ns = this.ns, input = this.createInput();
    if (newProjectError(input, ns.config)) return null;
    const there = await isFolder(input.folder);
    if (!there) {
      const made = await makeFolder(input.folder, { init: true });
      if (!made.ok) { ns.createError = made.error ?? ""; return null; }
    }
    const info = await gitInfo(input.folder);
    const type = projectType({ made: !there, repo: Boolean(info), branches: info?.branches });
    let ids = null;
    const saved = await saveConfig((raw) => {
      const r = addNewProject(raw, { ...input, folder: tilde(input.folder, home()), type });
      ids = r;
      return r.raw;
    });
    if (!saved.ok || !ids) { ns.createError = String(saved.error ?? ""); return null; }
    ns.config = await loadConfig();
    ns.git.set(input.folder, info ? { ...info, repo: true } : { repo: false, branches: [], current: null });
    Object.assign(ns, { projectId: ids.projectId, where: "project", create: null });
    return ids.projectId;
  },
};
