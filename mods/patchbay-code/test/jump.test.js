import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { state, reset, fakeCx, settle } from "./stubs/ui.mjs";

const { default: Code } = await import("../main.js");
const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(here, "../../../tools/preview/text/code-tabs.json"), "utf8"));
const REL = sample.file, PATH = `/r/${REL}`, GOTO = "patchbay.code.goto", PLACES = "patchbay.code.places";
const DECL = `${PATH}:23:17:    public User findUser(long id) {`;
const OTHER_DECL = "/r/src/main/java/com/acme/shop/admin/AdminUserService.java:41:22:    public AdminUser findUser(String login) {";
const FIXTURE_DECL = "/r/src/test/java/com/acme/shop/user/UserFixtures.java:12:17:    static User findUser(List<User> all, long id) {";
const USAGES = [`${PATH}:30:21:        User user = findUser(id);`,
  "/r/src/main/java/com/acme/shop/user/UserController.java:38:29:        return toView(users.findUser(id));",
  "/r/src/test/java/com/acme/shop/user/UserServiceTest.java:29:60:        assertThrows(NotFoundException.class, () -> service.findUser(404));"];

let rg;
beforeEach(() => {
  reset();
  rg = { decls: [DECL], usages: USAGES, calls: [], hold: null };
  state.spaces = [{ id: "sp1", active: true }];
  state.props = { path: PATH, root: "/r", on: null, line: 1, token: "1-new", at: Date.now() };
  state.files[PATH] = sample.java;
  state.exec = async (command, args) => {
    if (command !== "rg") return { code: 0, stdout: "" };
    rg.calls.push(args);
    if (rg.hold) await rg.hold.promise;
    const lines = args.includes("-w") ? rg.usages : rg.decls;
    return { code: lines.length ? 0 : 1, stdout: lines.join("\n") };
  };
});

async function mount() {
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  await settle();
  return { tab, cx };
}
const offsetOf = (line, word) => {
  const lines = sample.java.split("\n");
  return lines.slice(0, line - 1).join("\n").length + 1 + lines[line - 1].indexOf(word);
};
const caret = (tab, line, word = "findUser") => { const at = offsetOf(line, word) + 2; tab.code.set_selected_range({ start: at, end: at }); };
const click = (platform, y = 400) => ({ button: "left", modifiers: { platform, alt: false, shift: false, control: false }, local_position: { x: 175, y } });
const key = (keystroke) => ({ keystroke, key: keystroke.split("-").pop(), modifiers: {} });
const currentLine = tab => tab.code.value().slice(0, tab.code.selected_range().start).split("\n").length;
const tick = cx => cx.timerFns.forEach(fn => fn(cx));

test("a cmd-click on the declaration of findUser lists its usages under the word, owned by the file's shown name", async () => {
  const { tab, cx } = await mount();
  caret(tab, 23);
  tab.mouseUp(click(true), cx);
  assert.equal(tab.lookup.kind, "usages");
  assert.equal(tab.lookup.searching, true);
  await settle();
  assert.equal(tab.lookup.kind, "usages");
  assert.equal(tab.lookup.owner, "UserService");
  assert.equal(tab.lookup.at, 0);
  assert.equal(tab.lookup.searching, false);
  assert.deepEqual(tab.lookup.hits.map(h => [h.path, h.line, h.word]), [
    [REL, 30, "findUser"], ["src/main/java/com/acme/shop/user/UserController.java", 38, "findUser"],
    ["src/test/java/com/acme/shop/user/UserServiceTest.java", 29, "findUser"]]);
  assert.ok(rg.calls[0].includes("-w"));
  tab.close();
});

test("the popup stands under the clicked line, measured from the click in the editor below the tab's head", async () => {
  const { tab, cx } = await mount();
  tab.resize({ width: 860, height: 718 });
  caret(tab, 23);
  tab.mouseUp(click(true, 400), cx); await settle();
  assert.equal(tab.lookup.y, 36 + 22 * 18 + 18 + 2);
  assert.equal(tab.lookup.x, 168);
  tab.close();
});

