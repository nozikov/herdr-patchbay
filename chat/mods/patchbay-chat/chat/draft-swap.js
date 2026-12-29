import * as fs from "fs/promises";
import { Drafts } from "../drafts.js";

export function draftStore(dir) {
  return new Drafts({
    read: (n) => fs.readFile(`${dir}/${n}`, "utf8").catch(() => null),
    write: async (n, t) => { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(`${dir}/${n}`, t); },
    remove: (n) => fs.unlink(`${dir}/${n}`).catch(() => {}),
    exists: (path) => fs.exists(path).catch(() => false),
  });
}

export const draftMethods = {
  draftNow() {
    return { text: this.box.value(), files: this.files };
  },

  draftSigOf(d) {
    return `${d.text}\u0000${d.files.map((f) => f.path).join("\u0000")}`;
  },

  draftTick(now) {
    if (this.draftKey && this.draftLoading !== this.draftKey) {
      const d = this.draftNow(), sig = this.draftSigOf(d);
      if (sig !== this.draftSig) { this.draftSig = sig; this.drafts.set(this.draftKey, d, now); }
    }
    this.drafts.flush(now);
  },

  leaveDraft() {
    if (this.draftKey && this.draftLoading !== this.draftKey) this.drafts.set(this.draftKey, this.draftNow(), Date.now());
    this.drafts.flush(Date.now(), true);
    this.draftKey = null;
    this.draftLoading = null;
    this.setBox("", []);
  },

  setBox(text, files) {
    this.lastValue = text;
    this.box.set_value(text);
    this.files = [...files];
    this.draftSig = this.draftSigOf({ text, files: this.files });
    this.slashOff = null;
    this.sizeBox();
  },

  enterDraft(key, cx) {
    if (!key || key === this.draftKey) return;
    const was = this.draftKey;
    this.draftKey = key;
    if (was && this.draftLoading !== was) {
      const d = this.draftNow();
      this.drafts.clear(was);
      this.drafts.set(key, d, Date.now());
      this.draftSig = this.draftSigOf(d);
      return;
    }
    this.draftLoading = key;
    cx.spawn(async (cx) => {
      const d = await this.drafts.load(key);
      if (this.draftKey !== key || this.draftLoading !== key) return;
      this.draftLoading = null;
      if (this.box.value() || this.files.length) return;
      if (d.text || d.files.length) { this.setBox(d.text, d.files); cx.notify(); }
    });
  },
};
