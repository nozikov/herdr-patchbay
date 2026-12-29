import { InputState } from "../dom-stub.mjs";
import { imp, both, tr, text } from "./kit.mjs";
import { S, SESSIONS, SHELLS, VIEW, sidebar } from "./fixtures.mjs";

const TX = text("sidebar");
const side = (tk) => tk.color.side;
const SB = { width: 288, height: 760 };
const STATUS_HEIGHT = 960;
const BY_PROJECT_HEIGHT = 1100;
for (const density of ["normal", "compact"]) {
  const d = density === "compact" ? "-compact" : "";
  const base = { ...SB, density, bg: side };
  both(`sidebar-worlds${d}`, base, (tk) => ({ build: () => sidebar(tk, "worlds") }));
  both(`sidebar-status${d}`, { ...base, height: STATUS_HEIGHT }, (tk) => ({ build: () => sidebar(tk, "status") }));
}
export const SBN = { ...SB, bg: side };
both("sidebar-status_by-project", { ...SBN, height: BY_PROJECT_HEIGHT }, (tk) => ({ build: () => sidebar(tk, "status", {}, { ...VIEW, statusView: "project" }) }));
both("sidebar-status_by-project-unfolded", { ...SBN, height: BY_PROJECT_HEIGHT }, (tk) => ({
  build: () => sidebar(tk, "status", {}, { ...VIEW, statusView: "project", unfoldedProjects: ["patrons"] }) }));
const PATRONS = "sh-patrons";
both("sidebar-worlds_hover-project", SBN, (tk) => ({ hover: [`pb-p-${PATRONS}`],
  build: () => sidebar(tk, "worlds", { hoveredProject: PATRONS }) }));
const idOf = (name) => SESSIONS.find((s) => s.name === name).id;
{
  const done = idOf(TX.done);
  both("sidebar-status_hover-done", { ...SBN, height: STATUS_HEIGHT }, (tk) => ({ hover: [`pb-st-${done}`], build: () => sidebar(tk, "status", { hovered: done }) }));
  both("sidebar-status_rename", { ...SBN, height: STATUS_HEIGHT }, (tk) => ({ build: () =>
    sidebar(tk, "status", { editing: { kind: "session", id: done, state: InputState.new({ value: TX.done }) } }) }));
}
{
  const s = SESSIONS.find((x) => x.name === TX.renamed);
  both("sidebar-worlds_rename", SBN, (tk) => ({ build: () => {
    const st = InputState.new({ value: s.name });
    return sidebar(tk, "worlds", { editing: { id: s.id, state: st } });
  } }));
}
const PATCHBAY = "herdr-patchbay", ISSUES = "herdr-issues";
const drag = (tk, d) => sidebar(tk, "worlds", { drag: d });
both("sidebar-worlds_rename-project", SBN, (tk) => ({ build: () =>
  sidebar(tk, "worlds", { editing: { kind: "project", id: PATCHBAY, state: InputState.new({ value: PATCHBAY }) } }) }));
both("sidebar-worlds_drag-project", SBN, (tk) => ({ build: () =>
  drag(tk, { kind: "project", id: ISSUES, over: { kind: "project", id: "prints", worldId: "sh", where: "before" } }) }));
both("sidebar-worlds_drag-into-world", SBN, (tk) => ({ build: () =>
  drag(tk, { kind: "project", id: ISSUES, over: { kind: "world", id: "fw", where: "into" } }) }));
both("sidebar-worlds_drag-world", SBN, (tk) => ({ build: () =>
  drag(tk, { kind: "world", id: "os", over: { kind: "world", id: "sh", where: "before" } }) }));
both("sidebar-worlds_folded-worktrees", SBN, (tk) => ({ build: () => sidebar(tk, "worlds", {}, { ...VIEW, collapsedProjects: ["patrons"] }) }));
{
  const s1 = idOf(TX.done), s2 = idOf(TX.review);
  const SBP = { ...SBN, height: 300 };
  const more = (name, hover, tab, ui, fold) => both(name, SBP, (tk) => ({ hover: [hover], build: () => sidebar(tk, tab, ui, fold) }));
  more("sidebar-worlds_more-session", `pb-s-${s1}`, "worlds", { over: `s:${s1}` });
  more("sidebar-worlds_more-worktree", `pb-s-${s2}`, "worlds", { over: `s:${s2}` });
  more("sidebar-worlds_more-project", `pb-p-${PATRONS}`, "worlds", { hoveredProject: PATRONS });
  more("sidebar-worlds_more-world", "pb-w-sh", "worlds", { over: "w:sh" });
  both("sidebar-worlds_more-shell", { ...SBN, height: 440 }, (tk) => ({ hover: [`pb-sh-${SHELLS[0].address}`],
    build: () => sidebar(tk, "worlds", { over: `sh:${SHELLS[0].address}` }, { ...VIEW, collapsedProjects: ["prints", "patrons"] }) }));
  more("sidebar-status_more", `pb-st-${s2}`, "status", { over: `s:${s2}` });
}
const { brandView } = await imp("ui/brand.js");
both("brand", { width: 288, height: 46, bg: side }, (tk) => ({
  build: () => brandView({ rail: false, mac: false }, tk, (k) => tr(k), { jump() {}, toggle() {} }) }));
{
  const E = TX.epicGroup;
  const EPIC_REPO = "backend";
  const epicIn = (x) => ({ key: x.projectId === EPIC_REPO ? "#428" : `${EPIC_REPO}#428`, name: E.epic });
  const rows = E.sessions.map((row) => S(row)).map((x) => (x.task ? { ...x, epic: epicIn(x) } : x));
  both("sidebar-worlds_epic-group", { ...SBN, height: 420 }, (tk) => ({ build: () =>
    sidebar(tk, "worlds", {}, { collapsedWorlds: ["os"], openedWorlds: ["fw"], openedProjects: ["backend", "front"] }, rows) }));
}
{
  const F = TX.foldedDot;
  both("sidebar-worlds_folded-dot", { ...SBN, height: 420 }, (tk) => ({ about: F.about, note: F.worlds, build: () =>
    sidebar(tk, "worlds", {}, { collapsedWorlds: ["sh", "fw"], collapsedProjects: ["herdr-issues", "long"] }) }));
  both("sidebar-worlds_folded-dot-projects", { ...SBN, height: 460 }, (tk) => ({ about: F.about, note: F.projects, build: () =>
    sidebar(tk, "worlds", {}, { openedWorlds: ["fw"], collapsedProjects: ["patrons", "prints", "backend", "herdr-patchbay"] }) }));
}
{
  const G = TX.taskGroups;
  const rows = G.sessions.map((row) => S(row));
  const groups = (name, note, collapsedGroups) => both(`sidebar-worlds_${name}`, { ...SBN, height: 420 }, (tk) => ({
    about: G.about, note, build: () => sidebar(tk, "worlds", {}, { collapsedWorlds: ["os", "fw"], collapsedGroups }, rows) }));
  groups("task-groups", G.open, [`patrons:${G.folded.open}`]);
  groups("task-groups-waiting", G.waiting, [`patrons:${G.folded.waiting}`]);
}
