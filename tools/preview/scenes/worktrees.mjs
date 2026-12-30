import { imp, both, HOME, tr, text, LANG, buildSidebar, sidebarHost, menuScene, worktreesView } from "./kit.mjs";
import { CFG, SESSIONS, SHELLS, VIEW } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { SET, settings } from "./settings.mjs";

const TX = text("worktrees");
const { pinnedSessions } = await imp("lib/tree.js");
const pinIds = TX.pinned.map((n) => SESSIONS.find((s) => s.name === n).id);
const PINNED = SESSIONS.map((s) => (pinIds.includes(s.id) ? { ...s, pinnedAt: 1 + pinIds.indexOf(s.id) } : s));
const pinSidebar = (tk, ui = {}) => sidebarHost(tk,
  { tab: "worlds", waiting: 3, pinned: pinnedSessions(PINNED, CFG), worlds: buildSidebar(PINNED, CFG, "herdr-patchbay", SHELLS, VIEW) }, ui);
both("sidebar-worlds_pinned", { ...SBN, height: 420 }, (tk) => ({ build: () => pinSidebar(tk) }));
both("sidebar-worlds_pinned-more", { ...SBN, height: 200 }, (tk) => ({ hover: [`pb-s-${pinIds[0]}`], build: () => pinSidebar(tk, { over: `s:${pinIds[0]}` }) }));
const MENU_TAIL = ["-", "rename", "move"];
menuScene("menu-session_pin", ["pin", ...MENU_TAIL], "pin");
menuScene("menu-session_unpin", ["unpin", ...MENU_TAIL], "unpin");

const { finishView } = await imp("ui/worktrees.js");
const noop = () => null;
const H2 = { close: noop, finish: noop, only: noop, force: noop, branch: noop, remove: noop, removeClean: noop };
const BUGFIX = "452-bugfix", AO2050 = "feature/AB-2050", DEVELOP = "develop", SESSION = "#452 bugfix";
const WT = { name: BUGFIX, path: "~/.herdr/worktrees/Eastley-backend/452-bugfix" };
const WT7 = { name: AO2050, path: "~/.herdr/worktrees/patrons-OPC/feature/AB-2050" };
const finish = (state, m, estimate) => both(`worktree-finish_${state}`, { width: 448, estimate }, (tk) => ({
  build: () => finishView(m, tk, LANG, H2) }));
menuScene("menu-session_finish", ["pin", "-", "rename", "move", "copyId", "-", "finish"], "finish");
const CLEAN = [{ kind: "clean" }, { kind: "pushed" }, { kind: "merged", into: DEVELOP }];
const bugfixBranch = () => ({ name: BUGFIX, on: true, locked: false });
finish("checking", { session: SESSION, worktree: WT, facts: [], branch: null, checking: true }, 170);
finish("clean", { session: SESSION, worktree: WT, facts: CLEAN, branch: bugfixBranch() }, 250);
finish("risky", { session: TX.limits, worktree: WT7,
  facts: [{ kind: "dirty", n: 3 }, { kind: "unpushed", n: 2 }, { kind: "unmerged", into: DEVELOP }], branch: { name: AO2050, on: false, locked: true } }, 290);
finish("busy", { session: TX.limits, worktree: WT7, facts: [{ kind: "clean" }, { kind: "busy", name: TX.review }], branch: null }, 230);
finish("plain", { session: TX.imports, worktree: null, facts: [], branch: null }, 170);
finish("asks", { session: TX.imports, worktree: null, facts: [], branch: null, asks: 2 }, 210);
finish("git-error", { session: SESSION, worktree: WT, facts: CLEAN, branch: bugfixBranch(), failed: true,
  error: `${tr("wt.error.git")}\nfatal: '${HOME}/.herdr/worktrees/Eastley-backend/452-bugfix' contains modified or untracked files, use --force to delete it` }, 300);
finish("no-session", { session: null, worktree: { name: "AB-2017", path: "~/.herdr/worktrees/patrons-OPC/AB-2017" },
  facts: [{ kind: "dirty", n: 2 }, { kind: "pushed" }, { kind: "merged", into: DEVELOP }], branch: { name: "AB-2017", on: false, locked: false } }, 260);
menuScene("menu-project_worktrees", ["rename", "-", "new", "-", "worktrees", "settingsProject"], "worktrees");
both("settings-worlds_cleanup", { ...SET, height: 860 },
  (tk) => ({ build: () => settings(tk, "worlds", { afterInit: (st) => { st.world = "sh"; st.open = "patrons"; } }) }));
const GROUPS = TX.groups;
const list = (name, estimate, m) => both(name, { width: 640, estimate }, (tk) => ({ build: () => worktreesView({ project: "patrons", ...m }, tk, LANG, H2) }));
list("worktree-list", 400, { groups: GROUPS });
list("worktree-list_loading", 160, { groups: [], loading: true });
list("worktree-list_error", 420, { groups: GROUPS,
  error: `${tr("wt.error.git")}\nfatal: '${HOME}/.herdr/worktrees/patrons-OPC/feature/AB-2040' is locked` });
