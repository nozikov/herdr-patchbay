import { test } from "node:test";
import assert from "node:assert/strict";
import { LSOF_LISTEN_ARGS, lsofCwdArgs, psArgs, parseListeners, parseCwds, parseProcs } from "../lib/scan.js";

test("the command lines asked of lsof and ps", () => {
  assert.deepEqual(LSOF_LISTEN_ARGS, ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"]);
  assert.deepEqual(lsofCwdArgs([1, 2]), ["-a", "-d", "cwd", "-F", "n", "-p", "1,2"]);
  assert.deepEqual(psArgs(), ["-axo", "pid=,ppid=,args="]);
  assert.deepEqual(psArgs([3, 4]), ["-p", "3,4", "-o", "pid=,ppid=,args="]);
});

test("listeners: one per pid and port, sorted by port", () => {
  const text = "p10\ncnode\nn127.0.0.1:4200\nn[::1]:4200\np11\ncjava\nn*:8080\n";
  assert.deepEqual(parseListeners(text), [
    { pid: 10, port: 4200, command: "node" },
    { pid: 11, port: 8080, command: "java" },
  ]);
});

test("listeners: a line without a port, or before any pid, is skipped", () => {
  assert.deepEqual(parseListeners("nlocalhost\np5\ncx\nnfoo\nn*:90\n"), [{ pid: 5, port: 90, command: "x" }]);
  assert.deepEqual(parseListeners("n*:80\n"), []);
  assert.deepEqual(parseListeners(""), []);
});

test("listeners: ports sort numerically", () => {
  const ports = parseListeners("p1\nca\nn*:9000\nn*:80\n").map((l) => l.port);
  assert.deepEqual(ports, [80, 9000]);
});

test("working directories by pid", () => {
  const map = parseCwds("p10\nn/a/b\np11\nn/c\n");
  assert.equal(map.get(10), "/a/b");
  assert.equal(map.get(11), "/c");
  assert.equal(parseCwds("").size, 0);
});

test("processes: parent and the rest of the line as arguments", () => {
  const map = parseProcs("   10     1 node /x/server.js --port 1\n 11 10 java -jar app.jar\n");
  assert.deepEqual(map.get(10), { ppid: 1, args: "node /x/server.js --port 1" });
  assert.deepEqual(map.get(11), { ppid: 10, args: "java -jar app.jar" });
  assert.equal(parseProcs("\nnonsense\n").size, 0);
});

test("a pid line without a number emits nothing", () => {
  assert.deepEqual(parseListeners("p\ncx\nn*:80\n"), []);
  assert.equal(parseCwds("p\nn/a\n").size, 0);
});
