import { exec, appHome } from "herdr";
import { VirtualListScrollHandle } from "gpui-base";
import { PAGE_DIR, PAGE_BOX, PAGE_DRAW, PAGE_RUN } from "./page-script.js";

const PAGE_LIMITS = Object.freeze({ tallest: 20000, cpu: 8, seconds: 15, memory: 700 });
const PAGE_TIMEOUT_MS = 40000;
const PAGE_DEAD_MS = 45000;
const PAGE_TRIES = 2;
const STRIP_H = 80;
const PAGE_KEYS = Object.freeze({ up: "back", down: "on", pageup: "screenBack", pagedown: "screenOn", space: "screenOn", "shift-space": "screenBack",
  home: "first", end: "last", "cmd-up": "first", "cmd-down": "last" });

async function drawPage(page, { dark, fresh }) {
  const asked = JSON.stringify({ page, dark, fresh, folder: `${appHome()}/${PAGE_DIR}`, box: PAGE_BOX, draw: PAGE_DRAW, ...PAGE_LIMITS });
  const r = await exec("python3", ["-I", "-c", PAGE_RUN, asked], { timeout: PAGE_TIMEOUT_MS }).catch(() => null);
  let got = null;
  try { got = JSON.parse(r?.stdout ?? ""); } catch {}
  if (got?.state !== "ok") return got?.state ? got : { state: "bad" };
  return { ...got, parts: got.parts.map(({ name, h }) => ({ path: `${PAGE_DIR}/${name}`, h })) };
}

export function stripsOf(view, width) {
  const strips = [];
  for (const { path, h } of view.parts) {
    const partH = Math.max(1, Math.round((h * width) / view.w));
    for (let top = 0; top < partH; top += STRIP_H) strips.push({ path, top, partH, h: Math.min(STRIP_H, partH - top) });
  }
  return strips;
}

function stripFor(strips, how, offset, seen) {
  const last = strips.length - 1, screen = Math.max(STRIP_H, seen - STRIP_H), edge = 1;
  const tops = [];
  strips.reduce((y, s) => { tops.push(y); return y + s.h; }, 0);
  const endingBy = (y) => tops.findLastIndex((top, i) => top + strips[i].h <= y + edge);
  const startingFrom = (y) => tops.findIndex((top) => top >= y - edge);
  const to = {
    first: () => 0, last: () => last,
    on: () => endingBy(offset + seen) + 1,
    screenOn: () => Math.max(endingBy(offset + seen) + 1, endingBy(offset + seen + screen)),
    back: () => startingFrom(offset) - 1,
    screenBack: () => Math.min(startingFrom(offset) - 1, startingFrom(Math.max(0, offset - screen))),
  }[how]();
  return Math.max(0, Math.min(last, to));
}

export class PageView {
  constructor() {
    this.state = "drawing";
    this.view = null;
    this.due = null;
    this.run = 0;
    this.strips = [];
    this.scroll = VirtualListScrollHandle.new();
  }

  busy() { return this.due !== null; }

  take(page, how, cx) {
    this.asked = { page, how };
    this.tries = 0;
    if (!this.view) this.state = "drawing";
    this.start(cx);
  }

  start(cx) {
    const run = ++this.run, { page, how } = this.asked;
    this.tries++;
    this.due = Date.now() + PAGE_DEAD_MS;
    cx.spawn(async (cx) => {
      const got = await drawPage(page, how);
      if (this.run === run) this.show(got, cx);
    });
    cx.notify();
  }

  show(got, cx) {
    this.due = null;
    this.state = got.state;
    this.view = got.state === "ok" ? got : null;
    this.notes = ["net", "still", "cut"].filter((k) => got[k]);
    cx.notify();
  }

  alive(cx) {
    if (!this.busy() || Date.now() < this.due) return;
    if (this.tries < PAGE_TRIES) { this.start(cx); return; }
    this.run++;
    this.show({ state: "bad" }, cx);
  }

  laid(width) {
    if (this.laidFor?.view !== this.view || this.laidFor.width !== width) {
      this.laidFor = { view: this.view, width };
      this.strips = stripsOf(this.view, width);
    }
    return this.strips;
  }

  key(keystroke, cx) {
    if (!this.view || !this.strips.length || !Object.hasOwn(PAGE_KEYS, keystroke)) return false;
    const to = stripFor(this.strips, PAGE_KEYS[keystroke], this.scroll.offset().y, this.scroll.viewport_size().height);
    this.scroll.scroll_to_item(to, "top");
    cx.notify();
    return true;
  }

  close() {
    this.run++;
    this.scroll.release();
  }
}

const OPEN_WHERE_LINKS_OPEN = `function run(argv) {
  ObjC.import("AppKit");
  const ws = $.NSWorkspace.sharedWorkspace, page = $.NSURL.fileURLWithPath(argv[0]);
  const browser = ws.URLForApplicationToOpenURL($.NSURL.URLWithString("https://example.com"));
  if (browser.isNil()) return "none";
  ws.openURLsWithApplicationAtURLConfigurationCompletionHandler($.NSArray.arrayWithObject(page), browser, $.NSWorkspaceOpenConfiguration.configuration, $());
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.6));
  return "ok";
}`;

export async function openPage(path) {
  const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", OPEN_WHERE_LINKS_OPEN, path]).catch(() => null);
  if (String(r?.stdout ?? "").trim() !== "ok") await exec("xdg-open", [path]).catch(() => null);
}
