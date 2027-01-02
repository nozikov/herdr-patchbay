import { closeGit } from "./git-window.js";
import { props, setShared } from "herdr";
import { SECTIONS } from "../ui/settings.js";
import { NEW_CLOSED, SETTINGS_CLOSED, IDEAS_CLOSED, HISTORY_CLOSED, FIND_CLOSED, TASKS_SEEN, WT_REQ } from "./shared.js";

function releaseStates(states) {
  const release = (v) => { if (typeof v?.release === "function") v.release(); };
  for (const st of Object.values(states ?? {})) {
    for (const v of Object.values(st)) {
      release(v);
      if (v && typeof v === "object" && typeof v.release !== "function") Object.values(v).forEach(release);
    }
  }
}

function closePopup(view, key) {
  const id = props()?.overlay;
  if (id) setShared(key, { id });
  for (const s of Object.values(view.ns?.inputs ?? {})) s.release();
  view.ns?.listScroll?.release();
}

function closeSettings(view) {
  const id = props()?.overlay;
  if (id) setShared(SETTINGS_CLOSED, { id });
  for (const s of SECTIONS) if (view.st?.states?.[s.id]) s.leave?.({ state: view.st.states[s.id] }, { closing: true });
  releaseStates(view.st?.states);
}

function closeIdeas(view) {
  const id = props()?.overlay;
  if (id) setShared(IDEAS_CLOSED, { id });
  view.iw?.input.release();
  view.iw?.find?.release();
  view.iw?.note?.release?.();
  view.iw?.scroll.release();
}

function closeHistory(view) {
  const id = props()?.overlay;
  if (id) setShared(HISTORY_CLOSED, { id });
  const hw = view.hw;
  if (!hw) return;
  hw.closed = true;
  hw.seq++;
  hw.pending = null;
  hw.input.release();
  hw.scroll.release();
  hw.handle?.release?.();
}

function closeFind(view) {
  const id = props()?.overlay;
  if (id) setShared(FIND_CLOSED, { id });
  const fd = view.fd;
  if (!fd) return;
  fd.closed = true;
  fd.done = true;
  fd.input?.release();
  fd.scroll?.release();
}

const CLOSERS = new Map([
  ["sidebar", (view) => { view.editing?.state.release(); }],
  ["child", (view) => {
    if (view.cw) view.cw.closed = true;
    view.cwTimer?.cancel();
  }],
  ["finish", (view) => {
    if (view.fw?.from) setShared(WT_REQ, { projectId: view.fw.from, at: Date.now() });
  }],
  ["tasks", (view) => {
    setShared(TASKS_SEEN, { at: Date.now(), id: props()?.overlay ?? null });
    view.tw?.find?.release();
    view.tw?.handle?.release();
  }],
  ["settings", closeSettings],
  ["ideas", closeIdeas],
  ["git", closeGit],
  ["history", closeHistory],
  ["find", closeFind],
  ["secretAsk", (view) => view.secretNoteClosed()],
  ["new", (view) => closePopup(view, NEW_CLOSED)],
]);

export function closeView(view) {
  CLOSERS.get(view.role)?.(view);
}
