import { writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { both, text as catalog, modImp, measuredScene } from "./kit.mjs";
import { chatView, CHAT_SIZE } from "./chat.mjs";

const D = catalog("chat-comfort");
const CHAT_MOD = "patchbay-chat";
const { newAnswer, withPick, withOther } = await modImp(CHAT_MOD, "questions.js");
const { drawOf, colorsOf, hashOf } = await modImp(CHAT_MOD, "diagram.js");
const { tokens } = await modImp("patchbay", "lib/tokens.js");
const { fromRequest } = await modImp(CHAT_MOD, "agents/codex/questions.js");
const { wordsOf } = await modImp(CHAT_MOD, "chat/daemon.js");
const editedMeasuredChat = (view, chatOptions, editChat) => measuredScene((tk, dark) => {
  const c = view(tk, dark, chatOptions);
  editChat?.(c);
  return c;
});

const scene = (name, cardComponent, noteKey, chatOptions, editChat) => both(name, CHAT_SIZE, (tk, dark) => ({
  about: D.about[cardComponent], note: D.notes[noteKey], ...editedMeasuredChat(chatView, chatOptions, editChat)(tk, dark) }));
const CONVERSATION_END_ITEMS = 3;
const keepConversationEnd = (c) => { c.conv.items = c.conv.items.slice(-CONVERSATION_END_ITEMS); };
function askingWith(c, questions, editAnswer = (s) => s) {
  keepConversationEnd(c);
  const ask = c.conv.items.findLast((x) => x.kind === "ask");
  ask.questions = questions;
  ask.text = questions[0].text;
  c.ans = editAnswer(newAnswer(ask));
}
const BLOCKED = { status: "blocked" };

scene("ChatAnswer_single", "ChatAnswer", "single", BLOCKED, (c) => askingWith(c, D.asks.single));
scene("ChatAnswer_multi", "ChatAnswer", "multi", BLOCKED, (c) => askingWith(c, D.asks.multi, (s) => withPick(withPick(s, 0, 0), 0, 3)));
scene("ChatAnswer_steps", "ChatAnswer", "steps", BLOCKED, (c) => askingWith(c, D.asks.steps, (s) => ({ ...withPick(withPick(s, 0, 0), 1, 1), step: 1 })));
scene("ChatAnswer_other", "ChatAnswer", "other", { ...BLOCKED, text: D.other, focused: true }, (c) => askingWith(c, D.asks.single, (s) =>
  ({ ...withOther(s, 0, D.other), own: [true] })));
scene("ChatAnswer_folded", "ChatAnswer", "folded", BLOCKED, (c) => askingWith(c, D.asks.single, (s) => ({ ...s, folded: true })));
scene("ChatAnswer_fallback", "ChatAnswer", "fallback", BLOCKED, (c) => {
  keepConversationEnd(c);
  c.ans = null;
  c.ansNote = c.tk.text.answerLost;
});
const afterFirstClick = (ask) => withPick(newAnswer(ask), 0, 0);
scene("ChatAnswer_daemon", "ChatAnswer", "daemon", BLOCKED, (c) => {
  keepConversationEnd(c);
  const ask = fromRequest(D.daemon, wordsOf(c.tk.text));
  c.dask = { ...ask, addr: c.addr };
  c.ans = afterFirstClick(ask);
});
scene("ChatStop_working", "ChatStop", "working", { answered: true, status: "working", live: true });
scene("ChatStop_kept", "ChatStop", "kept", { answered: true, status: "idle" }, (c) => {
  c.note = { text: c.tk.text.stoppedKept, warn: true, until: Infinity, open: true };
});
const refused = (key, warn = true) => (c) => { keepConversationEnd(c); c.note = { text: c.tk.text[key], warn, until: Infinity }; };
scene("ChatEnter_asks", "ChatEnter", "enter_asks", { ...BLOCKED, text: D.other, focused: true }, refused("enter.asks"));
scene("ChatEnter_starting", "ChatEnter", "enter_starting", { answered: true, status: "idle", text: D.other, focused: true }, refused("enter.starting", false));
scene("ChatEnter_changing", "ChatEnter", "enter_changing", { answered: true, status: "idle", text: D.other, focused: true }, refused("enter.restarting"));
const [qa, qb] = D.queue;
scene("ChatSlate_notebook", "ChatSlate", "slate_notebook", { answered: true, status: "working", live: true, slate: "notebook" });
scene("ChatSlate_clear", "ChatSlate", "slate_clear", { answered: true, status: "idle", slate: "clear", queue: [qa] });
const queueRows = (rows) => (c) => { keepConversationEnd(c); c.queues.set(c.addr, rows(c.tk.text)); };
scene("ChatQueueRows_stopped", "ChatQueueRows", "row_stopped", { answered: true, status: "idle" },
  queueRows(() => [{ ...qb, id: "qs", stopped: true }]));
scene("ChatQueueRows_waits_you", "ChatQueueRows", "row_waits_you", { answered: true, status: "working" },
  queueRows(() => [{ ...qa, id: "qy", stopped: true, fromBox: true }, qb]));
scene("ChatQueueRows_in_doubt", "ChatQueueRows", "row_in_doubt", { answered: true, status: "idle" },
  queueRows((T) => [{ ...qa, id: "qd", failed: T.maybeSent, doubt: true }]));
scene("ChatQueueRows_busy", "ChatQueueRows", "row_busy", { answered: true, status: "idle" },
  queueRows(() => [{ ...qa, id: "qp", sending: true, busy: true }]));
scene("ChatQueueRows_too_busy", "ChatQueueRows", "row_too_busy", { answered: true, status: "idle" },
  queueRows((T) => [{ ...qa, id: "qt", text: D.longMessage, failed: T.tooBusy }]));
scene("ChatQueueRows_in_box", "ChatQueueRows", "row_in_box", { answered: true, status: "idle" },
  queueRows((T) => [{ ...qa, id: "qi", failed: T.leftInBox, doubt: true, boxed: true }]));
scene("ChatQueueRows_draft", "ChatQueueRows", "row_draft", { answered: true, status: "idle" },
  queueRows(() => [{ ...qa, id: "qw", drafted: qa.text }, qb]));
scene("ChatQueueRows_removed", "ChatQueueRows", "row_removed", { answered: true, status: "idle" },
  queueRows(() => [{ ...qa, id: "qx", removed: Infinity }]));
both("ChatQueueEdit", CHAT_SIZE, (tk, dark) => ({ about: D.about.ChatQueueEdit, note: D.notes.edit, hover: ["pb-q-edit-q1"],
  ...editedMeasuredChat(chatView, { answered: true, status: "working", queue: D.queue })(tk, dark) }));
const agentBandsAlwaysShown = (bar) => bar?.side === "agent";
scene("ChatQuote", "ChatQuote", "quote", { answered: true, status: "idle" }, (c) => { c.barAlways = agentBandsAlwaysShown; });
const meta = (used, key, free) => (c) => { c.conv.meta = { ...c.conv.meta, used, window: 200000, mode: { key, free } }; };
scene("ChatInfoLine_calm", "ChatInfoLine", "calm", { answered: true, status: "idle" }, meta(84000, "mode.ask", false));
scene("ChatInfoLine_free_mode", "ChatInfoLine", "free", { answered: true, status: "idle" }, meta(150000, "mode.bypass", true));

const stepRow = (id, kind, key, params, more = {}) => ({ id, kind, count: 1, lines: [{ key, params }], ...more });
const READS = [stepRow("r1", "read", "tool.read", { path: "ui/sidebar.js" }), stepRow("r2", "read", "tool.read", { path: "ui/kit.js" }),
  stepRow("r3", "search", "tool.grep", { pattern: "pl\\(20\\)" }), stepRow("r4", "read", "tool.read", { path: "lib/tree.js" })];
const SLOT = { del: ["    .child(name.pl(20))", "    .child(meta)"],
  add: ["    .child(slot(mark))", "    .child(div().w(8))", "    .child(name)", "    .child(meta.ml_auto())"], more: 0 };
const LONG_EDIT = { del: [], add: Array.from({ length: 22 }, (_, i) => `export const ROW_${i} = { h: ${24 + i}, pad: 8 };`), more: 6 };
const EDITS = [stepRow("e1", "edit", "tool.edit", { path: "ui/status.js" }, { diff: SLOT }), stepRow("e2", "edit", "tool.write", { path: "lib/rows.js" }, { diff: LONG_EDIT }),
  stepRow("e3", "run", "tool.bash", { desc: "Run the tests", cmd: "npm test" })];
const WEB = [stepRow("w1", "web", "tool.webSearch", { query: "gpui flex baseline" }), stepRow("w2", "web", "tool.webFetch", { url: "https://zed.dev/docs" })];
const THINK = (id, secs) => stepRow(id, "think", "tool.thought", { secs });
const askedThenRows = (rows, openedIds = []) => (c) => {
  const t = c.conv.items[0].at ?? 0;
  c.conv.items = [{ kind: "user", id: "sq", at: t, text: D.steps.ask }, ...rows.map((x, i) => ({ ...x, at: t + (i + 1) * 4000 }))];
  for (const id of openedIds) c.opened.add(id);
  for (const x of c.conv.items) for (const s of x.steps ?? []) if (openedIds.includes(x.id) && s.kind !== "think") c.results.set(s.id, { key: "tool.out", params: { text: "ok" } });
};
const tools = (id, steps) => ({ kind: "tools", id, steps });
const reply = (id, text) => ({ kind: "agent", id, text });
const IDLE = { answered: true, status: "idle" };

scene("ChatSteps_folded", "ChatSteps", "steps_folded", IDLE, askedThenRows([tools("t1", READS), reply("a1", D.steps.r1), tools("t2", EDITS),
  reply("a2", D.steps.r2), tools("t3", WEB), reply("a3", D.steps.r3)]));
scene("ChatSteps_live", "ChatSteps", "steps_live", { answered: true, status: "working", live: true });
scene("ChatSteps_open_diff", "ChatSteps", "steps_open_diff", IDLE, askedThenRows([tools("t1", READS), reply("a1", D.steps.r1), tools("t2", EDITS),
  reply("a2", D.steps.r2)], ["t2"]));
scene("ChatSteps_thought", "ChatSteps", "steps_thought", IDLE, askedThenRows([tools("t1", [THINK("k1", 4), ...READS.slice(0, 2), THINK("k2", 12), READS[2]]),
  reply("a1", D.steps.r1), tools("t2", [THINK("k3", 7)]), reply("a2", D.steps.r2), tools("t4", [THINK("k4", 3), ...READS.slice(0, 2), THINK("k5", 9)])], ["t4"]));

scene("ChatNew_divider", "ChatNew", "divider", IDLE, (c) => { c.newAt = c.conv.items.findLast((x) => x.kind === "user").id; });

const FILES = join(tmpdir(), "patchbay-preview-chat");
mkdirSync(FILES, { recursive: true });
const fileOf = (name, text) => { const path = join(FILES, name); writeFileSync(path, text); return path; };
const withConcreteColours = (c, dark) => (String(c.tk.color.panel).startsWith("var(") ? { ...c.tk, color: tokens(dark).color } : c.tk);
const asked = (ask, answer) => (c) => {
  const t = c.conv.items[0].at ?? 0;
  c.conv.items = [{ kind: "user", id: "ru1", at: t, text: ask }, { kind: "agent", id: "ra1", at: t + 30000, text: answer }];
};
const fenced = (lang, part) => `${part.before}\n\n\`\`\`${lang}\n${part.code ?? part.lines}\n\`\`\`\n\n${part.after}`;

function drawnDiagram(c, code) {
  const colors = colorsOf(withConcreteColours(c, c.tk.dark));
  const pic = drawOf(code, colors);
  return pic && { path: fileOf(`${hashOf(code)}-${hashOf(JSON.stringify(colors))}.svg`, pic.svg), w: pic.w, h: pic.h };
}
const diagramScene = (code, edit = () => {}) => (c) => {
  asked(D.diagram.ask, fenced("mermaid", { ...D.diagram, code }))(c);
  c.diagrams = new Map([["ra1:d1", drawnDiagram(c, code)]]);
  edit(c);
};
scene("ChatDiagram", "ChatDiagram", "diagram", IDLE, diagramScene(D.diagram.code));
scene("ChatDiagram_source", "ChatDiagram", "source", IDLE, diagramScene(D.diagram.code, (c) => c.opened.add("ra1:d1")));
scene("ChatDiagram_failed", "ChatDiagram", "failed", IDLE, diagramScene(D.diagram.broken));

const codeScene = (wrap) => (c) => { asked(D.code.ask, fenced("js", D.code))(c); c.codeWrap = wrap; };
scene("ChatCode_scroll", "ChatCode", "scroll", IDLE, codeScene(false));
scene("ChatCode_wrap", "ChatCode", "wrap", IDLE, codeScene(true));

const { Conversation } = await modImp(CHAT_MOD, "conversation.js");
const OTHER = "codex";
const freshChoices = D.fresh.choices.map((r) => ({ ...r, path: `/c/rollout-${r.id}.jsonl` }));
const fresh = (phase) => (c) => { c.kind = OTHER; c.conv = new Conversation(OTHER); c.phase = phase; c.choices = freshChoices; c.t = { foreground: { argv: [OTHER] } }; c.dflts = {}; };
scene("ChatFresh_empty", "ChatFresh", "fresh_empty", { status: "idle", focused: true }, fresh("ready"));
scene("ChatFresh_picker", "ChatFresh", "fresh_picker", { status: "idle" }, fresh("none"));
