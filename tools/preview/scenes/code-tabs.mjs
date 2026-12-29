import { readFileSync } from "node:fs";
import { resetHost, h_flex, v_flex, EditorState, REPO } from "../dom-stub.mjs";
import { H } from "../dom/host.mjs";
import { modImp, view, cx0, both, text, HOME, publishedUi, tokens } from "./kit.mjs";
import { samplePage } from "./page-samples.mjs";
import { pageShown } from "./page-view.mjs";
import { tabsHost, TAB_SESSIONS } from "./tabs.mjs";

const TX = text("code-tabs");
const FILES_MOD = "patchbay-files", CODE_MOD = "patchbay-code";
const { default: Files } = await modImp(FILES_MOD, "main.js");
const { editorOptions } = await modImp(CODE_MOD, "load.js");
const { tabEntry } = await modImp(FILES_MOD, "kinds.js");
const { codeTabView, placeLookup } = await modImp(CODE_MOD, "ui/code-tab.js");
const { mdParts } = await modImp(CODE_MOD, "lib/text.js");
const { uiOf } = await modImp(CODE_MOD, "lib.js");

const ROOT = `${HOME}/IdeaProjects/${TX.project}`;
const WIDTH = 1240, HEIGHT = 760, TREE_W = 368;
const SIZE = { width: WIDTH, height: HEIGHT, bg: (tk) => tk.color.canvas };
const PKG = "src/main/java/com/acme/library";
const dir = (name) => ({ name, dir: true }), file = (name) => ({ name, dir: false });
const ENTRIES = new Map([
  ["", [dir("gradle"), dir("src"), file(".dockerignore"), file(".env"), file(".env.example"), file(".gitignore"), file("AGENTS.md"),
    file("build.gradle"), file("CLAUDE.md"), file("deploy.sh"), file("docker-compose.yml"), file("Dockerfile"),
    file("gradle.properties"), file("gradlew")]],
  ["src", [dir("main"), dir("test")]],
  ["src/main", [dir("java"), dir("resources")]],
  ["src/main/java", [dir("com")]], ["src/main/java/com", [dir("acme")]], ["src/main/java/com/acme", [dir("library")]],
  [PKG, [dir("admin"), dir("common"), dir("loan"), dir("user"), file("LibraryApplication.java")]],
  [`${PKG}/user`, [file("User.java"), file("UserController.java"), file("UserRepository.java"), file("UserSearchService.java"),
    file("UserService.java"), file("UserStatus.java")]],
]);
const OPEN_FOLDERS = ["src", "src/main", "src/main/java", "src/main/java/com", "src/main/java/com/acme", PKG, `${PKG}/user`];
const HEADS = new Map([[`${PKG}/user/UserRepository.java`, "public interface UserRepository extends JpaRepository<User, Long> {"],
  [`${PKG}/user/UserStatus.java`, "public enum UserStatus {"]]);
const MARKS = { [`${ROOT}/${PKG}/user/UserService.java`]: "M", [`${ROOT}/${PKG}/user/UserStatus.java`]: "A", [`${ROOT}/build.gradle`]: "M" };

const LIGHT_FILE = { neutral: "light-neutral", warm: "light" };
const THEME_FILE = (dark, light) => `themes/patchbay-${dark ? "dark" : LIGHT_FILE[light]}.json`;
const VAR_SYNTAX = { keyword: "var(--unread)", string: "var(--done)", comment: "var(--fg3)", function: "var(--fg)", type: "var(--run)",
  number: "var(--wait)", constant: "var(--run)" };

function hostTheme(dark, light) {
  const t = JSON.parse(readFileSync(`${REPO}/${THEME_FILE(dark, light)}`, "utf8"));
  return { ...Object.fromEntries(t.ansi.map((x, i) => [`ansi${i}`, x])), dim: t.colors.dim };
}

export function editorFor(tk, dark, { language, value } = { language: "java", value: TX.java }) {
  const light = tk.color.canvas === tokens(false, "normal", "neutral").color.canvas ? "neutral" : "warm";
  resetHost({ theme: hostTheme(dark, light), settings: { font_family: "JetBrains Mono", dark } });
  const o = editorOptions(language, value);
  return EditorState.new(tk.color.fg.startsWith("var(") ? { ...o, syntax: VAR_SYNTAX } : o);
}

