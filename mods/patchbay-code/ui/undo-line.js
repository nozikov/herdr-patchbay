import { div } from "gpui-kit";
import { actOf, quietLine } from "./quiet-line.js";
import { iconButton } from "./changes.js";

const WORDS = Object.freeze({ offered: "undoOffered", changed: "undoChanged", failed: "undoFailed" });

function refusedActs(tab, tk) {
  const T = tk.text, close = iconButton("code-undo-close", "x", T.undoClose, (_e, cx) => tab.dismissUndo(cx), tk);
  if (!tab.undo.lines) return [close];
  return [actOf(tk)("code-undo-copy", tab.copied === "undo" ? T.copied : T.undoCopy, (cx) => tab.copyCancelled(cx)), close];
}

export function undoLine(tab, tk) {
  const U = tab.undo, T = tk.text;
  if (!U) return null;
  const acts = U.state === "offered" ? [actOf(tk)("code-undo-back", T.undoBack, (cx) => tab.undoRollback(cx))] : refusedActs(tab, tk);
  return div().id("code-undo").absolute().top(U.y).left(U.x).w(U.width)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_hover((on) => tab.holdUndo(on))
    .child(quietLine("code-undo-line", T[WORDS[U.state]], acts, tk));
}
