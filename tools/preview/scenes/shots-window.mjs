import { cx0, text, modImp, ago } from "./kit.mjs";
import { h_flex, v_flex, div } from "../dom-stub.mjs";
import { claude } from "./tabs.mjs";
import { user, asst } from "./chat-log.mjs";
import { coordinatorChat } from "./waits-you.mjs";
import { EN, DARK, CONFIG, SESSIONS, SIDEBAR_WIDTH, COORDINATOR_NAME, logOf, shot, withHeights, filesPanel, sidebarColumn, workArea, paneWithHead } from "./shots-kit.mjs";

const TX = text("shots-window");
const { toastStack } = await modImp("patchbay-notices", "ui/toast.js");
const { STACK } = await modImp("patchbay-notices", "lib/notices.js");
const { tipView, STRIPE, TIP } = await modImp("patchbay-tabs", "stripe.js");
const PROGRAMS = { claude, codex: { agent: true, key: "codex", name: "Codex", icon: "icons/codex.svg", tint: true },
  zsh: { shell: true, key: "zsh", name: "zsh" } };
const named = (name) => SESSIONS.find((s) => s.name === name);
const tabsOf = (names, shown) => names.map((name) => ({ ...named(name), shown: name === shown }));

const LED = "product", CHROME = 82;
const ASKS = TX.asks.map((ask, i) => ({ id: `q${i + 1}`, text: ask.text, why: ask.why, options: ask.options, at: ago(ask.minutes),
  session: { id: named(ask.session).id, name: ask.session, address: "t21" } }));
const VOICE = { world: LED, name: COORDINATOR_NAME, lang: EN,
  records: logOf([user(0, TX.chat.ask), asst("w1", 20, [{ type: "text", text: TX.chat.answer }], "end_turn")]) };

function wholeWindow({ width, height, filesWidth }, measured) {
  const left = sidebarColumn({ [LED]: ASKS });
  const chatWidth = width - SIDEBAR_WIDTH - filesWidth - STRIPE.width - 16;
  const chat = coordinatorChat(DARK, true, { voice: VOICE, list: ASKS, opened: "q1", width: chatWidth });
  chat.height = height - CHROME;
  const body = withHeights(chat, measured).render(cx0);
  const files = filesPanel(TX.files);
  const tabs = SESSIONS.filter((s) => s.worldId === LED).map((s) => ({ ...s, shown: Boolean(s.coordinates) }));
  return h_flex().size_full().child(left).child(workArea(tabs, body, { panel: "files", side: files, sideWidth: filesWidth }));
}

const SIDE_BG = { bg: DARK.color.side };
for (const [name, size] of Object.entries({ hero: { width: 1020, height: 740, filesWidth: 230 }, patchbay: { width: 1300, height: 680, filesWidth: 290 } })) {
  shot(name, { width: size.width, height: size.height, ...SIDE_BG, measure: "m0-" }, (measured) => wholeWindow(size, measured));
}

const paneOf = ({ program, ...pane }) => paneWithHead({ ...pane, program: PROGRAMS[program] });
const TABS = { width: 640, height: 430 };
shot("tabs", { ...TABS, ...SIDE_BG, hover: ["stripe-tasks"] }, () => {
  const edge = (DARK.size.head - STRIPE.button) / 2;
  const tasksFromBottom = TX.tabs.toolsBelowTasks * (STRIPE.button + STRIPE.gap);
  const window = workArea(tabsOf(TX.tabs.names, TX.tabs.shown), paneOf(TX.tabs.pane));
  return h_flex().size_full().relative().child(window)
    .child(h_flex().absolute().bottom(edge + tasksFromBottom + (STRIPE.button - DARK.size.row) / 2).right(STRIPE.width + TIP.gap)
      .w(TIP.width).h(DARK.size.row).child(tipView({ tk: DARK, c: DARK.color }, TX.tabs.tip, TX.tabs.tipKey)));
});

const PANES = { width: 560, height: 520 }, PANES_GAP = 8;
shot("pane", { ...PANES, ...SIDE_BG }, () => v_flex().size_full().gap(PANES_GAP)
  .children(TX.panes.map((pane) => div().flex_1().min_h(0).overflow_hidden().child(paneOf(pane)))));

const HUES = new Map(CONFIG.worlds.map((w) => [w.id, w.hue]));
const noticeOf = ({ ago: minutes, world, program, ...n }, i) => ({ ...n, id: `n${i}`, at: ago(minutes), hue: HUES.get(world) ?? null,
  glyph: program ? named(n.session).program.icon : null });
const NOTICES = { width: 520, height: 430 };
shot("notices", { ...NOTICES, ...SIDE_BG }, () => h_flex().size_full().relative()
  .child(workArea(tabsOf(TX.tabs.names, TX.tabs.shown), paneOf(TX.noticesPane)))
  .child(div().absolute().top(STACK.top).right(STACK.right).child(toastStack(TX.notices.map(noticeOf), DARK, EN, { go() {}, close() {}, closeAll() {}, hover() {} }))));