function treeOf(tk, dark) {
  const codeTab = { path: `${ROOT}/${TX.file}`, root: ROOT, on: null, space: "sp1", tab: "tab1" };
  resetHost({ shared: { "patchbay.ui": publishedUi(tk, dark), "patchbay.code.tabs": { p1: codeTab } }, home: HOME,
    spaces: [{ id: "sp1", active: true, folder: ROOT, machine: null }], focused: { pane: "p1", tab: "tab1", terminal: null },
    panes: [{ pane: "p1", cwd: ROOT, mod: "patchbay-code" }] });
  const key = JSON.stringify({ cwd: ROOT, on: null, space: "sp1" });
  return view(Files, { context: { key, cwd: ROOT, on: null }, root: ROOT, on: null, entries: ENTRIES, folders: new Set(OPEN_FOLDERS),
    pending: new Set(), marks: MARKS, heads: HEADS, openPath: TX.file, file: null, view: null, parts: null, gen: 0, copied: null,
    missed: false, limited: false, loading: false, error: null, h: null }).render(cx0);
}

function barOf(tk, dark) {
  const sessions = TAB_SESSIONS.slice(0, 2).map((s, i) => ({ ...s, shown: false, name: TX.agents[i] }));
  const files = TX.tabFiles.map((path, i) => ({ path, tab: `ft${i + 1}`, pane: `pf${i + 1}` }));
  const bar = tabsHost(tk, dark, { sessions, more: { "patchbay.code.tabs": Object.fromEntries(files.map((f) => [f.pane, tabEntry(f.path)])) } });
  const tabs = H.spaces[0].tabs.filter((x) => !x.settled && x.id !== "tab9");
  H.spaces[0].tabs = [...tabs, ...files.map((f, i) => ({ id: f.tab, name: f.tab, active: i === 0, status: null, settled: false }))];
  H.panes.push(...files.map((f) => ({ pane: f.pane, tab: f.tab, mod: FILES_MOD, title: FILES_MOD })));
  return bar.render(cx0);
}

const hitsOf = (list) => list.map((h) => ({ ...h, word: "findUser" }));
function codeOf(tk, dark, lookup, extra) {
  const tab = { rel: TX.file, project: TX.project, head: null, mark: "M", view: null, code: editorFor(tk, dark, { language: "java", value: extra?.javaText ?? TX.java }), fileError: null,
    lookup, jump() {}, closeLookup() {}, keyDown() {}, mouseUp() {}, resize() {}, ...extra };
  return codeTabView(tab, uiOf(publishedUi(tk, dark)));
}

function screen(tk, dark, lookup = null, extra = {}) {
  const bar = barOf(tk, dark), code = codeOf(tk, dark, lookup, extra), tree = treeOf(tk, dark);
  return v_flex().size_full().bg(tk.color.side)
    .child(h_flex().h(36).flex_none().child(bar))
    .child(h_flex().flex_1().min_h(0).gap(6).pr(6).pb(6)
      .child(v_flex().flex_1().min_w(0).h_full().rounded(tk.size.rBox).overflow_hidden().child(code))
      .child(v_flex().w(TREE_W).flex_none().h_full().rounded(tk.size.rBox).overflow_hidden().child(tree)));
}

both("code-tab", SIZE, (tk, d) => ({ about: TX.about, note: TX.note.tab, build: () => screen(tk, d) }));
const PAD = 6, LINE = 18, GUTTER = 60, CHAR = 7.2;
const AREA = { width: WIDTH - TREE_W - 12, height: HEIGHT - 36 - 6 };
const SIZES = tokens(true).size;
const clickAt = (line, col) => ({ x: GUTTER + col * CHAR, lineTop: SIZES.head + PAD + (line - 1) * LINE, lineBottom: SIZES.head + PAD + line * LINE });
const lookupAt = (line, col, hits, extra) => ({ word: "findUser", at: 0, hits, ...extra, ...placeLookup(clickAt(line, col), AREA, hits.length, SIZES) });
both("code-tab_definitions", SIZE, (tk, d) => ({ about: TX.about, note: TX.note.defs,
  build: () => screen(tk, d, lookupAt(30, 20, hitsOf(TX.defs), { kind: "defs" })) }));
