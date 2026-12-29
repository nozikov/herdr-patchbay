import { View } from "gpui-kit";
import { props, shared, focused } from "herdr";
import { uiOf } from "./lib.js";
import { VIEW_KEY, linkTarget } from "./lib/text.js";
import { registerTab, bindTab, unregisterTab } from "./session.js";
import { loadTab, watchTab, gotoTab } from "./load.js";
import { pageSoon, pageAlive } from "./page.js";
import { openPage } from "./page-view.js";
import { codeTabView } from "./ui/code-tab.js";
import { openCode } from "./open.js";
import { goTo, closeLookup, mouseUp, keyDown, designArea } from "./jump.js";
import { showChange, stepChange, closeChange, rollbackChange, showDiff } from "./changes.js";
import { undoRollback, holdUndo, expireUndo, dismissUndo, copyCancelled } from "./undo.js";

const uiNow = () => uiOf(shared("patchbay.ui"));

export default class Code extends View {
  init(initial, cx) {
    const given = { ...initial, ...props() };
    Object.assign(this, { path: typeof given.path === "string" ? given.path : "", root: given.root ?? "", on: given.on ?? null, line: given.line,
      initialView: Number.isInteger(given.line) && given.line > 0 ? "source" : null,
      code: null, view: null, fileError: null, lookup: null, head: null, mark: null, parts: null,
      generation: 0, gen: 0, copied: null, closed: false, watch: null, wasFocused: false,
      request: 0, area: null, topLine: null, changes: [], change: null, undo: null, lineCount: 0,
      page: false, shown: null, drawnFrom: null, dark: uiNow().dark, pageFocus: cx.focus_handle(), pageHeld: false });
    this.rel = this.path.startsWith(`${this.root}/`) ? this.path.slice(this.root.length + 1) : this.path;
    this.project = this.root.split("/").pop() ?? "";
    if (!this.path) { this.fileError = "gone"; return; }
    registerTab(this, given);
    cx.spawn(cx => watchTab(this, cx));
    cx.spawn(cx => loadTab(this, cx));
    cx.timer.every(150, cx => { bindTab(this); gotoTab(this, cx); this.followTheme(cx); this.holdPage(cx); pageAlive(this, cx); expireUndo(this, cx); });
  }

  setView(view, cx) {
    if (!this.view || !["preview", "source"].includes(view)) return;
    this.view = view;
    try { globalThis.localStorage?.setItem(VIEW_KEY(this.path), view); } catch {}
    pageSoon(this, cx);
    cx.notify();
  }

  holdPage(cx) {
    const holds = this.wasFocused && this.page && this.view === "preview";
    if (!holds) this.pageHeld = false;
    if (!holds || this.pageHeld) return;
    if (this.pageFocus.is_focused()) { this.pageHeld = true; return; }
    this.pageFocus.focus();
    cx.notify();
  }

  followTheme(cx) {
    const { dark } = uiNow();
    if (dark === this.dark) return;
    this.dark = dark;
    pageSoon(this, cx);
  }

  openInBrowser(cx) { cx.spawn(async () => { await openPage(this.path); }); }

  refreshPage(cx) { pageSoon(this, cx, true); }

  link(url, cx) {
    const target = linkTarget(url, this.path);
    if (target.kind === "browser") cx.open_url(target.url);
    if (target.kind === "panel") openCode({ path: target.path, root: this.root, on: this.on, space: this.space, line: null });
  }

  jump(hit, cx) { goTo(this, hit, cx); }

  showChange(at, cx) { showChange(this, at, cx); }

  stepChange(dir, cx) { stepChange(this, dir, cx); }

  closeChange(cx) { return closeChange(this, cx); }

  rollbackChange(cx) { rollbackChange(this, cx); }

  undoRollback(cx) { undoRollback(this, cx); }

  holdUndo(on) { holdUndo(this, on); }

  dismissUndo(cx) { dismissUndo(this, cx); }

  copyCancelled(cx) { copyCancelled(this, cx); }

  showDiff(cx) { showDiff(this, cx); }

  closeLookup(cx) { closeLookup(this, cx); }

  mouseUp(e, cx) { mouseUp(this, e, cx); }

  keyDown(e, cx) { keyDown(this, e, cx); }

  resize(size) { this.area = designArea(size); }

  copy(text, id, cx) {
    cx.write_to_clipboard(text); this.copied = id; cx.notify();
    cx.timer.after(1500, cx => { if (!this.closed && this.copied === id) { this.copied = null; cx.notify(); } });
  }

  render(cx) {
    if (!this.path) return codeTabView(this, uiNow());
    bindTab(this);
    const active = this.key !== this.token && focused()?.pane === this.key;
    if (active && !this.wasFocused && this.seenFocus) cx.spawn(cx => loadTab(this, cx));
    this.wasFocused = active;
    if (active) this.seenFocus = true;
    return codeTabView(this, uiNow());
  }

  close() {
    this.closed = true; this.watch?.cancel(); this.shown?.close();
    this.code?.release(); this.code = null;
    if (this.path) unregisterTab(this);
  }
}
