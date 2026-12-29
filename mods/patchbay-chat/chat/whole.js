import { exec } from "herdr";
import { LOG } from "../log-script.js";
import { readTexts, wholeOf, coversStart, offOf } from "../whole-log.js";

const RETRY_MS = 60000;

async function read(chat, path, cx) {
  const r = await exec("sh", ["-c", LOG, "log", "words", path], { on: chat.machine });
  return readTexts(chat.kind, r?.stdout, () => cx.sleep(0));
}

export const wholeMethods = {
  wantsTexts() {
    return !this.side && this.shown === true && Boolean(this.tail?.path && this.conv) && !this.readingTexts
      && !coversStart(this.texts, this.tail.start) && Date.now() - (this.textsFailed ?? 0) > RETRY_MS;
  },

  textsSoon(cx) {
    if (!this.wantsTexts()) return;
    this.readingTexts = true;
    const path = this.tail.path;
    cx.spawn(async (cx) => {
      try {
        const got = await read(this, path, cx);
        if (path !== this.tail.path) return;
        if (got) this.texts = got;
        else this.textsFailed = Date.now();
      } catch {
        this.textsFailed = Date.now();
      } finally {
        this.readingTexts = false;
        if (path !== this.tail.path) this.textsSoon(cx);
        cx.notify();
      }
    });
  },

  forgetTexts() {
    this.texts = null; this.textsFailed = 0; this.wholeKept = null; this.marksKept = null;
  },

  whole() {
    const { conv, texts } = this, start = this.tail?.start ?? 0, rev = conv?.rev ?? conv?.items?.length ?? 0;
    const k = this.wholeKept;
    if (k && k.conv === conv && k.texts === texts && k.start === start && k.rev === rev && k.far === this.far) return k.said;
    const said = wholeOf(texts, conv?.items, start, this.far);
    this.wholeKept = { conv, texts, start, rev, far: this.far, said };
    return said;
  },

  loadedAs(id) {
    const items = this.shownPart().conv?.items ?? [];
    if (items.some((x) => x.id === id)) return id;
    const off = offOf(id);
    return items.findLast((x) => (x.kind === "agent" || x.kind === "sent") && offOf(x.id) <= off)?.id ?? null;
  },
};
