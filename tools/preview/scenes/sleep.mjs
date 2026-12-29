import { both, text, ago, menuScene } from "./kit.mjs";
import { S, SESSIONS, VIEW, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { settings, SET } from "./settings.mjs";

const D = text("sleep");

const asleepOf = (s) => (D.asleep[s.name] ? { ...s, state: "idle", lastAt: ago(D.asleep[s.name]), asleep: { at: ago(D.asleep[s.name] - 4320) } } : s);
const LIVE = [...SESSIONS, ...text("free-days").sessions.map((row) => S(row))].filter((x) => x.state !== "sleeping").map(asleepOf);
const FEW = LIVE.filter((x) => D.statusOnly.includes(x.name));
const STATUS_HEIGHT = 830;
const OPEN_DAYS = { ...VIEW, unfoldedProjects: D.openDays };

both("session-sleep_status", { ...SBN, height: STATUS_HEIGHT }, (tk) => ({ about: D.about, note: D.note.status, build: () => sidebar(tk, "status", {}, OPEN_DAYS, FEW) }));
both("session-sleep_worlds", SBN, (tk) => ({ note: D.note.worlds, build: () => sidebar(tk, "worlds", {}, VIEW, LIVE) }));

const stoppedOf = (s) => (Object.hasOwn(D.stopped, s.name) ? { ...s, state: D.stopped[s.name] ? "waiting" : "idle", question: null, blocking: false, tab: null, shown: false,
  asleep: { at: s.lastAt, stopped: true, cut: D.stopped[s.name] } } : s);
both("session-sleep_stopped", { ...SBN, height: STATUS_HEIGHT }, (tk) => ({ note: D.note.stopped, build: () => sidebar(tk, "status", {}, OPEN_DAYS, FEW.map(stoppedOf)) }));
both("session-sleep_stopped-worlds", SBN, (tk) => ({ note: D.note.stoppedWorlds, build: () => sidebar(tk, "worlds", {}, VIEW, LIVE.map(stoppedOf)) }));

const MENU_TAIL = ["-", "sessionSettings", "rename", "move", "copyId", "-", "finish"];
menuScene("session-sleep_menu", ["pin", "markUnread", "park", "sleep", ...MENU_TAIL], "sleep", { note: D.note.menu });
menuScene("session-sleep_wake", ["wake", "pin", "markUnread", "park", ...MENU_TAIL], "wake", { note: D.note.menuAsleep });

both("session-sleep_settings", SET, (tk) => ({ note: D.note.settings, build: () => settings(tk, "general") }));
