import { test } from "node:test";
import assert from "node:assert/strict";
import { besideArgs, besideSteps, launchArgv } from "../lib/beside.js";

test("besideArgs: hc run as a child of the session's terminal that outlives it; --cwd only with a folder", () => {
  assert.deepEqual(besideArgs(["codex"], "t72", "/p"),
    ["run", "--json", "--bg", "--parent", "t72", "--outlive-parent", "--no-notify", "--cwd", "/p", "--", "codex"]);
  assert.deepEqual(besideArgs(["opencode", "-c"], "t72", null),
    ["run", "--json", "--bg", "--parent", "t72", "--outlive-parent", "--no-notify", "--", "opencode", "-c"]);
});

test("besideSteps: show the session's tab first (pane.focus alone does not bring a tab on screen), focus its pane, then keep the new terminal to its right", () => {
  assert.deepEqual(besideSteps("t72", "t74", "tb1"), [["tab.select", { id: "tb1" }], ["pane.focus", { terminal: "t72" }],
    ["terminal.keep", { terminal: "t74", place: "right" }]]);
});

test("besideSteps: no tab (none, empty, not a string) -> no tab.select", () => {
  for (const tab of [undefined, null, "", 7]) {
    assert.deepEqual(besideSteps("t72", "t74", tab), [["pane.focus", { terminal: "t72" }], ["terminal.keep", { terminal: "t74", place: "right" }]]);
  }
});

test("launchArgv: hc run starts a program with no shell (opencode under nvm is not found), so it runs in a login shell that stays interactive when it ends, as Herdr's own launcher does", () => {
  assert.deepEqual(launchArgv("/bin/zsh", ["codex", "--no-daemon"]),
    ["/bin/zsh", "-lic", "\"$@\"; exec \"$0\" -li", "/bin/zsh", "codex", "--no-daemon"]);
  assert.deepEqual(launchArgv("/opt/homebrew/bin/fish", ["opencode"]),
    ["/opt/homebrew/bin/fish", "-lic", "\"$@\"; exec \"$0\" -li", "/opt/homebrew/bin/fish", "opencode"]);
});
