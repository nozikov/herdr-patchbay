import { div, h_flex, svg, nodeOf } from "../dom-stub.mjs";
import { modImp } from "./kit.mjs";

const CHAT_MOD = "patchbay-chat";
const { button } = await modImp(CHAT_MOD, "ui/question-form.js");
const { subStrip } = await modImp(CHAT_MOD, "ui/subagents.js");
const { inMiddle, words } = await modImp(CHAT_MOD, "ui/blocks.js");

const ICONS = "mods/patchbay/icons";
const BEFORE_THE_SWITCH = 12, BUTTONS_GAP = 6;
const RUNNING = "running";
const idle = () => {};
const patchbayIcon = (tk, name, color) => svg(`${ICONS}/${name}.svg`).size(tk.size.icon).flex_none().text_color(color);

function nodeWith(node, id) {
  if (node.id === id) return node;
  for (const kid of node.kids ?? []) {
    const found = nodeWith(kid, id);
    if (found) return found;
  }
  return null;
}

const mark = (tk, name) => inMiddle(div().size(tk.size.icon)).child(patchbayIcon(tk, name, tk.color.fg3));

const openTopic = (tk, id) => button(`pb-talk-open-${id}`, tk.text["asks.open"], { kind: "ghost", onClick: idle }, tk);

const COUNTED_AS_SUBAGENTS = { title: "talks.title", "running.one": "talks.running.one", "running.few": "talks.running.few", "running.many": "talks.running.many", done: "talks.resting" };
const asTalks = (tk) => ({ ...tk, text: { ...tk.text, ...Object.fromEntries(Object.entries(COUNTED_AS_SUBAGENTS).map(([sub, talk]) => [`subs.${sub}`, tk.text[talk]])) } });

export function talksStrip(tk, talks, open) {
  const key = "talks", tasks = talks.map((talk) => ({ ...talk, status: talk.icon ? "resting" : RUNNING }));
  const strip = subStrip({ subagents: () => tasks, subKey: () => key, subOpen: new Set(open ? [key] : []), busy: () => null }, asTalks(tk));
  if (!open) return strip;
  for (const talk of talks) {
    const row = nodeWith(nodeOf(strip), `pb-sub-${talk.id}`);
    if (talk.icon) row.kids[0] = nodeOf(mark(tk, talk.icon));
    if (!talk.unborn) row.kids.push(nodeOf(openTopic(tk, talk.id)));
  }
  return strip;
}

export function withAnswerButtons(root, tk, asks, opened) {
  for (const { id, answer } of asks) {
    const row = id === opened || answer ? null : nodeWith(nodeOf(root), `pb-ask-${id}`);
    if (row) row.kids.splice(-1, 0, nodeOf(button(`pb-ask-reply-${id}`, tk.text["talks.reply"], { kind: "plain", onClick: idle }, tk)));
  }
  return root;
}

export function withWayBack(header, tk) {
  const back = button("pb-chat-back", tk.text["talks.back"], { kind: "plain", onClick: idle }, tk);
  nodeOf(back).kids.unshift(nodeOf(patchbayIcon(tk, "chevron-left", tk.color.fg3)));
  const [name] = nodeOf(header).kids;
  nodeOf(header).kids.splice(0, 1, nodeOf(back), name, nodeOf(words(tk.text["talks.from"], 12, tk.color.fg3).mr(BEFORE_THE_SWITCH)));
  return header;
}

export const buttonsRow = (children) => h_flex().w_full().flex_wrap().gap(BUTTONS_GAP).items_center().children(children);
export { button };
