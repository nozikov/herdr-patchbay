import { setShared, nodeOf, h_flex, Input, InputState } from "../dom-stub.mjs";
import { both, text, modImp, ago, publishedUi, measuredScene, LANG, tr } from "./kit.mjs";
import { CHAT_SIZE } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";
import { coordinatorChat } from "./waits-you.mjs";
import { CFG, reportOf, blockOf, knowLetters } from "./report-cards.mjs";
import { talksStrip, withAnswerButtons, withWayBack, buttonsRow, button } from "./coordinator-talks-view.mjs";

const D = text("coordinator-talks");
const { default: Chat } = await modImp("patchbay-chat", "main.js");
const { BTN } = await modImp("patchbay-chat", "ui/look.js");

const WORLD = "fw", RECORD_BYTES = 1000, SECONDS_BETWEEN = 40;
const LETTERS = { report: (l) => reportOf(D.letters[l]), wait: (l) => blockOf(D.letters[l], D.letters[l].text) };

function said([who, what], i) {
  const s = i * SECONDS_BETWEEN;
  if (who === "owner") return { record: user(s, what) };
  if (who === "agent") return { record: asst(`w${i}`, s, [{ type: "text", text: what }], "end_turn") };
  if (who === "brief") return { record: user(s, `<hc from="t20 ${tr("sidebar.coordinator")}">${what}</hc>`) };
  const letters = what.map(([kind, name]) => LETTERS[kind](name));
  return { record: user(s, letters.map((l) => l.text).join("\n\n")), letters };
}

const askOf = ([id, minutes], inTopic) => ({ id, at: ago(minutes), ...D.asks[id], session: inTopic ? null : { id, name: D.asks[id].session, address: `t-${id}` } });
const talkOf = ([id, minutes]) => ({ id, startedAt: ago(minutes), ...D.talks[id], ...(D.talks[id].icon ? { endedAt: 0, startedAt: 0 } : {}) });

function publishWords(tk, dark, words) {
  const ui = publishedUi(tk, dark, CFG);
  setShared("patchbay.ui", { ...ui, text: { ...ui.text, chat: { ...ui.text.chat, ...D.words, ...words } } });
}

function talkChat(tk, dark, sample) {
  const lines = D.said[sample.said].map(said);
  const records = lines.map(({ record }, i) => ({ off: i * RECORD_BYTES, kind: "line", data: JSON.stringify(record) }));
  const list = (sample.asks ?? []).map((a) => askOf(a, sample.topic)).map((a) => (sample.answers?.[a.id] ? { ...a, answer: { at: a.at, ...sample.answers[a.id] } } : a));
  const c = coordinatorChat(tk, dark, { voice: { world: WORLD, name: sample.name ?? tr("sidebar.coordinator"), lang: LANG, records },
    list, opened: sample.opened });
  publishWords(tk, dark, sample.words);
  knowLetters(c, lines.flatMap((l) => l.letters ?? []));
  if (sample.opened) c.askInputs.set(`${WORLD}/${sample.opened}`, InputState.new({ placeholder: D.words["asks.own"], value: sample.own ? D.own[sample.own] : "" }));
  const talks = (sample.talks ?? []).map(talkOf);
  c.waiting = (live) => (talks.length ? talksStrip(live, talks, sample.talksOpen !== false) : null);
  const { footer, header } = Chat.prototype;
  c.footer = (live, cx) => withAnswerButtons(footer.call(c, live, cx), live, list, sample.opened);
  if (sample.topic) {
    c.askWorld = () => WORLD;
    c.header = (live) => withWayBack(header.call(c, live), live);
  }
  return c;
}

