import { v_flex } from "../dom-stub.mjs";
import { both, text, tr, LANG, HOME, handlers, parseConfig, buildSidebar, buildStatus, sidebarHost, railView, railModel, moveMenuView, moveRows, MENU } from "./kit.mjs";
import { CONFIG_JSON, SESSIONS, SHELLS, VIEW } from "./fixtures.mjs";
import { settings, SET } from "./settings.mjs";

const TX = text("world-pictures");
const PICTURES = { sh: "w-1-ashdown.png", fw: "w-1-eastley.png" };
const RAW = JSON.stringify({ ...CONFIG_JSON, worlds: CONFIG_JSON.worlds.map((w) => (PICTURES[w.id] ? { ...w, picture: PICTURES[w.id] } : w)) }, null, 2);
const CFG = parseConfig(RAW, HOME);
const side = (tk) => tk.color.side;
const RAIL_WIDTH = 44, MOVE_HEIGHT = 330;
const status = () => buildStatus(SESSIONS, CFG, { t: tr });
const worlds = () => buildSidebar(SESSIONS, CFG, "herdr-patchbay", SHELLS, VIEW);

both("world-pictures_worlds", { width: 288, height: 760, bg: side }, (tk) => ({ about: TX.about, note: TX.worlds,
  build: () => sidebarHost(tk, { tab: "worlds", by: "state", waiting: status().count, worlds: worlds() }) }));
both("world-pictures_status", { width: 288, height: 640, bg: side }, (tk) => ({ note: TX.status,
  build: () => sidebarHost(tk, { tab: "status", by: "state", waiting: status().count, worlds: worlds(), status: status() }) }));
both("world-pictures_rail", { width: RAIL_WIDTH, height: 560, bg: side }, (tk) => ({ note: TX.rail,
  build: () => v_flex().size_full().bg(tk.color.side).children(railView(railModel(status()), tk, LANG, handlers())) }));
both("world-pictures_move", { width: MENU.width, height: MOVE_HEIGHT }, (tk) => ({ note: TX.move,
  build: () => moveMenuView(moveRows(CFG, "patrons"), { handle: null, at: null }, tk, LANG, handlers()) }));

const form = (state, afterInit) => both(`world-pictures_${state}`, SET, (tk) => ({ note: TX[state],
  build: () => settings(tk, "worlds", { afterInit, ctxOpts: { raw: RAW } }) }));
const withoutPicture = "os";
const typed = (st, world) => {
  Object.assign(st, { world });
  st.bound.site = world;
  st.inputs.site.set_value(TX.site);
};
form("set");
form("found", (st) => { typed(st, "sh"); st.draft = { world: "sh", busy: false, name: PICTURES.sh }; });
form("busy", (st) => { typed(st, withoutPicture); st.draft = { world: withoutPicture, busy: true, name: null }; });
form("error", (st) => { typed(st, withoutPicture); st.err.site = "settings.worlds.err.pic.silent"; });
