import { InputState } from "gpui-base";
import { props, setShared, closeOverlay } from "herdr";
import { parkAskView } from "../ui/park-ask.js";
import { tok, PARK_REQ } from "./shared.js";
import { focusWhenShown } from "./focus.js";

const sessionOf = (s) => (s && typeof s === "object" && typeof s.id === "string" && s.id ? s : null);

export const parkAskMethods = {
  initPark(cx) {
    const p = props() ?? {};
    const reason = InputState.new({ placeholder: "" });
    reason.on("submit", (_e, cx) => this.parkSet(cx));
    this.pa = { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, session: sessionOf(p.session), inputs: { reason }, focus: "reason" };
    focusWhenShown(cx, () => reason);
  },

  parkSet() {
    const s = this.pa.session;
    if (s) setShared(PARK_REQ, { at: Date.now(), id: s.id, kind: "park", reason: this.pa.inputs.reason.value().trim() });
    closeOverlay(props().overlay);
  },

  parkKeys(e, cx) {
    if (e.keystroke !== "escape") return;
    closeOverlay(props().overlay);
    cx.stop_propagation();
  },

  renderPark() {
    const pa = this.pa;
    const s = pa.session ?? {};
    const m = { id: s.id, name: s.name ?? "", state: s.state ?? "idle", program: s.program ?? null, inputs: pa.inputs, focus: pa.focus };
    return parkAskView(m, tok(pa.dark, pa.density), pa.lang, {
      keys: (e, cx) => this.parkKeys(e, cx),
      close: () => closeOverlay(props().overlay),
      set: (cx) => this.parkSet(cx),
    });
  },
};
