import { marksOf, dotWindow, markInView, previousMark } from "../marks.js";
import { offOf } from "../whole-log.js";
import { DOTS_MAX, DOT_STEP } from "../ui/nav.js";
import { boundOnce, inFieldsOf, keysIn } from "./keys.js";

const DOTS_ROOM_PX = 120, WHEEL_PER_DOT = 24;

const KEYS = [["cmd-f", "pb_chat_find"], ["alt-up", "pb_chat_up"], ["alt-cmd-down", "pb_chat_end"]];
const FIND_KEYS = [["escape", "pb_chat_find_close"], ["shift-enter", "pb_chat_find_prev"], ["up", "pb_chat_find_prev"], ["down", "pb_chat_find_next"], ["cmd-g", "pb_chat_find_next"], ["cmd-shift-g", "pb_chat_find_prev"]];
const everywhereIn = (context) => [context, ...inFieldsOf(context)];

export const bindNavKeys = boundOnce([...keysIn(everywhereIn("pb_chat"), KEYS), ...keysIn(everywhereIn("pb_chat_find"), FIND_KEYS)]);

export const navMethods = {
  marks() {
    const said = this.whole();
    if (this.marksKept?.said !== said) {
      const list = this.side ? [] : marksOf(said);
      this.marksKept = { said, list, ids: new Set(list.map((m) => m.id)) };
    }
    return this.marksKept;
  },

  viewMark(rows) {
    if (this.navAt) return { id: this.navAt, startSeen: true };
    const view = markInView(rows, this.pinned ? rows.length - 1 : this.range?.start ?? rows.length - 1, this.marks().ids);
    if (view.id === null) return { id: this.markAbove(), startSeen: false };
    return this.pinned ? { ...view, startSeen: false } : view;
  },

  markAbove() {
    const start = this.shownPart().tail?.start ?? 0;
    return this.marks().list.findLast((m) => offOf(m.id) < start)?.id ?? null;
  },

  dotsShown(rows) {
    const { list } = this.marks();
    const room = Math.max(1, Math.min(DOTS_MAX, Math.floor(((this.listH || DOTS_ROOM_PX * 4) - DOTS_ROOM_PX) / DOT_STEP)));
    const now = this.viewMark(rows).id;
    return { marks: dotWindow(list, now, this.dotShift ?? 0, room).marks, total: list.length, now, hovered: this.dotOver ?? null };
  },

  wheelDots(y) {
    this.dotWheel = (this.dotWheel ?? 0) - y;
    const steps = Math.trunc(this.dotWheel / WHEEL_PER_DOT);
    if (!steps) return false;
    this.dotWheel -= steps * WHEEL_PER_DOT;
    const most = this.marks().list.length;
    this.dotShift = Math.max(-most, Math.min(most, (this.dotShift ?? 0) + steps));
    return true;
  },

  overDot(id, cx) {
    if ((this.dotOver ?? null) === id) return;
    this.dotOver = id;
    cx.notify();
  },

  toMark(id, cx) {
    this.dotOver = null; this.dotShift = 0;
    cx.spawn((acx) => this.goTo(id, acx));
    cx.notify();
  },

  upMark(rows = this.rows()) {
    return previousMark(this.marks().list, this.viewMark(rows));
  },

  goUp(cx) {
    const mark = this.upMark();
    if (mark) this.toMark(mark.id, cx);
  },

  goEnd(cx) {
    this.navAt = null; this.dotShift = 0;
    this.toNewest();
    this.placeSeen();
    cx.notify();
  },

  forgetNav() {
    this.navAt = null; this.dotShift = 0; this.dotOver = null;
  },
};
