import { H } from "./dom-stub.mjs";
import { both, chatView, sideView, CHAT_SIZE, SIDE_SIZE, cx0 } from "./scenes.mjs";

const editedViewWithMeasuredHeights = (view, o, edit) => (tk, dark) => ({ build: (measured) => {
  const c = view(tk, dark, o);
  edit?.(c);
  if (measured) for (const [id, h] of Object.entries(measured)) c.heights.set(id.slice(3), h);
  return c.render(cx0);
} });
const BARE = { ...CHAT_SIZE, measure: undefined };
const CONVERSATION = { answered: true, status: "idle" };

both("chat-composer_slash", CHAT_SIZE, editedViewWithMeasuredHeights(chatView, { ...CONVERSATION, focused: true, text: "/c" }, (c) => {
  c.cmds = [{ name: "clear", about: "Clear the conversation" }, { name: "compact", about: "Summarize the conversation so far" }];
}));
both("chat-picker", BARE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => {
  Object.assign(c, { kind: "codex", phase: "none", choices: [{ id: "019a1f00-aaaa", title: "Fix the sidebar grid", path: "/a" }, { id: "019a1f00-bbbb", title: "Review the plan", path: "/b" }] });
}));
both("chat-restart_line", CHAT_SIZE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => c.restartSay("t1", "noStart", {}, { warn: true, open: true, until: 0 })));
both("chat-restart_going", CHAT_SIZE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => c.restartSay("t1", "going", { what: "Sonnet 5.5 · Low" }, { busy: true, until: 0 })));
for (const [name, phase, kind] of [["ended", "ended", "claude"], ["unsupported", "unsupported", "claude"], ["opening", "finding", "claude"], ["not-found", "none", "claude"]]) {
  both(`chat-notice_${name}`, BARE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => Object.assign(c, { phase, kind })));
}

both("chat-rows_open", { ...CHAT_SIZE, height: 1300 }, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => {
  const items = c.conv.items;
  const tools = items.find((x) => x.kind === "tools");
  c.opened.add(tools.id);
  for (const s of tools.steps) c.results.set(s.id, { key: "tool.out", params: { text: "ok\n3 files changed" } });
  const at = items[items.length - 1].at + 1000;
  const long = { kind: "agent", id: "long1", at: at + 1000, text: Array.from({ length: 32 }, (_, i) => `Step ${i + 1}: the list keeps its place while this reply is open.`).join("\n") };
  const fromAnotherSession = { kind: "user", id: "from1", from: "t7 herd-12-fix-login", at, text: "Please check the tests before the merge." };
  const allFourStatesOnScreen = [tools, fromAnotherSession, long];
  c.conv.items = allFourStatesOnScreen;
  c.opened.add("from1");
  c.unfolded.add(long.id);
  c.tail.start = 500;
  c.pinned = false; c.stick = false;
}));
both("chat-rows_loading", CHAT_SIZE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => {
  c.tail.start = 500; c.loadingEarlier = true; c.pinned = false; c.stick = false;
}));

both("side-chat_acting", SIDE_SIZE, editedViewWithMeasuredHeights(sideView, { own: true }, (c) => {
  const bars = c.rows().filter((r) => r.bar?.side === "agent").map((r) => r.bar);
  const key = (bar, what) => `${c.branch.addr}|${c.branch.startedAt} ${bar.id} ${what}`;
  c.acting = new Map([[key(bars[0], "idea"), { msg: "m1", addr: "t51", state: "sent", until: Date.now() + 60000 }],
    [key(bars[1], "main"), { msg: "m2", addr: "t1", state: "going" }]]);
  c.queues.set("t1", [{ id: "m2", text: "x", files: [], addr: "t1", sending: true }]);
}));

const unpublished = (tk, dark, o) => {
  const c = chatView(tk, dark, o);
  delete H.shared["patchbay.ui"];
  H.settings = { dark, zoom: 1 };
  return c;
};
both("chat-alone_conversation", CHAT_SIZE, editedViewWithMeasuredHeights(unpublished, CONVERSATION));
both("chat-notice_asking", BARE, editedViewWithMeasuredHeights(chatView, CONVERSATION, (c) => {
  Object.assign(c, { kind: "codex", askingAt: "t1", tail: {} });
  c.conv.items = [];
}));
