import { props, openOverlay, closeOverlay, settings, shared, setShared, home } from "herdr";
import { peekView, PEEK_MARGIN } from "../ui/peek.js";
import { peekModel, peekRow } from "../lib/peek.js";
import { queuePeek } from "../lib/queue-view.js";
import { glyphOf } from "../lib/glyph.js";
import { startedOf } from "../lib/coordinator.js";
import { t } from "../lib/i18n.js";
import { tok } from "./shared.js";

export const PEEK_W = 300;
export const PEEK_GAP = 12;
export const ROW_TO_EDGE = 6;
export const PEEK_DELAY_MS = 500;
export const PEEK_GRACE_MS = 250;
export const PEEK_IN = "patchbay.peek.in";
export const PEEK_CLOSED = "patchbay.peek.closed";

const sameAndNewer = (mark, ticket) => mark?.id === ticket.id && (mark.at ?? 0) >= ticket.at;
const pointerOnCard = (ticket) => sameAndNewer(shared(PEEK_IN), ticket);
const closedSince = (ticket) => sameAndNewer(shared(PEEK_CLOSED), ticket);

const zoomOf = () => Number(settings()?.zoom) || 1;

export function rowRect(e, zoom = 1) {
  const local = e?.local_position, at = e?.position, box = e?.bounds;
  if (!local || !at || !box) return null;
  return { x: (at.x - local.x) / zoom, y: (at.y - local.y) / zoom, w: box.width / zoom, h: box.height / zoom };
}

export const peekMethods = {
  peekMove(row, e, cx) {
    if (this.peekMuted === row.sessionId || this.drag) return;
    if (this.peek?.id === row.sessionId && !closedSince(this.peek)) return;
    this.peekClose();
    const rect = rowRect(e);
    if (!rect) return;
    const ticket = { id: row.sessionId, row, rect, overlay: null, at: Date.now() };
    this.peek = ticket;
    cx.timer.after(PEEK_DELAY_MS, () => { if (this.peek === ticket) this.peekOpen(ticket); });
  },

  peekMute(id) {
    this.peekClose();
    this.peekMuted = id ?? null;
  },

  peekLeave(id, cx, rowLeft = false) {
    if (rowLeft && this.peekMuted === id) this.peekMuted = null;
    const ticket = this.peek;
    if (ticket?.id !== id) return;
    cx.timer.after(PEEK_GRACE_MS, () => { if (this.peek === ticket && !pointerOnCard(ticket)) this.peekClose(); });
  },

  peekClose() {
    if (this.peek?.overlay) closeOverlay(this.peek.overlay);
    this.peek = null;
  },

  peekOpen(ticket) {
    const { row } = ticket;
    const look = this.wtLook();
    const sessions = this.listed();
    if (row.queued) { this.peekShow(ticket, queuePeek(row.queued, this.queueShown(row.queued.worldId).lists[0]?.all ?? [], glyphOf({ key: row.queued.agent ?? this.config.defaultAgent }), (k, p) => t(look.lang, k, p)), look); return; }
    const session = sessions.find((s) => s.id === row.sessionId) ?? null;
    const tr = (k, p) => t(look.lang, k, p);
    const full = session ? { ...row, ...peekRow(session, this.config, tr) } : row;
    const led = session?.coordinates != null ? { ...session, started: startedOf(sessions, session.coordinates) } : session;
    const model = peekModel(led, full, tr, home() ?? "", { lang: look.lang });
    this.peekShow(ticket, model, look);
  },

  peekShow(ticket, model, look) {
    const { row, rect } = ticket, zoom = zoomOf();
    ticket.overlay = openOverlay({ mod: "patchbay", kind: "window", frame: "none", key: "pb-peek", width: PEEK_W,
      at: { x: Math.round(rect.x + rect.w + (ROW_TO_EDGE + PEEK_GAP - PEEK_MARGIN) * zoom), y: Math.round(rect.y - PEEK_MARGIN * zoom) },
      props: { role: "peek", id: row.sessionId, model, ...look } });
  },

  initPeek() {
    const p = props() ?? {};
    this.pk = { id: p.id ?? null, dark: p.dark !== false, density: p.density, model: p.model ?? { title: "", project: null, items: [] } };
  },

  renderPeek() {
    const pk = this.pk;
    return peekView(pk.model, tok(pk.dark, pk.density), (on) => this.peekCardHover(on));
  },

  peekCardHover(on) {
    const id = this.pk.id;
    if (on) { setShared(PEEK_IN, { id, at: Date.now() }); return; }
    setShared(PEEK_IN, null);
    setShared(PEEK_CLOSED, { id, at: Date.now() });
    closeOverlay(props().overlay);
  },
};