test("a cmd-click on a call with one declaration goes straight to its line and remembers where it came from", async () => {
  const { tab, cx } = await mount();
  caret(tab, 30);
  tab.mouseUp(click(true), cx); await settle();
  assert.equal(tab.lookup, null);
  assert.equal(state.shared[GOTO].line, 23);
  assert.equal(state.shared[GOTO].key, "1-new");
  tick(cx);
  assert.equal(currentLine(tab), 23);
  const stack = state.shared[PLACES].sp1;
  assert.deepEqual(stack.items.map(p => [p.path, p.line]), [[PATH, 30], [PATH, 23]]);
  assert.equal(stack.items[0].root, "/r");
  tab.close();
});

test("a declaration in a file that is not open opens its tab at the line", async () => {
  rg.decls = [OTHER_DECL];
  const { tab, cx } = await mount();
  caret(tab, 30);
  tab.mouseUp(click(true), cx); await settle();
  const [name, args] = state.runs.at(-1);
  assert.equal(name, "tab.new");
  assert.equal(args.props.path, "/r/src/main/java/com/acme/shop/admin/AdminUserService.java");
  assert.equal(args.props.line, 41);
  assert.equal(args.props.root, "/r");
  assert.equal(args.space, "sp1");
  tab.close();
});

test("several declarations give the list to pick from, and none gives the nothing-found popup", async () => {
  rg.decls = [DECL, OTHER_DECL, FIXTURE_DECL];
  const { tab, cx } = await mount();
  caret(tab, 30);
  tab.mouseUp(click(true), cx); await settle();
  assert.equal(tab.lookup.kind, "defs");
  assert.equal(tab.lookup.word, "findUser");
  assert.equal(tab.lookup.hits.length, 3);
  rg.decls = [];
  tab.mouseUp(click(true), cx); await settle();
  assert.equal(tab.lookup.kind, "defs");
  assert.deepEqual(tab.lookup.hits, []);
  assert.equal(tab.lookup.searching, false);
  tab.close();
});

test("a click without cmd only moves the caret: no search, no popup", async () => {
  const { tab, cx } = await mount();
  caret(tab, 30);
  tab.mouseUp(click(false), cx); await settle();
  assert.equal(tab.lookup, null);
  assert.equal(rg.calls.length, 0);
  tab.close();
});

test("alt-cmd-B does what a cmd-click on a call does, in both spellings of the chord", async () => {
  for (const chord of ["alt-cmd-b", "cmd-alt-b"]) {
    reset(); state.spaces = [{ id: "sp1", active: true }]; state.files[PATH] = sample.java;
    state.props = { path: PATH, root: "/r", on: null, line: 1, token: "1-new", at: Date.now() };
    state.exec = async (command, args) => command === "rg" && !args.includes("-w") ? { code: 0, stdout: DECL } : { code: 0, stdout: "" };
    const { tab, cx } = await mount();
    caret(tab, 30);
    tab.keyDown(key(chord), cx); await settle();
    assert.equal(state.shared[GOTO]?.line, 23, chord);
    tab.close();
  }
});

test("alt-cmd-U lists the usages from a call too, and a keyed popup stands under the caret line", async () => {
  const { tab, cx } = await mount();
  tab.resize({ width: 860, height: 1000 });
  caret(tab, 30);
  tab.keyDown(key("alt-cmd-u"), cx); await settle();
  assert.equal(tab.lookup.kind, "usages");
  assert.equal(tab.lookup.hits.length, 3);
  assert.equal(tab.lookup.y, 36 + 29 * 18 + 18 + 2);
  tab.close();
});

