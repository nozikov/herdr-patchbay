import { test } from "node:test";
import assert from "node:assert/strict";
import { SHARED_KEY, SCAN_EVERY, scan, publish, stop, listenCheckArgs } from "../io.js";
import { LSOF_LISTEN_ARGS, lsofCwdArgs, psArgs } from "../lib/scan.js";

const LISTEN = "p10\ncnode\nn*:4200\np11\ncjava\nn*:8080\n";
const CWDS = "p10\nn/Users/a/app\np11\nn/Users/a/api\n";
const PS = "10 1 node server.js\n11 1 java -jar x.jar\n";
const OPTIONS = { timeout: 5000 };

function fakeExec(replies) {
  const calls = [];
  const run = async (command, args, options) => {
    calls.push({ command, args, options });
    const reply = replies[args[0] === "-a" ? "cwd" : command];
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { run, calls };
}

const ok = (stdout) => ({ stdout, stderr: "", code: 0 });
const world = { terminals: [], tabs: {}, worlds: [], home: "/Users/a" };

test("scan asks lsof, then lsof for new cwds, then ps, each with a timeout", async () => {
  const { run, calls } = fakeExec({ lsof: ok(LISTEN), cwd: ok(CWDS), ps: ok(PS) });
  const { ports, cwds } = await scan({ exec: run, ...world, known: new Map() });
  assert.deepEqual(calls.map((c) => [c.command, c.args, c.options]), [
    ["lsof", LSOF_LISTEN_ARGS, OPTIONS],
    ["lsof", lsofCwdArgs([10, 11]), OPTIONS],
    ["ps", psArgs(), OPTIONS],
  ]);
  assert.deepEqual(ports.map((p) => p.port), [4200, 8080]);
  assert.deepEqual([...cwds], [[10, "/Users/a/app"], [11, "/Users/a/api"]]);
});

test("scan asks the cwd only of pids it has not seen, and keeps only pids that still listen", async () => {
  const { run, calls } = fakeExec({ lsof: ok(LISTEN), cwd: ok("p11\nn/Users/a/api\n"), ps: ok(PS) });
  const known = new Map([[10, "/Users/a/app"], [99, "/gone"]]);
  const { cwds } = await scan({ exec: run, ...world, known });
  assert.deepEqual(calls[1].args, lsofCwdArgs([11]));
  assert.deepEqual([...cwds].sort(), [[10, "/Users/a/app"], [11, "/Users/a/api"]]);
});

test("scan does not ask for cwds when every pid is known", async () => {
  const { run, calls } = fakeExec({ lsof: ok(LISTEN), ps: ok(PS) });
  await scan({ exec: run, ...world, known: new Map([[10, "/x"], [11, "/y"]]) });
  assert.deepEqual(calls.map((c) => c.command), ["lsof", "ps"]);
});

test("lsof with nothing listening exits 1 and means no ports", async () => {
  const { run } = fakeExec({ lsof: { stdout: "", stderr: "", code: 1 }, ps: ok(PS) });
  const { ports } = await scan({ exec: run, ...world, known: new Map() });
  assert.deepEqual(ports, []);
});

test("a nonzero lsof with stderr and no output rejects the scan, it is not an empty list", async () => {
  const { run } = fakeExec({ lsof: { stdout: "", stderr: "boom", code: 2 }, ps: ok(PS) });
  await assert.rejects(scan({ exec: run, ...world, known: new Map() }), /code 2/);
});

test("a listener that left before ps ran still comes back", async () => {
  const { run } = fakeExec({ lsof: ok(LISTEN), cwd: ok(CWDS), ps: ok("10 1 node server.js\n") });
  const { ports } = await scan({ exec: run, ...world, known: new Map() });
  assert.deepEqual(ports.map((p) => p.pid), [10, 11]);
});

test("a failing lsof listeners call rejects the scan", async () => {
  const { run } = fakeExec({ lsof: new Error("spawn"), ps: ok(PS) });
  await assert.rejects(scan({ exec: run, ...world, known: new Map() }), /spawn/);
});

test("a failing cwd or ps call counts as empty and rows still come back", async () => {
  const { run } = fakeExec({ lsof: ok(LISTEN), cwd: new Error("x"), ps: new Error("y") });
  const { ports, cwds } = await scan({ exec: run, ...world, known: new Map() });
  assert.equal(ports.length, 2);
  assert.equal(cwds.size, 0);
});

test("publish writes only a changed list", () => {
  const store = new Map();
  const sets = [];
  const io = { shared: (key) => store.get(key), setShared: (key, value) => (sets.push(value), store.set(key, value)) };
  const rows = [{ pid: 1, port: 2 }];
  assert.equal(publish(rows, io), true);
  assert.equal(publish([{ pid: 1, port: 2 }], io), false);
  assert.equal(publish([], io), true);
  assert.deepEqual(sets, [{ ports: rows }, { ports: [] }]);
  assert.equal(SHARED_KEY, "patchbay.ports");
  assert.equal(SCAN_EVERY, 10000);
});

const stopStore = () => {
  const store = new Map([[SHARED_KEY, { ports: [{ pid: 7, port: 1 }, { pid: 8, port: 2 }, { pid: 7, port: 3 }] }]]);
  return { store, io: { shared: (key) => store.get(key), setShared: (key, value) => store.set(key, value) } };
};

function stopExec(check) {
  const calls = [];
  const run = async (command, args, options) => {
    calls.push({ command, args, options });
    if (command === "kill") throw new Error("denied");
    if (check instanceof Error) throw check;
    return check;
  };
  return { run, calls };
}

const LEFT = { ports: [{ pid: 8, port: 2 }] };

test("stop asks lsof that the pid still listens on the port, then kills it, and the row leaves even when kill fails", async () => {
  const { store, io } = stopStore();
  const { run, calls } = stopExec(ok("7\n"));
  await stop({ pid: 7, port: 1 }, { exec: run, ...io });
  assert.deepEqual(calls.map((c) => [c.command, c.args, c.options]), [
    ["lsof", listenCheckArgs(7, 1), OPTIONS],
    ["kill", ["7"], OPTIONS],
  ]);
  assert.deepEqual(listenCheckArgs(7, 1), ["-nP", "-a", "-p", "7", "-iTCP:1", "-sTCP:LISTEN", "-t"]);
  assert.deepEqual(store.get(SHARED_KEY), LEFT);
});

for (const [why, check] of [
  ["another pid listens there now", ok("99\n")],
  ["nothing listens there now", { stdout: "", stderr: "", code: 1 }],
  ["the check itself fails", new Error("spawn")],
]) {
  test(`stop sends no kill when ${why}, and the row still leaves`, async () => {
    const { store, io } = stopStore();
    const { run, calls } = stopExec(check);
    await stop({ pid: 7, port: 1 }, { exec: run, ...io });
    assert.deepEqual(calls.map((c) => c.command), ["lsof"]);
    assert.deepEqual(store.get(SHARED_KEY), LEFT);
  });
}

for (const pid of [0, 1, -1, "7", 7.5, null]) {
  test(`a row read back from the shared value with pid ${JSON.stringify(pid)} is never checked nor killed and does not throw`, async () => {
    const { io } = stopStore();
    const { run, calls } = stopExec(ok(`${pid}\n`));
    await stop({ pid, port: 1 }, { exec: run, ...io });
    assert.deepEqual(calls, []);
  });
}

test("a row without an integer port is never killed", async () => {
  const { store, io } = stopStore();
  const { run, calls } = stopExec(ok("7\n"));
  await stop({ pid: 7, port: "1; x" }, { exec: run, ...io });
  await stop({ pid: 7 }, { exec: run, ...io });
  assert.deepEqual(calls, []);
  assert.deepEqual(store.get(SHARED_KEY), LEFT);
});

test("a string pid row still leaves the published list", async () => {
  const store = new Map([[SHARED_KEY, { ports: [{ pid: "7", port: 1 }, { pid: 8, port: 2 }] }]]);
  const io = { shared: (key) => store.get(key), setShared: (key, value) => store.set(key, value) };
  await stop({ pid: "7", port: 1 }, { exec: stopExec(ok("7")).run, ...io });
  assert.deepEqual(store.get(SHARED_KEY), LEFT);
});

test("stop with a broken shared value or no row does not throw", async () => {
  const store = new Map([[SHARED_KEY, { ports: "junk" }]]);
  const io = { shared: (key) => store.get(key), setShared: (key, value) => store.set(key, value) };
  await stop({ pid: 7, port: 1 }, { exec: stopExec(ok("7")).run, ...io });
  assert.deepEqual(store.get(SHARED_KEY), { ports: [] });
  await stop(undefined, { exec: stopExec(ok("7")).run, ...io });
});
