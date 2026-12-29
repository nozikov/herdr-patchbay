import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./helpers.mjs";

const { readHeads } = await import("../heads.js");

beforeEach(reset);

const execsOf = (cmd) => state.execs.filter((e) => e[0] === cmd);

test("readHeads reads only java paths of the shown rows, case-insensitively, and at most 40", async () => {
  const files = ["/r/A.java", "/r/B.JAVA", "/r/C.txt", "/r/D.md", ...Array.from({ length: 50 }, (_, i) => `/r/F${i}.java`)];
  state.exec = async (cmd, args) => {
    if (cmd === "stat") return { code: 0, stdout: args.slice(2).map((p, i) => `${1000 + i} ${p}`).join("\n") };
    if (cmd === "head") { const fs = args.slice(2); return { code: 0, stdout: fs.map((p) => fs.length === 1 ? `public class ${p.split("/").pop().split(".")[0]}` : `==> ${p} <==\npublic class ${p.split("/").pop().split(".")[0]}`).join("\n") }; }
    return { code: 1 };
  };
  const out = await readHeads(files, null);
  assert.equal(out.size, 40);
  const [stat, head] = [execsOf("stat")[0], execsOf("head")[0]];
  assert.equal(stat[1].slice(2).length, 40);
  assert.deepEqual(head[1].slice(0, 2), ["-n", "60"]);
  assert.equal(head[1].slice(2).length, 40);
  assert.ok(out.get("/r/A.java").includes("public class A"));
  assert.ok(out.get("/r/B.JAVA").includes("public class B"));
  assert.equal(out.get("/r/C.txt"), undefined);
  assert.equal(out.get("/r/D.md"), undefined);
});

test("a second readHeads with the same mtimes reads nothing; a changed mtime reads only that file again", async () => {
  const mtimes = { "/r/A.java": "10", "/r/B.java": "20" };
  state.exec = async (cmd, args) => {
    if (cmd === "stat") return { code: 0, stdout: args.slice(2).map((p) => `${mtimes[p]} ${p}`).join("\n") };
    if (cmd === "head") { const fs = args.slice(2); return { code: 0, stdout: fs.map((p) => fs.length === 1 ? `head of ${p}` : `==> ${p} <==\nhead of ${p}`).join("\n") }; }
    return { code: 1 };
  };
  const paths = ["/r/A.java", "/r/B.java"];
  const first = await readHeads(paths, null);
  assert.equal(first.get("/r/A.java"), "head of /r/A.java");
  assert.equal(execsOf("head").length, 1);
  const second = await readHeads(paths, null);
  assert.equal(second.get("/r/A.java"), "head of /r/A.java");
  assert.equal(execsOf("head").length, 1, "same mtimes: no second head read");
  mtimes["/r/A.java"] = "11";
  const third = await readHeads(paths, null);
  assert.equal(third.get("/r/A.java"), "head of /r/A.java");
  assert.equal(execsOf("head").length, 2);
  assert.deepEqual(execsOf("head")[1][1].slice(2), ["/r/A.java"], "only the changed file is read");
});

test("readHeads is local only: a remote folder reads nothing", async () => {
  state.exec = async () => ({ code: 0, stdout: "" });
  const out = await readHeads(["/r/A.java"], "box");
  assert.deepEqual([...out], []);
  assert.equal(state.execs.length, 0);
});
