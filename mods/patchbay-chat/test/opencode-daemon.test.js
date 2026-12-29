import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HELPER = fileURLToPath(new URL("../agents/opencode/daemon.py", import.meta.url));
const HARNESS = String.raw`
import contextlib, io, json, runpy, subprocess, sys
from types import SimpleNamespace
from unittest.mock import patch
path, scenario = sys.argv[1:]
sys.argv = [path, "status", "ses_test1"]
calls = []
def run(args, **kwargs):
    calls.append(args)
    if args[2] == "get":
        data = [] if args[3].endswith("/permission") else {"directory": "/work"}
        return SimpleNamespace(returncode=0, stdout=json.dumps({"data": data}))
    if scenario == "timeout":
        raise subprocess.TimeoutExpired(args, 10)
    return SimpleNamespace(returncode=0, stdout="")
with patch("shutil.which", return_value="/fake/opencode"), patch("subprocess.run", side_effect=run):
    with contextlib.redirect_stdout(io.StringIO()):
        mod = runpy.run_path(path)
    if scenario == "hash":
        req = {"id": "perm_1", "action": "shell", "resources": [], "metadata": {"command": "ls"}}
        before = mod["digest"](req)
        req["metadata"]["command"] = "rm -rf /work"
        result = before != mod["digest"](req)
    elif scenario == "model":
        result = mod["dispatch"]([path, "model", "ses_test1", "p/m", "high"])
        result["body"] = json.loads(calls[-1][-1])
    else:
        result = mod["turn"]("ses_test1", "aGk=") if scenario == "timeout" else mod["api"]("post", "/model", {})
print(json.dumps(result))
`;

function scenario(name) {
  const r = spawnSync("python3", ["-I", "-c", HARNESS, HELPER, name], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("a timed out prompt may have reached OpenCode and must never fall back to terminal input", () => {
  assert.equal(scenario("timeout").sent, null);
});

test("an API mutation returning 204 with no body is successful", () => {
  assert.equal(scenario("empty"), true);
});

test("a permission whose displayed command changed has a different approval fingerprint", () => {
  assert.equal(scenario("hash"), true);
});

test("switching model sends the provider and model in the API's model reference", () => {
  const r = scenario("model");
  assert.equal(r.ok, true);
  assert.deepEqual(r.body, { model: { id: "m", providerID: "p", variant: "high" } });
});
