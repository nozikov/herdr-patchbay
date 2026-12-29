import { resetHost, VirtualListScrollHandle } from "../dom-stub.mjs";
import { modImp, view, cx0, both, text, HOME, publishedUi, measuredScene } from "./kit.mjs";
import { T0, chatLog, subLog, sideLog } from "./chat-log.mjs";

const TX = text("chat");
const CHAT_MOD = "patchbay-chat";
const { RowHeights } = await modImp(CHAT_MOD, "row-heights.js");
const { default: Chat } = await modImp(CHAT_MOD, "main.js");
const { Conversation } = await modImp(CHAT_MOD, "conversation.js");
const chatLib = await modImp(CHAT_MOD, "lib.js");
const CLAUDE = "claude";
const fakeTextBox = (value) => ({ value: () => value, placeholder: "", rows: 1, set_rows(r) { this.rows = r; }, set_value() {}, on() { return true; }, focus() {}, release() {} });
const terminalsWith = (status, left) => (left ? [{ address: "t1", status, report: { msg: left.word } }] : []);
const slatesWith = (phase) => (phase ? { "patchbay.slates": [{ address: "t1", at: 1, until: Infinity, phase }] } : {});
const overOf = (left) => left?.over;
export function chatView(tk, dark, { status = "idle", answered = false, queue = [], text: typed = "", files = [], focused = false, width = 900, subs = null, subOpen = false, hint = null, live = false, lang, ...rest } = {}) {
  resetHost({ shared: { "patchbay.ui": publishedUi(tk, dark, null, lang), "patchbay.sessions": { rows: [{ address: "t1", name: TX.title }] },
    ...slatesWith(rest.slate) },
    agents: [{ address: "t1", status, title: TX.title, tab: "tab1", app: CLAUDE }],
    terminals: terminalsWith(status, rest.left),
    focused: { pane: "p1", tab: "tab1", terminal: "t1", agent: "t1" }, home: HOME,
    layout: { id: "root", children: [{ id: "work-view", active: "chat", children: [{ id: "main" }, { id: "chat" }] }] } });
  const conv = new Conversation(CLAUDE);
  conv.feed([...chatLog({ answered, live, over: overOf(rest.left) }), ...subLog(subs)]);
  const box = fakeTextBox(typed);
  return view(Chat, { tk: chatLib.uiOf(publishedUi(tk, dark, null, lang)), addr: "t1", machine: null, phase: "ready", kind: CLAUDE, conv, tail: { start: 0 },
    opened: new Set(), results: new Map(), pinned: true, stick: true, width, heights: new RowHeights(width),
    measureGen: 0, range: null, scroll: VirtualListScrollHandle.new(), copied: null, unfolded: new Set(), workOpen: new Set(), natural: new Map(),
    t: { foreground: { argv: [CLAUDE, "--model", "opus", "--effort", "high"] } }, fgPid: null, fgSince: 0, dflts: { "|claude": { effort: "high" } }, rs: null,
    box, files, queues: new Map([["t1", queue]]), subOpen: new Set(subOpen ? ["t1"] : []), subAct: new Map(subOpen ? [["tuS1", { key: "doing.edit", params: { name: "sidebar.js" } }], ["tuS2", { key: "doing.run", params: { cmd: "npm test" } }]] : []), sentAt: new Map(), goneAt: new Map(), slashSel: 0, slashOff: null, cmds: [], note: null,
    focused, hint, workingSince: T0 + 300000, lastStatus: status, boxKey: "1|false", lineH: 21, textH: 21 });
}
export const CHAT_SIZE = { width: 900, height: 820, bg: (tk) => tk.color.panel, measure: "m0-" };
export const chatScene = (o) => measuredScene((tk, dark) => chatView(tk, dark, o));
const ANSWERED = { answered: true, status: "idle" };
const WORKING = { answered: true, status: "working" };
both("chat-conversation_ask-open", CHAT_SIZE, chatScene({ status: "blocked" }));
both("chat-conversation_ask-answered", CHAT_SIZE, chatScene({ ...ANSWERED, text: TX.answered, focused: true }));
both("chat-conversation_suggestion", CHAT_SIZE, chatScene({ ...ANSWERED, focused: true, hint: TX.hint }));
both("chat-working_live-steps", CHAT_SIZE, chatScene({ ...WORKING, live: true }));
both("chat-conversation_top", CHAT_SIZE, measuredScene((tk, dark) => {
  const c = chatView(tk, dark, ANSWERED);
  c.pinned = false; c.stick = false;
  return c;
}));
both("chat-no-agent", { width: 900, height: 820, bg: (tk) => tk.color.panel }, (tk, dark) => ({ build: () => {
  const c = chatView(tk, dark, {});
  c.addr = null;
  c.follow_to = () => {};
  return c.render(cx0);
} }));
const [q1, q2, q3] = TX.queue;
both("chat-working_queue", CHAT_SIZE, chatScene({ ...WORKING, files: [{ name: "screenshot-sidebar.png", path: "/tmp/a.png" }],
  queue: [{ id: "q1", text: q1, files: [] }, { id: "q2", text: q2, files: [], sending: true },
    { id: "q3", text: q3, files: [], failed: "hc send: terminal t1 is gone" }] }));

