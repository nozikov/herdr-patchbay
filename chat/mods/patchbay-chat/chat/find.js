import { InputState } from "gpui-base";
import { hitsOf } from "../find.js";
import { offOf } from "../whole-log.js";

const TYPED_SETTLE_MS = 150, ABOVE_HIT_SHARE = 0.35;

function nearest(chat, hits) {
  const rows = chat.rows(), seen = rows[Math.min(rows.length - 1, chat.range?.end ?? rows.length - 1)];
  const off = offOf(seen?.blk ?? seen?.id);
  const at = Number.isFinite(off) && !chat.pinned ? hits.findLastIndex((h) => offOf(h.item) <= off) : hits.length - 1;
  return at < 0 ? 0 : at;
}

function makeInput(chat) {
  const input = InputState.new({ placeholder: chat.tk.text["find.hint"] });
  input.on("submit", (e, cx) => chat.findStep(e?.shift ? -1 : 1, cx));
  input.on("change", (_e, cx) => chat.findTyped(cx));
  return input;
}

export const findMethods = {
  openFind(cx) {
    if (this.side || !this.conv) return;
    this.find ??= { input: makeInput(this), query: "", at: 0 };
    this.find.open = true;
    this.find.query = this.find.input.value();
    this.find.input.focus();
    this.textsSoon(cx);
    cx.notify();
  },

  closeFind(cx) {
    if (!this.find?.open) return;
    this.find.open = false;
    this.find.now = null;
    this.box.focus();
    cx.notify();
  },

  findTyped(cx) {
    const f = this.find, asked = f.input.value();
    f.asked = asked;
    cx.timer.after(TYPED_SETTLE_MS, (cx) => {
      if (f.asked !== asked || f.query === asked) return;
      f.query = asked;
      f.now = null;
      const hits = this.findHits();
      if (hits.length) this.goHit(nearest(this, hits), cx);
      cx.notify();
    });
  },

  findHits() {
    const f = this.find;
    if (!f?.open || !f.query) return [];
    const said = this.whole();
    if (f.said !== said || f.hitsFor !== f.query) Object.assign(f, { said, hitsFor: f.query, hits: hitsOf(said, f.query) });
    return f.hits;
  },

  findAt() {
    const hits = this.findHits(), now = this.find?.now;
    return now ? Math.max(0, hits.findIndex((h) => h.row === now.row && h.nth === now.nth)) : 0;
  },

  findStep(step, cx) {
    const hits = this.findHits();
    if (!hits.length) return;
    this.goHit(this.find.now ? (this.findAt() + step + hits.length) % hits.length : nearest(this, hits), cx);
  },

  goHit(at, cx) {
    const fromEnd = this.findHits().length - at, f = this.find, query = f.query;
    f.now = this.findHits()[at];
    cx.spawn(async (cx) => {
      if (!(await this.bringIn(f.now.item, cx)) || f.query !== query || !f.open) return;
      const hits = this.findHits(), hit = hits[hits.length - fromEnd];
      if (!hit) return;
      f.now = hit;
      this.unfolded.add(hit.item);
      this.showItem(hit.item, { row: hit.row, part: hit.part, above: Math.round((this.listH || 0) * ABOVE_HIT_SHARE) }, cx);
    });
    cx.notify();
  },

  lit() {
    return this.find?.open && this.find.query ? { query: this.find.query, now: this.find.now } : null;
  },
};
