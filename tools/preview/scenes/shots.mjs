import { modImp, view, cx0, text } from "./kit.mjs";
import { setShared, div } from "../dom-stub.mjs";
import { chatView } from "./chat.mjs";
import { at, asst, user } from "./chat-log.mjs";
import { models } from "./models.mjs";
import { samplePage } from "./page-samples.mjs";
import { pageShown } from "./page-view.mjs";
import { EN, DARK, logOf, shot, withHeights, filesPanel } from "./shots-kit.mjs";

const TX = text("shots");
const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const { default: Picture } = await modImp("patchbay-picture", "main.js");
const { uiOf } = await modImp("patchbay-code", "lib.js");

const toolCall = (second, id, name, input) => asst("m1", second, [{ type: "tool_use", id, name, input }]);
const toolDone = (second, id) => user(second, [{ type: "tool_result", tool_use_id: id, content: "ok" }]);

function refundLog(asks) {
  const chat = TX.chat;
  const question = { ...asst("m3", 44, [{ type: "tool_use", id: "q1", name: "AskUserQuestion",
    input: { questions: [{ question: chat.question, options: chat.options.map((label) => ({ label })) }] } }]), timestamp: at(44) };
  const records = [
    user(0, chat.ask),
    toolCall(4, "s1", "Read", { file_path: "/w/payments-api/src/refunds/refund.js" }),
    toolDone(5, "s1"),
    toolCall(9, "s2", "Edit", { file_path: "/w/payments-api/src/refunds/notify.js", old_string: "a", new_string: "b" }),
    toolDone(10, "s2"),
    toolCall(14, "s3", "Bash", { command: "npm test", description: "Run the tests" }),
    toolDone(30, "s3"),
    asst("m2", 42, [{ type: "text", text: asks ? chat.done : `${chat.done}\n\n${chat.wording}` }], "end_turn", 640),
    ...(asks ? [question] : []),
  ];
  return logOf(records);
}

function refundChat({ width, asks }) {
  const chat = chatView(DARK, true, { status: asks ? "blocked" : "idle", lang: EN, width });
  chat.conv = new Conversation("claude");
  chat.conv.feed(refundLog(asks));
  setShared("patchbay.sessions", { rows: [{ address: "t1", name: TX.chat.title }] });
  return chat;
}

const CHAT = { width: 520, height: 600 };
shot("chat", { ...CHAT, measure: "m0-" }, (measured) => withHeights(refundChat({ width: CHAT.width, asks: true }), measured).render(cx0));

shot("files", { width: 368, height: 446 }, () => filesPanel(TX.files));

const MENU = { width: 480, height: 590, right: 60, bottom: 66 };
shot("models", { width: MENU.width, height: MENU.height, measure: "m0-" }, (measured) => {
  const chat = withHeights(refundChat({ width: MENU.width, asks: false }), measured).render(cx0);
  const menu = models(DARK, true, { model: "opus", effort: "high" }, { model: "sonnet", effort: "medium" }, EN);
  return div().size_full().relative().child(chat).child(div().absolute().right(MENU.right).bottom(MENU.bottom).child(menu));
});

const PAGE = { width: 640, height: 520 };
shot("picture", { ...PAGE, bg: DARK.color.canvas }, () => view(Picture, {
  p: { page: `/p/${TX.page.name}`, name: TX.page.name, w: PAGE.width, color: DARK.color, size: DARK.size },
  tk: { color: DARK.color, size: DARK.size, text: uiOf({ lang: EN }).text }, handle: {},
  page: pageShown({ state: "ok", view: samplePage(DARK, true, { file: "shot-page", words: TX.page }) }) }).render(cx0));
