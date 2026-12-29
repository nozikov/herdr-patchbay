import { v_flex } from "../dom-stub.mjs";
import { both, text, tr, imp, LANG, handlers, buildStatus, sidebarHost, railView, railModel } from "./kit.mjs";
import { picturedWorlds, S } from "./fixtures.mjs";

const D = text("world-filter");
const { worldFilter, ALL_WORLDS, NO_WORLD } = await imp("lib/world-filter.js");
const { railWorld } = await imp("ui/world-pick.js");
const PICKED = "sh", EMPTY = "ke";
const SIDE = { width: 288, height: 470, bg: (tk) => tk.color.side };
const RAIL = { ...SIDE, width: 44 };

const { config: CFG, coordinatorOf } = picturedWorlds(D.worlds);
const SESSIONS = [...D.coordinators.map(coordinatorOf), ...D.sessions.map((row) => S(row))];

const chosen = (picked, by = "state") => {
  const { sessions, world } = worldFilter(SESSIONS, CFG, picked);
  return { world, status: buildStatus(sessions, CFG, { t: tr, by }) };
};
function panel(tk, picked, { by = "state", open = false } = {}) {
  const { world, status } = chosen(picked, by);
  return sidebarHost(tk, { tab: "status", by, waiting: world.waiting, world, worlds: [], status }, { worldsOpen: open });
}
const scene = (name, picked, options) => both(`world-filter_${name}`, SIDE, (tk) => ({ about: D.about, note: D.note[name], build: () => panel(tk, picked, options) }));

scene("all", ALL_WORLDS);
scene("picked", PICKED);
scene("open", PICKED, { open: true });
scene("by-project", PICKED, { by: "project", open: true });
scene("other", NO_WORLD);
scene("empty", EMPTY);
both("world-filter_rail", RAIL, (tk) => ({ about: D.about, note: D.note.rail, build: () => {
  const { world, status } = chosen(PICKED);
  return v_flex().size_full().bg(tk.color.side).children([...railWorld(world, tk, tr, handlers()), ...railView(railModel(status), tk, LANG, handlers())]);
} }));
