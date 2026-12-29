import { openOverlay, closeOverlay, settings } from "herdr";
import { STRIPE, TIP } from "./stripe.js";

export const TIP_DELAY = 400;
export const TIP_LIFE = 4000;

export function tipOrigin(anchor, rowHeight, zoom) {
  const z = zoom > 0 ? zoom : 1;
  return { x: anchor.x - (TIP.width + TIP.gap) * z, y: anchor.y + ((STRIPE.button - rowHeight) / 2) * z };
}

export function stripeTips(view, rowHeight) {
  view.tipSeq ??= 0;
  const hide = () => {
    if (view.tipOverlay) closeOverlay(view.tipOverlay);
    view.tipOverlay = null;
  };
  const end = () => {
    view.tipSeq += 1;
    view.tipHover = null;
    hide();
  };
  const show = (item, seq, cx) => {
    const anchor = view.tipAnchor;
    if (seq !== view.tipSeq || view.tipHover !== item.id || !anchor || anchor.id !== item.id || view.tipOverlay) return;
    const overlay = openOverlay({ mod: "patchbay-tabs", kind: "window", frame: "none", width: TIP.width, height: rowHeight,
      at: tipOrigin(anchor, rowHeight, settings().zoom), props: { tip: item.label, key: item.key ?? null } });
    view.tipOverlay = overlay;
    cx.timer.after(TIP_LIFE, () => {
      if (view.tipOverlay === overlay) end();
    });
  };
  return {
    place: (item, e) => {
      if (!e?.position || !e.local_position) return;
      view.tipAnchor = { id: item.id, x: e.position.x - e.local_position.x, y: e.position.y - e.local_position.y };
    },
    press: end,
    hover: (item, hovered, cx) => {
      if (!hovered) {
        if (view.tipHover === item.id) end();
        else hide();
        return;
      }
      view.tipHover = item.id;
      view.tipSeq += 1;
      const seq = view.tipSeq;
      cx.timer.after(TIP_DELAY, (acx) => show(item, seq, acx));
    },
  };
}
