import { test } from "node:test";
import assert from "node:assert/strict";
import "./stubs/hooks.mjs";
import { state, reset, nodeOf } from "./stubs/ui.mjs";

const { placeLookup, lookupHeight, codeTabView, LOOKUP } = await import("../ui/code-tab.js");
const { isTestPath } = await import("../lib/search.js");
const { uiOf } = await import("../lib.js");

const SIZE = { head: 36, dense: 24 };
const AREA = { width: 860, height: 718 };

test("the lookup stands under the clicked line, as IDEA's usages popup, when it fits there", () => {
  const p = placeLookup({ x: 175, lineTop: 438, lineBottom: 456 }, AREA, 3, SIZE);
  assert.deepEqual(p, { x: 168, y: 458, width: 680 });
});

test("a lookup that would cross the tab's bottom edge goes above the clicked line", () => {
  const p = placeLookup({ x: 100, lineTop: 438, lineBottom: 456 }, AREA, 10, SIZE);
  assert.equal(p.y, 438 - lookupHeight(10, SIZE) - LOOKUP.gap);
});

test("a lookup never crosses the tab's right edge and narrows in a narrow tab", () => {
  assert.equal(placeLookup({ x: 800, lineTop: 0, lineBottom: 18 }, AREA, 1, SIZE).x, AREA.width - 680 - LOOKUP.edge);
  assert.equal(placeLookup({ x: 0, lineTop: 0, lineBottom: 18 }, { width: 400, height: 700 }, 1, SIZE).width, 400 - 2 * LOOKUP.edge);
});

test("a long list scrolls inside the lookup, so its height stops at the list cap", () => {
  assert.equal(lookupHeight(1000, SIZE), 36 + LOOKUP.list + 24);
});

test("test files are told by the Maven/Gradle test folder or a Test/Spec/IT/.test name, so their rows get the green tint", () => {
  assert.equal(isTestPath("src/test/java/a/UserServiceTest.java"), true);
  assert.equal(isTestPath("web/user.test.js"), true);
  assert.equal(isTestPath("src/main/java/a/LoanIT.java"), true);
  assert.equal(isTestPath("src/main/java/a/Testing.java"), false);
});

const KIDS = { child: (a) => [a[0]], children: (a) => a[0] };
const textOf = (x) => (typeof x === "string" ? [x] : texts(x));
const texts = (node) => (node?.calls ?? []).flatMap(([k, a]) => KIDS[k]?.(a) ?? []).flatMap(textOf);
const calls = (node, name) => [...node.calls.filter(([k]) => k === name),
  ...node.calls.flatMap(([, a]) => a).flatMap(x => (Array.isArray(x) ? x : [x])).filter(x => x?.calls).flatMap(x => calls(x, name))];
const handlers = { jump() {}, closeLookup() {}, keyDown() {}, mouseUp() {}, resize() {} };
function nodeOfView(lookup) {
  reset(); state.record = true;
  const tab = { rel: "src/A.java", project: "r", head: null, mark: null, view: null, code: {}, fileError: null, lookup, ...handlers };
  return nodeOf(codeTabView(tab, uiOf(undefined)));
}
const usages = (extra) => ({ kind: "usages", word: "findUser", owner: "UserService", hits: [], at: 0, x: 0, y: 0, width: 680, ...extra });

test("while the search runs the popup says it is searching and shows no count yet", () => {
  const shown = texts(nodeOfView(usages({ searching: true })));
  assert.ok(shown.includes("Searching…"));
  assert.ok(!shown.some(s => s.startsWith("usages:")));
});

test("a search with no hits leaves the popup open saying nothing was found", () => {
  const shown = texts(nodeOfView(usages({ searching: false })));
  assert.ok(shown.includes("Nothing found"));
  assert.ok(shown.includes("usages: 0"));
});

test("the editor sits in a wrapper that hears the mouse release, and the tab hears keys and its own size", () => {
  const root = nodeOfView(null);
  assert.deepEqual(calls(root, "on_mouse_up").map(([, a]) => a[0]), ["left"]);
  assert.equal(calls(root, "on_key_down").length, 1);
  assert.equal(calls(root, "on_size_change").length, 1);
});