both("code-tab_usages", SIZE, (tk, d) => ({ about: TX.about, note: TX.note.usages,
  build: () => screen(tk, d, lookupAt(23, 16, hitsOf(TX.usages), { kind: "usages", owner: TX.owner })) }));

const STATE_SIZE = { width: WIDTH - TREE_W - 12, height: 320, bg: (tk) => tk.color.panel };
for (const error of ["gone", "binary", "unreadable"]) {
  both(`code-tab-states_${error}`, STATE_SIZE, (tk, d) => ({ about: TX.aboutStates, note: TX.note[error],
    build: () => codeOf(tk, d, null, { code: null, fileError: error }) }));
}
both("code-tab-states_markdown", { ...STATE_SIZE, height: 420 }, (tk, d) => ({ about: TX.aboutStates, note: TX.note.markdown,
  build: () => codeOf(tk, d, null, { rel: "README.md", view: "preview", parts: mdParts(TX.markdown), gen: 1, setView() {}, copy() {}, link() {} }) }));
both("code-tab-states_page", { ...STATE_SIZE, height: 520 }, (tk, d) => ({ about: TX.aboutStates, note: TX.note.page,
  build: () => codeOf(tk, d, null, { rel: "out/index.html", view: "preview", page: true, shown: pageShown({ state: "ok", view: samplePage(tk, d) }), pageFocus: {}, area: { width: STATE_SIZE.width }, setView() {}, openInBrowser() {}, refreshPage() {} }) }));

const CH = TX.changes;
const { placeChange } = await modImp(CODE_MOD, "ui/changes.js");
const LINES = TX.java.split("\n").length;
const POPUP_LINE_HEIGHT = 18, POPUP_HEAD = 32, POPUP_PAD = 8;
const popupHeight = (change) => POPUP_HEAD + (change.kind === "added" ? 36 : change.old.length * POPUP_LINE_HEIGHT + POPUP_PAD);
const changeState = (at) => (at === null ? null : { at, ...placeChange(clickAt(CH.list[at].line, 0).lineTop, AREA, popupHeight(CH.list[at])) });
const withChanges = (at) => ({ changes: CH.list, lineCount: LINES, area: AREA, change: changeState(at),
  showChange() {}, stepChange() {}, closeChange() {}, rollbackChange() {}, showDiff() {} });
both("code-changes", SIZE, (tk, d) => ({ about: CH.about, note: CH.note.stripe, build: () => screen(tk, d, null, withChanges(null)) }));
both("code-changes_modified", SIZE, (tk, d) => ({ about: CH.about, note: CH.note.modified, build: () => screen(tk, d, null, withChanges(1)) }));
both("code-changes_deleted", SIZE, (tk, d) => ({ about: CH.about, note: CH.note.deleted, build: () => screen(tk, d, null, withChanges(3)) }));
both("code-changes_added", SIZE, (tk, d) => ({ about: CH.about, note: CH.note.added, build: () => screen(tk, d, null, withChanges(2)) }));
const UNDONE = CH.undone, undonePlace = changeState(UNDONE.at);
const undoneText = TX.java.split("\n").map((l, i) => (i === CH.list[UNDONE.at].line - 1 ? CH.list[UNDONE.at].old[0] : l)).join("\n");
const afterRollback = (state) => ({ ...withChanges(null), changes: CH.list.filter((_, i) => i !== UNDONE.at), copied: null, javaText: undoneText,
  undo: { ...undonePlace, state, lines: UNDONE.lines }, undoRollback() {}, holdUndo() {}, dismissUndo() {}, copyCancelled() {} });
for (const state of ["offered", "changed"]) {
  both(`code-changes-undone_${state}`, SIZE, (tk, d) => ({ about: CH.aboutUndone, note: CH.note[state], build: () => screen(tk, d, null, afterRollback(state)) }));
}
const NEW_FILE = { kind: "added", line: 1, count: LINES, old: [], whole: true };
const newFileOpen = () => ({ ...withChanges(null), changes: [NEW_FILE], mark: "A",
  change: { at: 0, ...placeChange(STATE_SIZE.height - POPUP_LINE_HEIGHT, STATE_SIZE, popupHeight(NEW_FILE)) } });
both("code-changes-new", STATE_SIZE, (tk, d) => ({ about: CH.aboutNew, note: CH.note.whole, build: () => codeOf(tk, d, null, newFileOpen()) }));
