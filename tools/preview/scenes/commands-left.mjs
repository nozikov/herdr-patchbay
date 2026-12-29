import { both, text } from "./kit.mjs";
import { SESSIONS, VIEW, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { CHAT_SIZE, chatScene } from "./chat.mjs";

const D = text("commands-left");
const leftOf = (s) => (Object.hasOwn(D.left, s.name) ? { ...s, state: D.left[s.name].state, outcome: D.left[s.name].outcome, question: null, commands: D.left[s.name].commands, rests: true } : s);
const LIST = SESSIONS.map(leftOf);

both("commands-left_status", SBN, (tk) => ({ about: D.about, note: D.note.status, build: () => sidebar(tk, "status", {}, VIEW, LIST) }));
both("commands-left_chat", CHAT_SIZE, (tk, dark) => ({ ...chatScene({ answered: true, status: "working", left: D.chat })(tk, dark), note: D.note.chat }));
