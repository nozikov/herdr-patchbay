import { View } from "gpui-kit";
import { shared, layout, window } from "herdr";
import { uiOf, absOf, hiddenIn, layoutNode } from "./lib.js";
import { treeBody } from "./ui/tree.js";
import { frame } from "./ui/frame.js";
import { key, location } from "./io.js";
import { refreshTree, toggleFolder, refreshShown } from "./folders.js";
import { publishDebug, commandLoop, openTick, openAsked } from "./open.js";
import { openCode } from "./open-code.js";

const TREE_REFRESH_EVERY = 10000;

function openPathFor(files) {
  const where = location();
  const file = where.file;
  if (typeof file !== "string" || !file || !files.root) return null;
  return file.startsWith(`${files.root}/`) ? file.slice(files.root.length + 1) : null;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = null; this.marks = {}; this.heads = new Map();
    this.openPath = null;
    this.debug = "";
    this.boot = Date.now();
    this.h = cx.focus_handle();
    this.refresh(cx);
    this.filesCx = cx;
    cx.timer.every(TREE_REFRESH_EVERY, cx => { openTick(this); this.refreshShown(cx); });
    cx.spawn(async cx => commandLoop(this, cx));
  }

  hidden() {
    if (window()?.visible === false) return true;
    const tree = layout();
    return hiddenIn(layoutNode(tree, "panel"), layoutNode(tree, "panel-body"));
  }

  refreshShown(cx) { refreshShown(this, cx); }

  publishDebug() { publishDebug(this); }

  refresh(cx) { refreshTree(this, cx); }

  toggle(path, cx) { toggleFolder(this, path, cx); }

  open(path) {
    openCode({ path: absOf(this.root, path), root: this.root, on: this.on, line: null, space: location().space });
  }

  render(cx) {
    if (openAsked(this)) this.filesCx.timer.after(0, () => openTick(this));
    if (key() !== this.context?.key) this.refresh(cx);
    else if (this.missed && !this.hidden()) { this.missed = false; this.refresh(cx); this.publishDebug(); }
    this.openPath = openPathFor(this);
    const tk = uiOf(shared("patchbay.ui"));
    const where = this.root?.split(/[\\/]/).pop() ?? "";
    return frame(this, tk, where, treeBody(this, tk));
  }
}
