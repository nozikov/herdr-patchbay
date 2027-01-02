import { both, text, handlers, LANG, NOW, modImp, publishedUi } from "./kit.mjs";
import { h_flex, div } from "../dom-stub.mjs";

const D = text("disk");
const DISK_MOD = "patchbay-disk";
const { diskView, diskHeight, WIDTH } = await modImp(DISK_MOD, "ui/disk.js");
const { buttonView, blockPx } = await modImp(DISK_MOD, "ui/button.js");
const { diskModel, ALL } = await modImp(DISK_MOD, "lib/model.js");

const GB = 1024 * 1024, DAY = 86400000;
const copy = (name, gb, verdict, over = {}) => ({ id: name, kind: "copy", group: "app", title: D.app, name, kb: gb == null ? null : gb * GB, verdict, ...over });
const files = (name, gb, days) => ({ id: name, kind: "files", group: "fw", title: D.world, name, kb: gb * GB, at: NOW - days * DAY });
const SHELF = "531-empty-shelf";
const READY = { why: "ready", base: "main" };
const [FIRST, SECOND, ASLEEP, UNSAVED] = [["520-reading-room-slots", 1.81, READY], ["release-1.14.2", 1.41, READY], [SHELF, 1.21, { why: "asleep" }],
  ["438-loan-history", 1.31, { why: "unsaved", n: 4 }]].map((args) => copy(...args));
const SMALL = Array.from({ length: 27 }, (_, i) => copy(`small-${i}`, 0.13, { why: "asleep" }));
const LARGE = [FIRST, SECOND, ASLEEP, UNSAVED, files(D.video, 5.71, 1), files(D.reels, 1.51, 0)];
const ROOM = { totalKb: 460 * GB, freeKb: 103 * GB }, LITTLE = { totalKb: 460 * GB, freeKb: 18 * GB };

const scene = (name, note, over) => {
  const model = diskModel({ items: [...LARGE, ...SMALL], listed: true, space: ROOM, ...over });
  both(name, { width: WIDTH, bg: (tk) => tk.color.side }, (tk) => ({ about: D.about, note, height: diskHeight(model, tk.size), build: () => diskView(model, tk, LANG, handlers(), { now: NOW }) }));
};
scene("disk", D.note.main, {});
scene("disk_ask", D.note.ask, { items: [FIRST, UNSAVED], asked: FIRST.id });
scene("disk_all", D.note.all, { items: [FIRST, SECOND, UNSAVED], asked: ALL });
scene("disk_counting", D.note.counting, { items: [files(D.video, 5.71, 1), copy(SHELF, null, { why: "asleep" }), copy("later", null, null), copy(FIRST.name, 1.81, null)] });
scene("disk_failed", D.note.failed, { items: [{ ...FIRST, verdict: { why: "unsaved", n: 1 }, error: { changed: true } }, { ...SECOND, error: { text: "fatal: cannot remove a locked working tree" } }, { ...copy("490-old", 1.1, READY), removing: true },
  copy("77-commits", 0.9, { why: "commits", n: 3, base: "master" }), copy("81-keys", 0.8, { why: "valuable", name: "local/.env" }), copy("85-locked", 0.7, { why: "locked" }), copy("90-node", 0.6, { why: "process", name: "node" }), copy("95-lost", 0.55, { why: "unknown" })] });
scene("disk_looking", D.note.looking, { items: [], listed: false, space: null });
scene("disk_unread", D.note.unread, { items: [], listed: false, space: null, failed: { space: true, folders: true, programs: true } });
scene("disk_partly", D.note.partly, { items: [{ ...FIRST, verdict: { why: "unknown" } }, { ...copy(SHELF, null, { why: "unknown" }), sizeFailed: true }], failed: { programs: true } });
scene("disk_low", D.note.low, { space: LITTLE });

const { statusView } = await modImp("patchbay-tabs", "status.js");
const { buttonView: portsButton } = await modImp("patchbay-ports", "ui/button.js");
const PORTS_W = 50, PORTS_OPEN = 3;
const rowScene = (state, note, space) => both(`disk-place_${state}`, { width: 720, height: 28, bg: (tk) => tk.color.side }, (tk, dark) => ({ about: D.placeAbout, note,
  build: () => h_flex().size_full().bg(tk.color.side)
    .child(div().flex_1().min_w(0).h_full().child(statusView({ tk, c: tk.color, text: publishedUi(tk, dark).text }, { machine: null, branch: "main" }, handlers())))
    .child(div().w(PORTS_W).flex_none().h_full().child(portsButton({ own: PORTS_OPEN }, tk, LANG, handlers())))
    .child(div().w(blockPx(space, LANG)).flex_none().h_full().child(buttonView(space, tk, LANG, handlers()))) }));
rowScene("calm", D.note.calm, ROOM);
rowScene("low", D.note.short, LITTLE);

const { toastCard, TOAST } = await modImp("patchbay-notices", "ui/toast.js");
const NOTICE = { id: "low", kind: "warning", ...D.notice, at: NOW, action: { name: "mod.open" }, icon: `mods/${DISK_MOD}/icons/disk.svg` };
both("disk-notice", { width: TOAST.width, height: 62, bg: (tk) => tk.color.canvas }, (tk) => ({ about: D.placeAbout, note: D.note.notice, build: () => toastCard(NOTICE, tk, LANG, handlers()) }));
