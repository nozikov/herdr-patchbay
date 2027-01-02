export const IDEAS_KEYS = "pb_ideas";
export const EDIT_KEYS = "pb_idea_edit";

const ARROWS = new Map([["up", -1], ["down", 1]]);

function editKey(v, k, cx) {
  if (k !== "escape") return false;
  v.h.cancel(cx);
  return true;
}

function pickKey(v, k, cx) {
  if (k === "escape") v.h.closeProject(cx);
  return k === "escape" || ARROWS.has(k);
}

const ON_IDEA = new Map([
  ["tab", (v, cx) => v.h.edit(v.cur, cx)],
  ["cmd-enter", (v, cx) => !v.cur.work && (!v.ui.typed() || v.ui.finding) && v.h.issue(v.cur, cx)],
]);

function actKey(v, k, cx) {
  if (!ON_IDEA.has(k) || !v.cur || v.ui.marked) return false;
  return ON_IDEA.get(k)(v, cx) !== false;
}

function listKey(v, k, cx) {
  if (k === "escape") v.h.escape(cx);
  else if (ARROWS.has(k)) v.h.move(ARROWS.get(k), cx);
  else return actKey(v, k, cx);
  return true;
}

function keyMode(ui) {
  if (ui.editing) return editKey;
  return ui.picking ? pickKey : listKey;
}

export function removeKey(v, cx) {
  const row = v.ui.marked ? null : v.cur;
  if (v.ui.picking || v.ui.typed()) cx.propagate?.();
  else if (row || v.ui.marked) v.h.remove(row, cx);
}

export function ideaKeys(v, e, cx) {
  if (keyMode(v.ui)(v, e.keystroke ?? e.key, cx)) cx.stop_propagation();
}
