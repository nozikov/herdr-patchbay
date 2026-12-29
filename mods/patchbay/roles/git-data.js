import { VirtualListScrollHandle } from "gpui-base";
import { repoRoot, readLog, readRefs, readAuthors, commitDetail, fileDiff, cherryPick, readPaths, localChanges, localFileDiff } from "../io.js";
import { graphRows } from "../lib/git-graph.js";
import { diffBlocks, LOCAL } from "../lib/git-log.js";
import { changeCount } from "../lib/git-diff.js";
import { t } from "../lib/i18n.js";

const filesOf = (g) => g.detail?.files.filter((f) => f.kind !== "folder") ?? [];
const hasLocal = (g) => !g.filters.branch && !g.filters.user && !g.filters.date && !g.paths?.length && !g.findInput.value();
const relPath = (repo, file) => (typeof file === "string" && file.startsWith(`${repo}/`) ? file.slice(repo.length + 1) : file);
const localCommit = (g) => ({ id: LOCAL, hash: "", subject: t(g.lang, "git.localChanges"), author: "", email: "",
  at: Date.now(), parents: g.head ? [g.head] : [], merge: false, refs: [] });
const localDetail = (g, files) => ({ ok: true, parent: g.head || null, contained: true,
  detail: { files, picked: null, subject: t(g.lang, "git.localChanges"), body: "", hash: "", author: "", at: Date.now(), branches: [] } });
export const gitDataMethods = {
  gitReload(cx) {
    const g = this.gw, seq = ++g.seq;
    g.pickSeq++; g.fileSeq++;
    g.state = "loading";
    cx.notify();
    cx.spawn(async (cx) => {
      const root = await repoRoot(g.dir);
      if (g.closed || seq !== g.seq) return;
      if (!root.ok) { g.state = "norepo"; cx.notify(); return; }
      g.repo = root.repo;
      const [refs, authors, paths] = await Promise.all([readRefs(g.repo), readAuthors(g.repo), readPaths(g.repo)]);
      if (g.closed || seq !== g.seq) return;
      Object.assign(g.refs, refs.refs);
      Object.assign(g, { head: refs.head, authors: authors.authors, pathOptions: paths.paths });
      this.gitSearch(cx);
    });
  },
  gitSearch(cx) {
    const g = this.gw, seq = ++g.seq;
    g.pickSeq++; g.fileSeq++;
    if (!g.repo) return;
    g.state = "loading";
    const f = { ref: g.filters.branch, author: g.filters.user, date: g.filters.date, paths: g.paths,
      text: g.findInput.value(), regex: g.flags.regex, matchCase: g.flags.case, order: g.order };
    const local = hasLocal(g) ? localChanges(g.repo) : Promise.resolve(null);
    cx.notify();
    cx.spawn(async (cx) => {
      const [r, localR] = await Promise.all([readLog(g.repo, f), local]);
      if (g.closed || seq !== g.seq) return;
      if (r.ok) {
        g.local = localR?.ok && localR.files.some((row) => row.kind !== "folder") ? localR : null;
        g.commits = g.local ? [localCommit(g), ...r.commits] : r.commits;
        g.graph = graphRows(g.commits);
        Object.assign(g, { state: "ready", error: null });
        this.gitPick(g.commits.find((c) => c.id === g.picked)?.id ?? g.commits[0]?.id ?? null, cx);
      } else {
        g.local = null;
        Object.assign(g, { state: "failed", error: r.error });
      }
      cx.notify();
    });
  },
  gitPick(id, cx) {
    const g = this.gw, seq = ++g.pickSeq, previous = g.diff?.file.path;
    g.fileSeq++;
    g.diff?.scroll?.release();
    Object.assign(g, { picked: id, detail: null, canCherryPick: false, diff: null });
    cx.notify();
    if (!id) return;
    cx.spawn(async (cx) => {
      let r;
      if (id === LOCAL) {
        const local = g.local ?? await localChanges(g.repo);
        r = local.ok ? localDetail(g, local.files) : local;
      } else {
        r = await commitDetail(g.repo, id);
      }
      if (g.closed || seq !== g.pickSeq) return;
      if (r.ok) Object.assign(g, { detail: r.detail, parent: r.parent, canCherryPick: !r.contained && !g.busy });
      else g.note = r.error;
      if (previous && filesOf(g).some((f) => f.path === previous)) this.gitFile(previous, cx);
      if (id === LOCAL && g.file) {
        const rel = relPath(g.repo, g.file);
        if (filesOf(g).some((f) => f.path === rel)) this.gitFile(rel, cx);
        g.file = null;
      }
      cx.notify();
    });
  },
  gitFile(path, cx) {
    const g = this.gw, files = filesOf(g), row = files.find((f) => f.path === path);
    if (!row) return;
    const seq = ++g.fileSeq, id = g.picked, local = id === LOCAL;
    g.detail.picked = path;
    if (g.menu === "files") { g.menu = null; cx.notify(); }
    cx.spawn(async (cx) => {
      const r = local ? await localFileDiff(g.repo, path, row.untracked) : await fileDiff(g.repo, id, g.parent, path, row.oldPath);
      if (g.closed || seq !== g.fileSeq || id !== g.picked) return;
      if (r.ok) {
        g.diff?.scroll?.release();
        g.diff = { scroll: VirtualListScrollHandle.new(), at: 0, file: { path, index: files.indexOf(row) + 1, count: files.length },
        left: local ? "HEAD" : (g.parent?.slice(0, 8) ?? "∅"), right: local ? t(g.lang, "git.workingCopy") : id.slice(0, 8),
        changes: changeCount(r.hunks), mode: g.mode, blocks: diffBlocks(r.hunks), binary: r.binary }; }
      else g.note = r.error;
      cx.notify();
    });
  },
  gitFileStep(dir, cx) {
    const g = this.gw, files = filesOf(g), i = files.findIndex((f) => f.path === g.diff?.file.path);
    if (files[i + dir]) this.gitFile(files[i + dir].path, cx);
  },
  gitCherryPick(cx) {
    const g = this.gw;
    if (!g.canCherryPick || g.busy) return;
    g.busy = true; g.canCherryPick = false;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await cherryPick(g.repo, g.picked);
      if (g.closed) return;
      g.busy = false; g.note = r.ok ? t(g.lang, "git.applied") : r.error;
      this.gitReload(cx);
    });
  },
};
