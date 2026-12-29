import { both, text, ago } from "./kit.mjs";
import { S, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";

const D = text("own-sessions");
const OWN_OPEN = { unfoldedProjects: ["day:own"] };
const HEIGHT = { status: 830, worlds: 640, open: 1010, hover: 172 };

const SESSIONS = D.sessions.map((row) => S(row))
  .map((s) => (s.asleepFor ? { ...s, asleep: { at: ago(s.asleepFor) } } : s));
const idOf = (name) => SESSIONS.find((s) => s.name === name).id;

const scene = (name, height, tab, fold = {}) => both(`own-sessions_${name}`, { ...SBN, height },
  (tk) => ({ about: D.about, note: D.note[name], build: () => sidebar(tk, tab, {}, fold, SESSIONS) }));
const hoverScene = (name, id) => both(`own-sessions_${name}`, { ...SBN, height: HEIGHT.hover },
  (tk) => ({ note: D.note[name], hover: [`pb-st-${id}`], build: () => sidebar(tk, "status", { over: `s:${id}` }, {}, SESSIONS) }));

scene("status", HEIGHT.status, "status");
scene("open", HEIGHT.open, "status", OWN_OPEN);
scene("worlds", HEIGHT.worlds, "worlds");
hoverScene("hover", idOf(D.hovered.plain));
hoverScene("lit", idOf(D.hovered.own));
