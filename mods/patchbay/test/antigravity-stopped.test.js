import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ID, AGENT_PID, SHELL_PID, FOLDER, ONLY_SHELL, world, resetWorld, sidebar, running, shellOnly, pass } from "./stopped-kit.mjs";
import { H } from "./stubs/ui.mjs";
import { LEFT_FOR_MS } from "../lib/stopped.js";
import { resumeRequestOf } from "../lib/parked.js";

const { find } = await import("../io/antigravity-id.js");

const FULL = "--dangerously-skip-permissions";
const RECORD = { [ID]: { position: "tab", archived: false, seenAt: 1, dismissedAt: 0, agent: "antigravity", name: "Отчёт" } };
const home = mkdtempSync(join(tmpdir(), "pb-agy-stopped-"));
mock.method(Date, "now", () => world.now);
after(() => { mock.restoreAll(); rmSync(home, { recursive: true, force: true }); });
const folder = join(home, ".gemini/antigravity-cli");
const talk = join(folder, "brain", ID, ".system_generated/logs");
const processLog = join(folder, "log/cli-20261225_140645.log");
const term = () => running("t1", ID, { labels: { "herdr.tab": "tab-t1" }, argv: ["/bin/zsh", "-lic", "x", "/bin/zsh", "agy", FULL],
  program: { key: "antigravity", name: "Antigravity", agent: true }, foreground: { pid: AGENT_PID, argv: ["agy", FULL], cwd: FOLDER } });

beforeEach(() => {
  resetWorld();
  for (const path of [talk, join(folder, "log")]) mkdirSync(path, { recursive: true });
  world.log = `${JSON.stringify({ type: "USER_INPUT", created_at: "2026-12-23T08:00:01Z", content: "сделай" })}\n${JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-12-23T08:00:02Z", content: "Готово." })}\n`;
  writeFileSync(join(talk, "transcript_full.jsonl"), world.log);
  writeFileSync(join(folder, "history.jsonl"), "");
  H.home = home;
  const answer = H.exec;
  const isLookup = (command, args) => command === "sh" && args[1] === find;
  H.exec = (command, args) => {
    if (command === "grep") return { code: 0, stdout: `${processLog}\n`, stderr: "" };
    return isLookup(command, args) ? { code: 0, stdout: `${join(talk, "transcript_full.jsonl")}\n`, stderr: "" } : answer(command, args);
  };
});

async function flagsAfterKill(...modes) {
  writeFileSync(processLog, [`I1225 14:06:46.054616       1 common.go:537] Resuming conversation ${ID}\n`, ...modes.map((mode) => `I1225 14:06:53.437535       1 manager.go:2345] SetCycleMode called: ${mode}\n`)].join(""));
  const v = sidebar(structuredClone(RECORD));
  v.knownKeys.add("antigravity");
  v.pids = { [AGENT_PID]: ID };
  H.terminals = [term()];
  world.processes = `${SHELL_PID} 1 /bin/zsh\n${AGENT_PID} ${SHELL_PID} agy`;
  await pass(v);
  H.terminals = [shellOnly(term())];
  world.processes = ONLY_SHELL;
  await pass(v, 1000);
  await pass(v, LEFT_FOR_MS);
  return resumeRequestOf(ID, v.store.records[ID])?.flags;
}

test("Antigravity that was killed comes back with the rights of its process's last mode", async () => {
  assert.deepEqual(await flagsAfterKill("auto"), [FULL, "--mode", "auto"]);
  assert.deepEqual(await flagsAfterKill("auto", "plan", ""), ["--settings", '{"agentMode":""}']);
  assert.deepEqual(await flagsAfterKill("auto", "plan"), ["--mode", "plan"]);
  assert.deepEqual(await flagsAfterKill(), ["--settings", '{"agentMode":""}']);
});
