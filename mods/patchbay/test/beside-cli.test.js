import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { besideArgs, besideSteps, launchArgv } from "../lib/beside.js";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-beside");
const root = mkdtempSync(join(tmpdir(), "pb-beside-"));
const cwd = realpathSync(root);
const fakes = join(root, "fakes");
const hcLog = join(root, "hc.log");
const appLog = join(root, "app.log");
mkdirSync(fakes);
after(() => rmSync(root, { recursive: true }));

const appendArgvAsJsonLine = (log) => `node -e 'require("fs").appendFileSync(process.argv[1], JSON.stringify(process.argv.slice(2))+"\\n")' "${log}" "$@"`;
const fake = (name, body) => { const f = join(fakes, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); };
fake("hc", `${appendArgvAsJsonLine(hcLog)}
if [ "$1" = get ]; then printf '%s' "$FAKE_HC_GET"; exit \${FAKE_HC_GET_EXIT:-0}; fi
[ -n "$FAKE_HC_ERR" ] && echo "$FAKE_HC_ERR" >&2
printf '%s' "$FAKE_HC_OUT"; exit \${FAKE_HC_EXIT:-0}`);
fake("herdr-app", `${appendArgvAsJsonLine(appLog)}
if [ "$2" = terminal.keep ] && [ -n "$FAKE_KEEP_FAILS" ]; then
  n=$(cat "${appLog}.n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "${appLog}.n"
  if [ "$FAKE_KEEP_FAILS" = other ]; then echo '{"error": "boom"}'; exit 1; fi
  if [ "$FAKE_KEEP_FAILS" = always ] || [ $n -le "$FAKE_KEEP_FAILS" ]; then echo '{"error": "no running terminal \\"t74\\""}'; exit 1; fi
fi
exit \${FAKE_APP_EXIT:-0}`);

const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const doLines = (steps) => steps.map(([command, args]) => ["do", command, JSON.stringify(args)]);
const run = (args, env = {}) => {
  for (const f of [hcLog, appLog, `${appLog}.n`]) rmSync(f, { force: true });
  return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd,
    env: { PATH: `${fakes}:${process.env.PATH}`, FAKE_HC_OUT: '{"address":"t74","x":1}',
      FAKE_HC_GET: '{"address":"t5","labels":{"herdr.tab":"tb9","herdr.space":"sp1"}}', ...env } });
};

test("usage: bad agent or no HC_TERMINAL_ID -> 2, hc not called", () => {
  for (const [args, env] of [[["claude"], { HC_TERMINAL_ID: "t1" }], [[], { HC_TERMINAL_ID: "t1" }], [["codex"], {}]]) {
    const r = run(args, env);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /usage/);
    assert.deepEqual(lines(hcLog), []);
    assert.deepEqual(lines(appLog), []);
  }
});

test("happy path: hc args equal besideArgs, the tab from hc get, the steps of besideSteps, address on stdout", () => {
  for (const agent of ["codex", "opencode"]) {
    const r = run([agent], { HC_TERMINAL_ID: "t5", SHELL: "/bin/zsh" });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "t74\n");
    const prog = agent === "codex" ? ["codex", "--no-daemon"] : ["opencode"];
    assert.deepEqual(lines(hcLog), [besideArgs(launchArgv("/bin/zsh", prog), "t5", cwd), ["get", "t5", "--json"]]);
    assert.deepEqual(lines(appLog), doLines(besideSteps("t5", "t74", "tb9")));
    assert.deepEqual(lines(appLog)[0], ["do", "tab.select", '{"id":"tb9"}']);
  }
});

test("hc get fails, is no JSON or has no tab label -> no tab.select, the pane steps still run", () => {
  for (const env of [{ FAKE_HC_GET_EXIT: "1" }, { FAKE_HC_GET: "nope" }, { FAKE_HC_GET: '{"address":"t5","labels":{}}' }]) {
    const r = run(["codex"], { HC_TERMINAL_ID: "t5", ...env });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "t74\n");
    assert.deepEqual(lines(appLog), doLines(besideSteps("t5", "t74", null)));
  }
});

test("hc printing several JSON lines: the address is taken from the last line that has one", () => {
  const r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_HC_OUT: '{"event":"started"}\n{"address":"t74"}\n' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "t74\n");
});

test("hc fails or gives no address -> 1, stderr forwarded, herdr-app not called", () => {
  let r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_HC_EXIT: "1", FAKE_HC_ERR: "boom", FAKE_HC_OUT: "" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /boom/);
  assert.deepEqual(lines(appLog), []);
  r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_HC_OUT: "not json" });
  assert.equal(r.status, 1);
  r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_HC_OUT: "{}" });
  assert.equal(r.status, 1);
  assert.deepEqual(lines(appLog), []);
});

test("herdr-app fails -> still 0 with the address, 'no pane' on stderr", () => {
  const r = run(["opencode"], { HC_TERMINAL_ID: "t5", FAKE_APP_EXIT: "1" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "t74\n");
  assert.match(r.stderr, /patchbay-beside: no pane: /);
});

test("terminal.keep fails with 'no running terminal' while the app has not yet learnt of hc's new terminal: twice, then works -> retried, 0, address, no warning", () => {
  const r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_KEEP_FAILS: "2" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "t74\n");
  assert.doesNotMatch(r.stderr, /no pane/);
  const keeps = lines(appLog).filter((l) => l[1] === "terminal.keep");
  assert.equal(keeps.length, 3);
  assert.deepEqual(lines(appLog).filter((l) => l[1] !== "terminal.keep"), doLines(besideSteps("t5", "t74", "tb9")).slice(0, 2));
});

test("terminal.keep always fails with 'no running terminal' -> gives up after ~3 s, 0, address, 'no pane'", () => {
  const t0 = Date.now();
  const r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_KEEP_FAILS: "always" });
  const took = Date.now() - t0;
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "t74\n");
  assert.match(r.stderr, /patchbay-beside: no pane: terminal.keep .*no running terminal/);
  assert.ok(took >= 2900 && took < 20000, `took ${took} ms`);
});

test("terminal.keep fails some other way -> no retry, 'no pane'", () => {
  const r = run(["codex"], { HC_TERMINAL_ID: "t5", FAKE_KEEP_FAILS: "other" });
  assert.match(r.stderr, /no pane: terminal.keep .*boom/);
  assert.equal(lines(appLog).filter((l) => l[1] === "terminal.keep").length, 1);
});

test("hc argv after --: the agent in a login shell of $SHELL (codex --no-daemon), since hc run has no shell and nvm's opencode is only on a login shell's PATH; /bin/zsh when SHELL is unset or not absolute", () => {
  const W = (sh) => [sh, "-lic", "\"$@\"; exec \"$0\" -li", sh];
  const afterDashes = (l) => l.slice(l.indexOf("--") + 1);
  for (const [env, sh] of [[{ SHELL: "/opt/homebrew/bin/fish" }, "/opt/homebrew/bin/fish"], [{}, "/bin/zsh"], [{ SHELL: "zsh" }, "/bin/zsh"]]) {
    run(["codex"], { HC_TERMINAL_ID: "t5", ...env });
    assert.deepEqual(afterDashes(lines(hcLog)[0]), [...W(sh), "codex", "--no-daemon"]);
    run(["opencode"], { HC_TERMINAL_ID: "t5", ...env });
    assert.deepEqual(afterDashes(lines(hcLog)[0]), [...W(sh), "opencode"]);
  }
});
