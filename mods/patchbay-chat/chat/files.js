import { exec } from "herdr";
import { OPEN_FILE } from "../open-script.js";
import { openCode } from "../code-open/open-code.js";
import { spaces } from "../live.js";
import { say } from "../phrases.js";
import { topOf } from "../hold.js";
import { chipAt } from "../ui/files.js";
import { LIST_PT } from "../ui/look.js";
import { designPx } from "../zoom.js";
import { fileWanted } from "./picture-rows.js";
import { held, newRun } from "../run-mark.js";
import { base } from "../agents/steps.js";

const OPEN_TIMEOUT_MS = 20000, OPENING_DEAD_MS = 30000;

async function pressed(path, how) {
  const r = await exec("python3", ["-I", "-c", OPEN_FILE, JSON.stringify({ path, how })], { timeout: OPEN_TIMEOUT_MS }).catch(() => null);
  try { return JSON.parse(r?.stdout); } catch { return { state: "failed" }; }
}

const OPENED = {
  code: (_chat, { path, root }, chip) => openCode({ path, root, on: null, line: chip.line ?? null, space: spaces().find((s) => s.active)?.id ?? null }),
  picture: (chat, { path }, _chip, cx) => chat.openLarge({ want: fileWanted(path) }, cx),
  page: (chat, { path }) => chat.openPageLarge({ file: path, name: base(path) }),
};

const pathOf = (chip) => (chip.line ? `${chip.src}:${chip.line}` : chip.src);

function rowUnder(chat, y) {
  const was = chat.listWas, at = y - LIST_PT + (chat.scroll.offset?.().y ?? 0);
  const from = Math.min(chat.range?.start ?? 0, was?.rows.length ?? 0);
  if (!was || y < LIST_PT) return null;
  let top = topOf(was.sizes, from);
  for (let i = from; i < was.rows.length && top <= at; i++) {
    const h = was.sizes[i];
    if (at < top + h) return { row: was.rows[i], top: top - at + y, bottom: top + h - at + y };
    top += h;
  }
  return null;
}

export const fileMethods = {
  overFiles(position, cx) {
    const x = designPx(position?.x), y = designPx(position?.y);
    const under = Number.isFinite(x) && Number.isFinite(y) ? rowUnder(this, y) : null;
    const at = under?.row.kind === "files" ? chipAt(this, under.row, x - this.edges().left) : null;
    this.overLink(at?.chip?.url ? { chip: at.chip, under, from: at.from } : null, { x, y }, cx);
    if (at?.chip && !at.chip.url) this.overPath(at, under, cx);
    else this.leavePath(cx);
  },

  overPath(at, under, cx) {
    const path = pathOf(at.chip), was = this.fileTip;
    if (was?.path === path && was.from === at.from && was.row === under.row.id) return;
    this.fileTip = { path, from: at.from, row: under.row.id, top: under.top, bottom: under.bottom };
    cx.notify();
  },

  leaveFiles(cx, atOnce = false) {
    if (atOnce) this.closeLink(cx);
    else this.leaveLink(cx);
    this.leavePath(cx);
  },

  leavePath(cx) {
    if (!this.fileTip) return;
    this.fileTip = null;
    cx.notify();
  },

  pressFiles(row, cx) {
    const at = chipAt(this, row, (this.press?.x ?? -1) - this.edges().left);
    this.fileTip = null;
    if (at?.more) this.opened.add(row.of);
    else if (at?.chip.url) this.openLink(at.chip.url, cx);
    else if (at) this.openFile(at.chip, at.finder ? "show" : "open", cx);
  },

  copyFilePath(key, rows, event, cx) {
    const row = rows.find((r) => r.id === key);
    if (row?.kind !== "files") return;
    const chip = chipAt(this, row, designPx(event?.local_position?.x) - this.edges().left)?.chip;
    if (!chip) return;
    if (chip.url) { this.copyLink(chip.url, cx); return; }
    cx.write_to_clipboard(pathOf(chip));
    if (this.fileTip?.path === pathOf(chip)) this.fileTip = { ...this.fileTip, copied: true };
    else this.say(this.tk.text["file.copied"]);
    cx.notify();
  },

  openFile(chip, how, cx) {
    if (chip.away) { this.say(say(this.tk.text, "file.away", { machine: chip.away })); return; }
    if (held(this.openingFile)) return;
    const run = this.openingFile = newRun(OPENING_DEAD_MS);
    cx.spawn(async (cx) => {
      try {
        const got = await pressed(chip.src, how);
        if (got.state !== "ok") this.say(this.tk.text[got.state === "gone" ? "file.gone" : "file.failed"], true);
        else if (Object.hasOwn(OPENED, got.kind)) OPENED[got.kind](this, got, chip, cx);
      } finally {
        if (this.openingFile === run) this.openingFile = null;
        cx.notify();
      }
    });
  },
};
