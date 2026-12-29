import { Conversation, feedAsync } from "../conversation.js";
import { LogTail } from "../tail.js";
import { ownWords, offOf } from "../whole-log.js";
import { workFolds } from "../turns.js";

export const PAGE_BYTES = 1_000_000;
export const TURN_BYTES_MAX = 4_000_000;
export const NEAR_BYTES = 2_000_000;

const questionsOf = (chat) => (chat.texts?.items ?? []).filter(ownWords).map((x) => offOf(x.id));

export function pageEnd(from, questions, limit) {
  const want = from + PAGE_BYTES;
  if (limit <= want) return limit;
  const within = questions.findLast((off) => off > from && off <= want);
  if (within !== undefined) return within;
  const next = Math.min(limit, questions.find((off) => off > want) ?? limit);
  return next <= from + TURN_BYTES_MAX ? next : want;
}

export function pageStart(off, questions, said = questions) {
  if (off <= PAGE_BYTES) return 0;
  const at = questions.findLastIndex((q) => q <= off);
  return [questions[at - 1], questions[at]].find((q) => q !== undefined && off - q <= PAGE_BYTES)
    ?? said.find((s) => s <= off && off - s <= PAGE_BYTES) ?? off;
}

const built = (chat, tail, cx) => feedAsync(new Conversation(chat.kind), tail.records, () => cx.sleep(0));

const partOf = (chat, tail, conv) => ({ tail, conv, cut: !questionsOf(chat).includes(tail.end) });

const lastTurnOf = (far) => (far.cut ? far.conv.items.at(-1)?.id : undefined);

async function readFar(chat, off, cx) {
  const questions = questionsOf(chat), { path, run, start } = chat.tail;
  const tail = new LogTail(run);
  const said = (chat.texts?.items ?? []).map((x) => offOf(x.id));
  tail.openAt(path, pageStart(off, questions, said));
  if (!(await tail.laterTo(pageEnd(off, questions, start)))) return null;
  return partOf(chat, tail, await built(chat, tail, cx));
}

async function joinTail(chat, far, cx) {
  const { tail } = chat;
  chat.building = true;
  try {
    tail.joinBefore(far.tail);
    const conv = await built(chat, tail, cx);
    if (chat.far !== far) return;
    chat.conv = conv;
    chat.far = null;
  } finally {
    chat.building = false;
  }
}

async function readLater(chat, far, cx) {
  const limit = chat.tail.start, shownOpen = lastTurnOf(far);
  if (!(await far.tail.laterTo(pageEnd(far.tail.end, questionsOf(chat), limit)))) return false;
  if (chat.far !== far) return true;
  if (far.tail.end >= limit) await joinTail(chat, far, cx);
  else await chat.redrawFar(far, cx);
  chat.keepTurnOpen(shownOpen);
  return true;
}

export const itemsHeld = ({ far, conv }) => [...(far?.conv.items ?? []), ...(conv?.items ?? [])];

export const farMethods = {
  shownPart() {
    return this.far ?? this;
  },

  lastTurnOpen() {
    if (this.far) return this.far.cut;
    const busy = this.busy();
    return busy === "working" || busy === "blocked";
  },

  shownStatus() {
    if (!this.far) return this.status();
    return this.far.cut ? "working" : "idle";
  },

  newJump() {
    this.jump = (this.jump ?? 0) + 1;
    return this.jump;
  },

  leaveFar() {
    if (!this.far) return;
    this.far = null;
    this.range = null;
  },

  toNewest() {
    this.newJump();
    this.leaveFar();
    this.pinned = true;
    this.stick = true;
  },

  async reach(off, stillWanted, cx) {
    const { start } = this.tail;
    if (off >= start) { this.leaveFar(); return; }
    this.pinned = false;
    if (start - off <= NEAR_BYTES) {
      this.leaveFar();
      await this.earlierPage(cx, off);
      return;
    }
    const covered = this.far && off >= this.far.tail.start && off < this.far.tail.end;
    if (!covered) await this.openFar(off, stillWanted, cx);
  },

  async openFar(off, stillWanted, cx) {
    const { path } = this.tail;
    this.loadingEarlier = true;
    cx.notify();
    try {
      const far = await readFar(this, off, cx);
      if (!far || !stillWanted() || path !== this.tail.path) return;
      this.far = far;
      this.range = null;
      this.endDrawn = false;
      this.laterFailed = false;
      this.wakeUp();
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      this.loadingEarlier = false;
      cx.notify();
    }
  },

  async redrawFar(far, cx) {
    const conv = await built(this, far.tail, cx);
    if (this.far === far) this.far = partOf(this, far.tail, conv);
  },

  keepTurnOpen(id) {
    if (id === undefined) return;
    const fold = workFolds(this.shownPart().conv?.items ?? [], this.lastTurnOpen()).find((f) => f.last === id || f.hidden.has(id));
    if (fold) this.workOpen.add(fold.id);
  },

  loadLater(cx) {
    const { far } = this;
    if (!far || this.loadingLater || this.loadingEarlier || this.building) return;
    this.loadingLater = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let moved = false;
      try {
        moved = await readLater(this, far, cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.loadingLater = false;
        this.endDrawn = false;
        this.laterFailed = !moved;
        if (this.anchor && Date.now() < this.anchor.until) this.reanchor = true;
        cx.notify();
      }
    });
  },

  farEndShown() {
    return Boolean(this.far && this.endDrawn && !this.laterFailed);
  },

  watchFar(cx) {
    if (this.shown && this.farEndShown()) this.loadLater(cx);
  },
};
