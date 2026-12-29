import { shared, setShared } from "herdr";
import { firstUnseen, remember } from "../place.js";
import { offOf } from "../whole-log.js";
import { sessionOfPath } from "../queue.js";
import { SEEN } from "./shared.js";

const HOLD_MS = 3000;
const LOADING_WAIT_TRIES = 50, LOADING_WAIT_MS = 100;

const lastId = (chat) => chat.conv?.items?.at(-1)?.id ?? null;
const firstRowOf = (rows, id) => rows.findIndex((r) => r.blk === id || r.id === id);

function lastOnScreen(chat) {
  if (chat.pinned || !chat.range) return lastId(chat);
  const ids = new Set(chat.conv.items.map((x) => x.id)), rows = chat.rows();
  for (let i = Math.min(rows.length, chat.range.end) - 1; i >= Math.max(0, chat.range.start); i--) {
    const r = rows[i];
    if (ids.has(r.blk)) return r.blk;
    if (ids.has(r.id)) return r.id;
  }
  return lastId(chat);
}

function keepSeen(chat, id) {
  const session = sessionOfPath(chat.tail?.path);
  if (!session || !id) return;
  const map = shared(SEEN);
  if (map?.[session]?.id === id) return;
  setShared(SEEN, remember(map ?? {}, session, id, Date.now()));
}

async function untilNoPageLoads(chat, cx) {
  for (let n = 0; n < LOADING_WAIT_TRIES && (chat.loadingEarlier || chat.loadingLater || chat.building); n++) await cx.sleep(LOADING_WAIT_MS);
}

export const placeMethods = {
  placeOpen(cx) {
    if (this.side || !this.conv) return;
    const session = sessionOfPath(this.tail?.path);
    const seen = session ? shared(SEEN)?.[session]?.id : null;
    if (this.tail?.short && !this.conv.items.some((x) => x.id === seen)) return;
    this.placeDue = false;
    this.newAt = firstUnseen(this.conv.items, seen);
    if (this.newAt == null) return;
    this.pinned = false;
    this.anchor = { id: "new", until: Date.now() + HOLD_MS, hold: "place" };
    this.reanchor = true;
    cx.notify();
  },

  placeShown(cx) {
    if (this.placeDue) { this.placeOpen(cx); return; }
    if (this.side || lastId(this) === this.leftLast) return;
    if (this.leftPinned !== false) { this.placeOpen(cx); return; }
    this.newAt ??= firstUnseen(this.conv?.items, this.leftLast);
    cx.notify();
  },

  placeTick(cx) {
    if (this.side || this.far || !this.shown || this.pinned || this.newAt == null || !this.range) return;
    if (this.anchor && Date.now() < this.anchor.until) return;
    if (this.range.end < this.rows().length) return;
    this.pinned = true;
    this.stick = true;
    this.placeSeen();
    cx.notify();
  },

  placeTurnEnd() {
    if (!this.side && this.shown && this.pinned && this.conv) keepSeen(this, lastId(this));
  },

  placeSeen() {
    if (this.side) return;
    this.newAt = null;
    this.placeLetGo();
    keepSeen(this, lastId(this));
  },

  placeLetGo() {
    this.anchor = null; this.navAt = null; this.dotShift = 0;
  },

  placeLeave() {
    if (this.side || !this.shown || !this.conv) return;
    this.leftLast = lastId(this);
    this.leftPinned = this.pinned;
    if (!this.far) keepSeen(this, lastOnScreen(this));
  },

  placeForget() {
    this.newAt = null; this.anchor = null; this.listWas = null; this.far = null;
    this.forgetNav(); this.forgetTexts();
    if (this.find) this.find.open = false;
    this.placeDue = true; this.leftLast = null; this.leftPinned = null;
  },

  async bringIn(id, cx) {
    const addr = this.addr, jump = this.newJump();
    const stillWanted = () => addr === this.addr && jump === this.jump;
    await untilNoPageLoads(this, cx);
    if (!stillWanted()) return false;
    if (this.pinned && this.tail.start > offOf(id)) keepSeen(this, lastId(this));
    await this.reach(offOf(id), stillWanted, cx);
    if (!stillWanted()) return false;
    if (this.loadedAs(id)) return true;
    this.say(this.tk.text.notLoaded);
    cx.notify();
    return false;
  },

  showItem(id, spot, cx) {
    const item = this.loadedAs(id);
    this.openWorkOf(item);
    const rows = this.rows();
    const row = rows.find((r) => r.id === spot.row) ?? rows[firstRowOf(rows, item)];
    if (!row) return;
    this.pinned = false; this.stick = false;
    this.anchor = { id: row.id, part: spot.part ?? 0, above: spot.above ?? 0, until: Date.now() + HOLD_MS, hold: "place" };
    this.reanchor = true;
    cx.notify();
  },

  async goTo(id, cx) {
    if (this.side || !(await this.bringIn(id, cx))) return;
    this.showItem(id, {}, cx);
    this.navAt = id;
  },
};
