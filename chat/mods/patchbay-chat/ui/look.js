export const COLUMN = 672;
export const SANS = "Inter", MONO = "JetBrains Mono";
export const LIST_PT = 8;
export const PX = 18, SIDE_PX = 12;
export const CHAR_W = 6.8, ACT_PAD = 4, ACT_TEXT_GAP = 8, ACTED_MS = 2500;
export const BTN = 28, TEXT_ROW = 36, BOX_TEXT_PX = 12;
export const ACT = 22, ACT_GAP = 2, BAND_IN = 4, ACT_ROW = BAND_IN + ACT, GAP = 16;
export const QUIET_PY = 1, QUIET_INK_INSET = { top: 5, bottom: 6 };
export const FOLD = 20, FOLD_TALL = 28, LINE_H = 21;
export const NOTE_WHOLE_CHARS = 500, NOTE_FOLD = 4;
export const CARD_PX = 12, CARD_PY = 10, CARD_COPY_IN = 8, CARD_COPY = 24, CARD_COPY_W = CARD_COPY + CARD_COPY_IN + CARD_PX + 2;
export const CARD_CHROME = 34, CARD_INSETS = CARD_PX + CARD_COPY_W;
const WORDS_FROM = { agent: LINE_H, user: LINE_H, quote: CARD_CHROME + LINE_H / 4 };
export const wordsNotLaidOut = (x, height) => Object.hasOwn(WORDS_FROM, x?.kind ?? "") && Boolean(String(x.text ?? "").trim()) && height < WORDS_FROM[x.kind];

export const HEAD_PR = 4, DIAGRAM_MAX_H = 480;
export const HEAD_BUTTON_GAP = 5, HEAD_BUTTON_PX = 6;
export const copyWidth = (T, iconSize) => Math.ceil(Math.max(String(T.copy).length, String(T.copied).length) * CHAR_W) + iconSize + HEAD_BUTTON_GAP + 2 * HEAD_BUTTON_PX;
export function fitPicture(e, room) {
  const w = Math.max(1, Math.min(e.w, room));
  const h = e.h * (w / e.w);
  return h <= DIAGRAM_MAX_H ? { w, h } : { w: w * (DIAGRAM_MAX_H / h), h: DIAGRAM_MAX_H };
}
export const CANVAS_PAD = 12, DIAGRAM_MIN_ROOM = 120;
export const diagramRoom = (chat) => { const g = chat.gutter(); return Math.max(DIAGRAM_MIN_ROOM, Math.min(chat.width, COLUMN + 2 * g) - 2 * g - 2 * CANVAS_PAD); };
export const THUMB = 72, THUMB_GAP = 4;
export const icon = (name) => `mods/patchbay-chat/icons/${name}.svg`;
export const chevron = (open) => icon(open ? "chevron-down" : "chevron-right");
export const tint = (tk) => {
  const t = tk.tint ?? {}, c = tk.color;
  return { ...t, wait: t.wait ?? `${c.wait}24`, run: t.run ?? `${c.run}24`, add: t.add ?? `${c.done}24`, del: t.del ?? `${c.wait}24`, found: t.found ?? `${c.run}4d`, foundNow: t.foundNow ?? `${c.run}99` };
};
export const rBox = (tk) => tk.size.rBox ?? 10;
export const DIFF_LINES = 14, DIFF_H = 17;
export function diffShown(diff) {
  const del = diff?.del ?? [], add = diff?.add ?? [];
  const keepDel = Math.min(del.length, Math.max(DIFF_LINES / 2, DIFF_LINES - add.length));
  const keepAdd = Math.min(add.length, DIFF_LINES - keepDel);
  return { del: del.slice(0, keepDel), add: add.slice(0, keepAdd), more: del.length + add.length - keepDel - keepAdd + (diff?.more ?? 0) };
}
export const diffLines = (steps) => (steps ?? []).reduce((n, s) => {
  if (!s.diff) return n;
  const d = diffShown(s.diff);
  return n + d.del.length + d.add.length + (d.more ? 1 : 0);
}, 0);
