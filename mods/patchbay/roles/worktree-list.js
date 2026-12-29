import { props, openOverlay, closeOverlay, exec } from "herdr";
import { terminals } from "./now.js";
import { t, formatAge } from "../lib/i18n.js";
import { worktreesView } from "../ui/worktrees.js";
import {
  inspect, removePlan, branchState, busyIn, agentIn, groupRows, parsePorcelain, repoFolders, nameOf, gitArgs, QUERY_TIMEOUT,
} from "../lib/worktrees.js";
import { tok, NEW_WIDTH } from "./shared.js";
import { runGitSteps } from "./finish.js";

export const worktreeListMethods = {
  initWorktrees(cx) {
    cx.spawn(async () => this.loadKnown());
    const p = props() ?? {};
    const project = p.project && typeof p.project === "object" ? p.project : { id: null, name: "", folder: null, repos: [] };
    this.wl = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, project,
      sessions: Array.isArray(p.sessions) ? p.sessions : [], items: [], loading: true, working: false, error: null };
    cx.spawn(async (cx) => this.wlLoad(cx));
  },

  async wlLoad(cx) {
    const wl = this.wl, git = (args) => exec("git", args, { timeout: QUERY_TIMEOUT });
    wl.loading = true;
    cx.notify();
    const seen = new Set(), items = [];
    for (const folder of repoFolders(wl.project)) {
      let r;
      try { r = await git(gitArgs.list(folder)); } catch { continue; }
      if (r.code !== 0) continue;
      for (const e of parsePorcelain(r.stdout).slice(1)) {
        if (e.bare || seen.has(e.path)) continue;
        seen.add(e.path);
        const busy = busyIn(e.path, wl.sessions);
        items.push({ id: `w${items.length}`, path: e.path, name: nameOf(e), busy,
          info: busy ? null : await inspect(e.path, git, () => null) });
      }
    }
    Object.assign(wl, { items, loading: false });
    cx.notify();
  },

  async wlRemoveOne(item) {
    const wl = this.wl, git = (args) => exec("git", args, { timeout: QUERY_TIMEOUT });
    const info = await inspect(item.path, git, (path) => busyIn(path, wl.sessions)?.name ?? null);
    const plan = removePlan(info, { force: false, branch: info.ok ? branchState(info, undefined) : null });
    if (!plan.ok) { wl.error = t(wl.lang, `wt.error.${plan.reason}`); return false; }
    if (agentIn(info.path, terminals(), this.knownKeys)) { wl.error = t(wl.lang, "wt.error.busy"); return false; }
    const err = await runGitSteps(plan.steps);
    if (err !== null) { wl.error = `${t(wl.lang, "wt.error.git")}\n${err}`; return false; }
    return true;
  },

  wlGroups() {
    const lang = this.wl.lang, now = Date.now();
    return groupRows(this.wl.items).map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r,
      meta: g.id === "busy" ? r.busyName : (r.meta ?? []).map((m) => t(lang, m.key, m.params)).join(t(lang, "wt.meta.sep")),
      age: r.age ? formatAge(lang, now - r.age * 1000) : "" })) }));
  },

  wlRemove(id, cx) {
    const wl = this.wl;
    if (wl.working || wl.loading) return;
    const groups = groupRows(wl.items);
    const clean = groups[0].rows.some((r) => r.id === id);
    const item = wl.items.find((x) => x.id === id);
    if (!item) return;
    if (!clean) {
      const own = props().overlay;
      openOverlay({ mod: "patchbay", kind: "popup", width: NEW_WIDTH, props: { role: "finish", session: null, dir: item.path, roots: [],
        sessions: wl.sessions, from: wl.project.id, lang: wl.lang, dark: wl.dark, density: wl.density } });
      closeOverlay(own);
      return;
    }
    this.wlRun([item], cx);
  },

  wlRun(items, cx) {
    const wl = this.wl;
    Object.assign(wl, { working: true, error: null });
    cx.notify();
    cx.spawn(async (cx) => {
      for (const it of items) if (!(await this.wlRemoveOne(it))) break;
      wl.working = false;
      await this.wlLoad(cx);
    });
  },

  renderWorktrees() {
    const wl = this.wl;
    const tk = tok(wl.dark, wl.density);
    return worktreesView({ project: wl.project.name || wl.project.id || "", groups: wl.loading ? [] : this.wlGroups(),
      loading: wl.loading, working: wl.working, error: wl.error }, tk, wl.lang, {
      close: () => closeOverlay(props().overlay),
      remove: (id, cx) => this.wlRemove(id, cx),
      removeClean: (cx) => {
        if (wl.working || wl.loading) return;
        const ids = new Set(groupRows(wl.items)[0].rows.map((r) => r.id));
        this.wlRun(wl.items.filter((x) => ids.has(x.id)), cx);
      },
    });
  },
};