const HEIGHT = { "05_three": 900, "10_many": 820, "11_special": 720, "12_cards": 760, "13_cards_answer": 760 }, USUAL_HEIGHT = 600;
const LIST = {
  "01_started": { said: "started", talks: [["letterStarted", 1]] },
  "02_asks": { said: "started", asks: [["letter", 1]], opened: "letter" },
  "03_answer": { said: "started", asks: [["letter", 3]], opened: "letter", own: "letter" },
  "04_sent": { said: "started", talks: [["letterAnswered", 1]] },
  "05_three": { said: "three", asks: [["letter", 4]], opened: "letter", talks: [["floor", 6]] },
  "06_by_message": { said: "relayed", talks: [["letterAnswered", 1], ["floor", 9]], talksOpen: false },
  "08_failed": { said: "started", asks: [["letter", 5]], answers: { letter: { text: D.own.letter, failed: D.failed } }, opened: "letter", talks: [["floor", 7]], talksOpen: false },
  "09_asleep": { said: "asleep", asks: [["sleeping", 1500], ["waking", 1620]], answers: { waking: { text: D.own.waking } }, opened: "sleeping", words: { sending: D.waking } },
  "10_many": { said: "many", asks: D.many, opened: "letter", talks: D.manyTalks, talksOpen: false, words: { "talks.running.few": D.manyRunning } },
  "11_special": { said: "many", asks: [["blocked", 30]], opened: "blocked", talks: [["floor", 6], ["queued", 2], ["star", 40]] },
};
const CARDS = [["CoordinatorTalks", "04"], ["CoordinatorTalksThree", "07"], ["CoordinatorTalksTrouble", "11"], ["CoordinatorTalksInChat", "13"]];
const cardOf = (name) => CARDS.find(([, last]) => name.slice(0, last.length) <= last)[0];
const scene = (name, note, chat) => both(`proposal-${cardOf(name)}_${name}`, { ...CHAT_SIZE, height: HEIGHT[name] ?? USUAL_HEIGHT },
  (tk, dark) => ({ about: D.about, note, ...measuredScene(chat)(tk, dark) }));
for (const [name, sample] of Object.entries(LIST)) scene(name, D.note[name], (tk, dark) => talkChat(tk, dark, sample));
scene("07_topic", D.note["07_topic"], (tk, dark) => talkChat(tk, dark, { said: "topic", topic: true, name: D.asks.letter.session, asks: [["letter", 3]], opened: "letter", words: { from: D.brief } }));

const CARD_WORDS = { "card.blocked": D.card.waits, "card.stuck": D.card.works, "card.done": D.card.settled, "card.news": D.card.count };
const FIELD_MIN_W = 180, FIELD_PX = 10, ABOVE_BUTTONS = 6;
const typedAnswer = InputState.new({ placeholder: D.words["asks.own"], value: D.own.short });
const field = (tk) => h_flex().flex_1().min_w(FIELD_MIN_W).h(BTN).px(FIELD_PX).items_center().rounded(tk.size.r).bg(tk.color.raise)
  .child(Input.new(typedAnswer).flex_1().min_w(0).text_size(12).text_color(tk.color.fg));

function cardButtons(tk, x, answering) {
  const act = (id, kind, label) => button(`pb-card-${id}-${x.id}`, label, { kind, onClick: () => {} }, tk);
  const open = act("open", "ghost", tk.text["asks.open"]);
  if (x.card.state !== "blocked") return [act("open", "plain", tk.text["asks.open"])];
  if (!answering) return [act("reply", "primary", tk.text["talks.reply"]), open];
  return [...D.asks.letter.options.map((o, i) => act(`o${i}`, i ? "plain" : "primary", o)), field(tk), open];
}

function cardChat(tk, dark, answering) {
  const c = talkChat(tk, dark, { said: "cards", words: CARD_WORDS });
  c.row = (x, live, pre, measuring) => {
    const row = Chat.prototype.row.call(c, x, live, pre, measuring);
    if (x.kind !== "report") return row;
    const name = nodeWithName(nodeOf(row), x.card.name);
    name.kids.push(nodeOf(buttonsRow(cardButtons(live, x, answering)).pt(ABOVE_BUTTONS)));
    return row;
  };
  return c;
}

function nodeWithName(node, name) {
  const holds = (n) => (n.kids ?? []).some((k) => k.text === name || holds(k));
  let at = node;
  for (let next = node; next; next = (at.kids ?? []).find((k) => k.kids && holds(k))) {
    at = next;
    if (at.css.get("flex-direction") === "column" && at.kids.length > 1) return at;
  }
  return at;
}

scene("12_cards", D.note["12_cards"], (tk, dark) => cardChat(tk, dark, false));
scene("13_cards_answer", D.note["13_cards_answer"], (tk, dark) => cardChat(tk, dark, true));
