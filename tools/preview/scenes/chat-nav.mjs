import { InputState } from "../dom-stub.mjs";
import { ago, both, text, modImp, measuredScene } from "./kit.mjs";
import { chatView, CHAT_SIZE } from "./chat.mjs";

const D = text("chat-nav");
const { hitsOf } = await modImp("patchbay-chat", "find.js");
const LOADED_FROM = 5, WORKED_TURN = 6, WORKED_MS = 134000, WORKED_TOKENS = 5200, OFF_STEP = 1000, FAR_TURNS = 2;
const step = (id, kind, key, params) => ({ id, kind, count: 1, lines: [{ key, params }] });
const STEPS = [[step("s1", "read", "tool.read", { path: "patchbay-ports/ports.js" }), step("s2", "search", "tool.grep", { pattern: "lsof" })],
  [step("s3", "edit", "tool.edit", { path: "patchbay-ports/ui/window.js" }), step("s4", "run", "tool.bash", { desc: "Run the tests", cmd: "npm test" })]];

const askId = (i) => `u${(i + 1) * OFF_STEP}`, answerId = (i) => `a${(i + 1) * OFF_STEP + OFF_STEP / 2}`;
const work = (i) => (i === WORKED_TURN ? STEPS.flatMap((steps, n) => [{ kind: "agent", id: `a${n + 1}`, text: D.mid[n] }, { kind: "tools", id: `t${n + 1}`, steps }]) : []);
const said = D.turns.map(([ask, answer, minutesAgo], i) => [{ kind: "user", id: askId(i), text: ask, at: ago(minutesAgo) }, ...work(i), { kind: "agent", id: answerId(i), text: answer, at: ago(minutesAgo) }]);

function fill(c, { open, hovered = null, query = null, far = false }) {
  c.conv.turns = [{ start: 1, end: 1 + WORKED_MS, tokens: new Map([["m", WORKED_TOKENS]]), last: answerId(WORKED_TURN), done: true }];
  c.conv.items = said.slice(LOADED_FROM).flat();
  c.tail = { start: LOADED_FROM * OFF_STEP + 1, path: null };
  c.texts = { items: said.slice(0, LOADED_FROM).flat(), end: Number.POSITIVE_INFINITY };
  c.navAt = askId(WORKED_TURN);
  c.dotOver = hovered === null ? null : askId(hovered);
  c.pinned = false;
  if (far) {
    c.far = { tail: { start: 0, end: FAR_TURNS * OFF_STEP + 1 }, conv: { items: said.slice(0, FAR_TURNS).flat(), turns: [] }, cut: false };
    c.navAt = askId(0);
  }
  if (open) c.workOpen.add(`w:${answerId(WORKED_TURN)}`);
  if (query) c.find = { open: true, input: InputState.new({ value: query }), query, now: hitsOf(c.whole(), query).find((h) => h.item === answerId(WORKED_TURN)) };
}

const navScene = (name, card, state, { width = CHAT_SIZE.width, ...shown }) => both(name, { ...CHAT_SIZE, width }, (tk, dark) => ({
  about: D.about[card], note: D.notes[state],
  ...measuredScene((tk2, dark2) => { const c = chatView(tk2, dark2, { answered: true, status: "idle", width }); fill(c, shown); return c; })(tk, dark) }));

navScene("ChatNav_card", "ChatNav", "card", { hovered: 2 });
navScene("ChatNav_worked", "ChatNav", "worked", { open: true });
navScene("ChatFar", "ChatFar", "far", { far: true });
navScene("ChatFind", "ChatFind", "find", { query: D.query });
navScene("ChatNav_narrow", "ChatNav", "narrow", { width: 520, hovered: 2 });
