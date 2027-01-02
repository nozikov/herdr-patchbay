import { v_flex, h_flex } from "gpui-base";
import { elapsed, talksCount } from "../phrases.js";
import { isWorking, talkLook } from "../talks.js";
import { glyph, onPress, words } from "./blocks.js";
import { BTN } from "./look.js";
import { led } from "./led.js";
import { button } from "./question-form.js";
import { scrollBox } from "./scroll-box.js";
import { quietStrip, stripHead, stripRow } from "./quiet-strip.js";

const ROWS_SEEN = 4, BACK_PX = 10, BEFORE_THE_SWITCH = 8;
const MARK_OF = {
  run: (tk, id) => led(tk.color.run, true, `talk:${id}`),
  wait: (tk) => led(tk.color.wait),
};
const markOf = (tk, name, id) => (Object.hasOwn(MARK_OF, name) ? MARK_OF[name](tk, id) : glyph(tk, name, tk.color.fg3));

function talkRow(chat, tk, talk) {
  const c = tk.color, look = talkLook(tk.text, talk), working = isWorking(talk);
  return stripRow(tk, `pb-talk-${talk.id}`, { mark: markOf(tk, look.mark, talk.id), title: talk.name, ink: working ? c.fg : c.fg2, under: look.words,
    time: working && talk.since ? words(elapsed(Date.now() - talk.since), 11, c.fg3) : null })
    .flex_none().child(button(`pb-talk-open-${talk.id}`, tk.text["asks.open"], { kind: "ghost", onClick: () => chat.openTalk(talk) }, tk));
}

export function talksStrip(chat, tk) {
  const talks = chat.quietTalks();
  if (!talks.length) return null;
  const running = talks.filter(isWorking), resting = talks.filter((talk) => !isWorking(talk)), open = !chat.talksFolded();
  const mark = running.length ? markOf(tk, "run", running[0].id) : glyph(tk, "comment", tk.color.fg3);
  const strip = quietStrip(tk, "pb-talks", stripHead(tk, "pb-talks-head", { mark, title: tk.text["talks.title"], count: talksCount(running.length, resting.length, tk.text, tk.lang),
    busy: running.length > 0, open, press: () => chat.foldTalks(open) }));
  return open ? strip.child(scrollBox("pb-talks-list", tk.size.row2 * ROWS_SEEN, v_flex().pb(4)
    .children([...running, ...resting].map((talk) => talkRow(chat, tk, talk))))) : strip;
}

export function wayBack(chat, tk) {
  const lead = chat.coordinatorOfTalk(), c = tk.color;
  if (!lead) return null;
  const back = h_flex().id("pb-chat-back").flex_none().h(BTN).px(BACK_PX).gap(4).items_center().rounded(tk.size.r).bg(c.raise).cursor_pointer()
    .hover((over) => over.opacity(0.85)).on_click(onPress(() => chat.openTalk(lead)))
    .children([glyph(tk, "chevron-left", c.fg3), words(tk.text["talks.back"], 12, c.fg).font_weight(500)]);
  return { back, from: words(tk.text["talks.from"], 12, c.fg3).mr(BEFORE_THE_SWITCH) };
}