both("chat-subagents_strip-collapsed", CHAT_SIZE, chatScene({ ...WORKING, subs: "bg" }));
both("chat-subagents_strip-open", CHAT_SIZE, chatScene({ ...WORKING, subs: "bg", subOpen: true }));
both("chat-subagents_waiting-queue", CHAT_SIZE, chatScene({ ...WORKING, subs: "fg",
  queue: [{ id: "q1", text: TX.waiting, files: [] }] }));

const [{ sinceCut }, { adapterFor }] = await Promise.all([modImp(CHAT_MOD, "side-cut.js"), modImp(CHAT_MOD, "agents/index.js")]);
const SIDE_AT = T0 + 401 * 1000;
const BRANCH = { addr: "t51", session: null, parent: "s-1", parentAddr: "t1", name: TX.branch, startedAt: SIDE_AT };
export function sideView(tk, dark, { own = false, width = 380 } = {}) {
  resetHost({ shared: { "patchbay.ui": publishedUi(tk, dark), "patchbay.side": { at: 1, branches: { tab1: BRANCH } } },
    agents: [{ address: "t1", status: "working", title: TX.branch, tab: "tab1", app: CLAUDE }],
    terminals: [{ address: "t51", status: "idle", labels: { "patchbay.side": "s-1" } }],
    focused: { pane: "p1", tab: "tab1", terminal: "t1", agent: "t1" }, home: HOME, props: { side: true },
    layout: { id: "root", children: [{ id: "panel", hidden: false, children: [{ id: "panel-body", active: "side", children: [{ id: "files" }, { id: "side" }] }] }] } });
  const box = fakeTextBox("");
  const c = view(Chat, { tk: chatLib.uiOf(publishedUi(tk, dark)), side: true, branch: BRANCH, branchTab: "tab1", addr: "t51", machine: null, phase: "ready", kind: CLAUDE,
    tail: { start: 0 }, opened: new Set(), results: new Map(), pinned: true, stick: true, width, heights: new RowHeights(width),
    measureGen: 0, range: null, scroll: VirtualListScrollHandle.new(), copied: null, unfolded: new Set(), workOpen: new Set(), natural: new Map(),
    t: { foreground: { argv: [CLAUDE] } }, fgPid: null, fgSince: 0, dflts: { "|claude": { effort: "high" } }, rs: null,
    box, files: [], queues: new Map(), subOpen: new Set(), subAct: new Map(), sentAt: new Map(), goneAt: new Map(), slashSel: 0, slashOff: null, cmds: [], note: null,
    focused: true, hint: null, lastStatus: "idle", boxKey: "1|false", lineH: 21, textH: 21 });
  c.conv = new Conversation(CLAUDE);
  c.conv.feed(sinceCut(sideLog(own), SIDE_AT, {}, adapterFor(CLAUDE).isPrompt).records);
  c.sideCut = 0;
  return c;
}
export const SIDE_SIZE = { width: 380, height: 560, bg: (tk) => tk.color.panel, measure: "m0-" };
for (const [name, own] of [["side-chat-empty", false], ["side-chat", true]]) {
  both(name, SIDE_SIZE, measuredScene((tk, dark) => sideView(tk, dark, { own })));
}