test("in the popup down and up move the pick, enter opens the picked hit, escape closes", async () => {
  const { tab, cx } = await mount();
  caret(tab, 23);
  tab.mouseUp(click(true), cx); await settle();
  tab.keyDown(key("down"), cx); tab.keyDown(key("down"), cx); tab.keyDown(key("down"), cx);
  assert.equal(tab.lookup.at, 2);
  tab.keyDown(key("up"), cx);
  assert.equal(tab.lookup.at, 1);
  tab.keyDown(key("enter"), cx);
  assert.equal(tab.lookup, null);
  const [name, args] = state.runs.at(-1);
  assert.equal(name, "tab.new");
  assert.equal(args.props.path, "/r/src/main/java/com/acme/shop/user/UserController.java");
  assert.equal(args.props.line, 38);
  tab.mouseUp(click(true), cx); await settle();
  tab.keyDown(key("escape"), cx);
  assert.equal(tab.lookup, null);
  tab.close();
});

test("a click on a row opens that hit like enter does", async () => {
  const { tab, cx } = await mount();
  caret(tab, 23);
  tab.mouseUp(click(true), cx); await settle();
  tab.jump(tab.lookup.hits[0], cx);
  assert.equal(tab.lookup, null);
  assert.equal(state.shared[GOTO].line, 30);
  tab.close();
});

test("ctrl-minus after a jump goes back to the place it started from, ctrl-shift-minus forward again", async () => {
  const { tab, cx } = await mount();
  caret(tab, 30);
  tab.mouseUp(click(true), cx); await settle(); tick(cx);
  assert.equal(currentLine(tab), 23);
  tab.keyDown(key("ctrl--"), cx); tick(cx);
  assert.equal(currentLine(tab), 30);
  tab.keyDown(key("ctrl--"), cx); tick(cx);
  assert.equal(currentLine(tab), 30);
  tab.keyDown(key("ctrl-_"), cx); tick(cx);
  assert.equal(currentLine(tab), 23);
  tab.close();
});

test("a newer search drops the older one's late answer, and closing the popup drops a running search", async () => {
  const { tab, cx } = await mount();
  let release; rg.hold = { promise: new Promise(r => { release = r; }) };
  caret(tab, 23);
  tab.mouseUp(click(true), cx);
  rg.hold = null; rg.decls = [DECL, OTHER_DECL];
  caret(tab, 30);
  tab.mouseUp(click(true), cx); await settle();
  assert.equal(tab.lookup.kind, "defs");
  release(); await settle();
  assert.equal(tab.lookup.kind, "defs");
  assert.equal(tab.lookup.hits.length, 2);
  rg.hold = { promise: new Promise(r => { release = r; }) };
  tab.mouseUp(click(true), cx);
  tab.closeLookup(cx);
  release(); await settle();
  assert.equal(tab.lookup, null);
  tab.close();
});

test("keys the tab does not use pass on to the editor and the app", async () => {
  const { tab } = await mount();
  const cx = { ...fakeCx(), stopped: 0, stop_propagation() { this.stopped++; } };
  tab.keyDown(key("cmd-b"), cx);
  tab.keyDown(key("down"), cx);
  assert.equal(cx.stopped, 0);
  caret(tab, 23);
  tab.keyDown(key("alt-cmd-u"), cx);
  assert.equal(cx.stopped, 1);
  tab.close();
});

test("at the owner's window zoom 1.1 the click and the measured tab are window px, so the popup still stands under the clicked line", async () => {
  const { tab, cx } = await mount();
  state.settings = { zoom: 1.1 };
  tab.resize({ width: 1650, height: 718 * 1.1 });
  caret(tab, 23);
  tab.mouseUp({ ...click(true), local_position: { x: 110, y: 400 * 1.1 } }, cx); await settle();
  assert.equal(tab.lookup.y, 36 + 22 * 18 + 18 + 2);
  assert.ok(Math.abs(tab.lookup.x - 100) < 1e-9);
  assert.ok(Math.abs(tab.area.width - 1500) < 1e-9);
  tab.close();
});
