import { resetHost } from "../dom-stub.mjs";
import { modImp, view, cx0, both, text, HOME, ROOT, publishedUi } from "./kit.mjs";

const TX = text("files");
const FILES_MOD = "patchbay-files";
const { default: Files } = await modImp(FILES_MOD, "main.js");
const FILES_SIZE = { width: 368, height: 760, bg: (tk) => tk.color.canvas };
const PB = "mods/patchbay", PB_UI = "mods/patchbay/ui";
const dir = (name) => ({ name, dir: true }), file = (name) => ({ name, dir: false });
const ENTRIES = new Map([
  ["", [dir("docs"), dir("mods"), dir("scripts"), dir("tools"),
    file(".gitignore"), file("AGENTS.md"), file("package.json"), file("README.md")]],
  ["mods", [dir("patchbay"), dir("patchbay-chat"), dir("patchbay-files")]],
  [PB, [dir("lib"), dir("ui"), file("main.js"), file("mod.json")]],
  [PB_UI, [file("kit.js"), file("sidebar.js"), file(TX.longName)]],
  ["tools", [dir("preview")]],
]);
const MARKS = { [`${ROOT}/mods/patchbay/ui/sidebar.js`]: "M", [`${ROOT}/mods/patchbay/ui/kit.js`]: "M", [`${ROOT}/tools`]: "A",
  [`${ROOT}/README.md`]: "D" };
function filesPanel(tk, dark, extra = {}) {
  resetHost({ shared: { "patchbay.ui": publishedUi(tk, dark) }, home: HOME,
    spaces: [{ id: "sp1", active: true, folder: ROOT, machine: null }], focused: { pane: "p1", tab: "tab1", terminal: "t1" },
    panes: [{ pane: "p1", cwd: ROOT }] });
  const key = JSON.stringify({ cwd: ROOT, on: null, space: "sp1" });
  return view(Files, { context: { key, cwd: ROOT, on: null }, root: ROOT, on: null, entries: ENTRIES, folders: new Set(["mods", PB, PB_UI]),
    pending: new Set(), marks: MARKS, missed: false, limited: false,
    loading: false, error: null, h: null, ...extra }).render(cx0);
}
both("files-tree", FILES_SIZE, (tk, d) => ({ build: () => filesPanel(tk, d) }));
both("files-tree_hover-row", { ...FILES_SIZE, hover: ["file-mods/patchbay/main.js"] }, (tk, d) => ({ build: () => filesPanel(tk, d) }));
both("files-empty", FILES_SIZE, (tk, d) => ({ build: () => filesPanel(tk, d, { entries: new Map(), folders: new Set() }) }));
