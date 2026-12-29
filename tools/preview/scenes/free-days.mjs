import { both, text } from "./kit.mjs";
import { S, SESSIONS, VIEW, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";

const D = text("free-days");
const WEEK = [...SESSIONS, ...D.sessions.map((row) => S(row))];
const HEIGHT = Object.freeze({ folded: 1080, open: 1240 });
const OPEN_DAYS = ["day:yesterday", "day:d2"];

const scene = (state, fold) => both(`sidebar-status_free-days-${state}`, { ...SBN, height: HEIGHT[state] },
  (tk) => ({ about: D.about, note: D.note[state], build: () => sidebar(tk, "status", {}, fold, WEEK) }));

scene("folded", VIEW);
scene("open", { ...VIEW, unfoldedProjects: OPEN_DAYS });
