import { HOME, ago, tr, text, parseConfig, buildSidebar, buildStatus, sidebarHost, imp } from "./kit.mjs";

const { worldFilter } = await imp("lib/world-filter.js");
const TX = text("fixtures");
export const CONFIG_JSON = TX.config;
export const CONFIG_RAW = JSON.stringify(CONFIG_JSON, null, 2);
export const CFG = parseConfig(CONFIG_RAW, HOME);

const PROGRAM_NAMES = { claude: "Claude", codex: "Codex", opencode: "OpenCode", pi: "Pi" };
let sid = 0;
export const S = ([world, project, name, state, minutesSinceActivity, over = {}]) => ({ id: `s${++sid}`, agent: "claude", name, task: null, worldId: world,
  projectId: project, cwd: `${HOME}/IdeaProjects/${project}`, branch: null, lastAt: ago(minutesSinceActivity), state, blocking: false, archived: false,
  question: null, shown: false, tab: `t${sid}`, program: { key: over.agent ?? "claude", name: PROGRAM_NAMES[over.agent ?? "claude"],
    icon: `icons/${over.agent ?? "claude"}.svg` }, ...over });
export const SESSIONS = TX.sessions.map((row) => S(row));
export const SHELLS = [{ address: "sh1", tab: "tsh", space: "sp1", spaceName: "herdr-patchbay", cwd: `${HOME}/IdeaProjects/herdr-patchbay`,
  title: "~/IdeaProjects/herdr-patchbay — zsh", shown: false }];
export const VIEW = { collapsedProjects: ["prints"] };

export function sidebarModel(tab, fold = VIEW, sessions = SESSIONS) {
  const by = fold.statusView ?? "state";
  const status = buildStatus(sessions, CFG, { t: tr, by, unfolded: fold.unfoldedProjects });
  return { tab, by, world: worldFilter(sessions, CFG, null).world, waiting: status.count, worlds: buildSidebar(sessions, CFG, "herdr-patchbay", SHELLS, fold),
    status: tab === "status" ? status : undefined };
}
export const sidebar = (tk, tab, ui = {}, fold = VIEW, sessions = SESSIONS) => sidebarHost(tk, sidebarModel(tab, fold, sessions), ui);

const worldRaw = ([id, name, hue, pic]) => ({ id, name, hue, ...(pic ? { picture: `w-1-${pic}.png` } : {}),
  projects: [{ id: `p-${id}`, name: `${id}-api`, type: "no-git", folder: `~/w/${id}` }] });
export function picturedWorlds(rows) {
  const config = parseConfig(JSON.stringify({ ...CONFIG_JSON, worlds: rows.map(worldRaw) }), HOME);
  const picOf = (id) => config.worlds.find((w) => w.id === id).pic ?? null;
  const coordinatorOf = ([world, state, min, over]) => {
    const s = S([world, null, tr("sidebar.coordinator"), state, min, { coordinates: world, ...over }]);
    return { ...s, program: { ...s.program, coordinator: true, pic: picOf(world) } };
  };
  return { config, coordinatorOf };
}
