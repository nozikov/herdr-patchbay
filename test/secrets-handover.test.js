import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { existsSync, mkdirSync, rmSync, statSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, cli, handoverSocketOf, otherBuild, routedTo, signedCopy, socketOf, stagedProgramOf, startDaemon, stopDaemon, tempDir,
  waitFor,
} from "./secrets-rig.mjs";

const SENTINEL = "s3cr3t-SENTINEL-handover";
const PRIVATE_FILE = 0o600;
const TALK_LIMIT_MS = 5000;
const UNANSWERED_CONNECT_MS = 300;
const WAITING = "presence-waiting";
const DENIED = { ok: false, reason: "denied", test: true };

let program;
let old;
let root;
let data;
let daemon;

const modeOf = (path) => statSync(path).mode & 0o777;
const noPresenceAsked = () => assert.equal(existsSync(join(data, WAITING)), false);

function talk(socket, text) {
  return new Promise((resolve) => {
    let reply = "";
    let sent = false;
    const client = net.connect(socket);
    const send = () => {
      if (sent || client.destroyed) return;
      sent = true;
      client.write(text);
    };
    client.setEncoding("utf8");
    client.setTimeout(TALK_LIMIT_MS, () => client.destroy());
    client.on("connect", () => setTimeout(send, UNANSWERED_CONNECT_MS));
    client.on("data", (chunk) => {
      reply += chunk;
      send();
    });
    client.on("error", () => {});
    client.on("close", () => resolve(reply.split("\n").filter(Boolean).map((line) => JSON.parse(line))));
  });
}

function freshFolder(name) {
  const folder = join(root, name);
  mkdirSync(folder, { recursive: true });
  return folder;
}

async function seed(store) {
  const seeding = await startDaemon(old, data, ["--store", store, "--presence", "yes"]);
  try {
    const added = cli(old, ["add", "TOKEN", "--value-stdin", "--projects", "alpha", "--data", data], { input: SENTINEL });
    assert.equal(added.status, 0, added.stderr);
  } finally {
    await stopDaemon(seeding);
  }
}

function refusedThroughHandover(binary, name) {
  const listed = cli(binary, ["list", "--data", routedTo(handoverSocketOf(data), freshFolder(name))]);
  assert.ok([EXIT.refused, EXIT.unavailable].includes(listed.status), `${name}: ${listed.status} ${listed.stderr}`);
  assert.ok(!listed.stdout.includes(SENTINEL), name);
  if (listed.stdout) assert.deepEqual(JSON.parse(listed.stdout), DENIED, name);
  noPresenceAsked();
}

function journalResults() {
  const shown = cli(old, ["journal", "--data", data]);
  assert.equal(shown.status, 0, shown.stderr);
  return JSON.parse(shown.stdout).lines.map((line) => line.result);
}

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-ho-");
  data = freshFolder("data");
  old = otherBuild(program, join(root, "old-secret"));
  const store = `file:${join(root, "old.json")}`;
  await seed(store);
  daemon = await startDaemon(old, data, ["--store", store, "--presence", "wait"]);
  await waitFor(() => existsSync(handoverSocketOf(data)), "handover.sock");
});

after(async () => {
  await stopDaemon(daemon);
  if (root) rmSync(root, { recursive: true, force: true });
});

test("the daemon listens on handover.sock too, mode 0600, and removes both sockets on SIGTERM", async () => {
  const folder = freshFolder("sockets");
  const own = await startDaemon(old, folder, ["--store", "memory", "--presence", "yes"]);
  try {
    await waitFor(() => existsSync(handoverSocketOf(folder)), "handover.sock");
    for (const socket of [socketOf(folder), handoverSocketOf(folder)]) {
      assert.ok(statSync(socket).isSocket(), socket);
      assert.equal(modeOf(socket), PRIVATE_FILE, socket);
    }
  } finally {
    await stopDaemon(own);
  }
  assert.equal(existsSync(socketOf(folder)), false);
  assert.equal(existsSync(handoverSocketOf(folder)), false);
});

test("issuer.sock refuses a handover request from a foreign peer before reading", async () => {
  const replies = await talk(socketOf(data), `${JSON.stringify({ op: "handover", lang: "en" })}\n`);
  assert.deepEqual(replies, [DENIED]);
  noPresenceAsked();
  assert.ok(!journalResults().includes("moved"));
});

test("handover.sock refuses the old program itself, a copy outside bin/new, and a link to the staged copy", () => {
  refusedThroughHandover(old, "itself");
  refusedThroughHandover(signedCopy(old, join(root, "elsewhere", "patchbay-secret")), "old-copy");
  refusedThroughHandover(signedCopy(old, stagedProgramOf(freshFolder("old-staged"))), "old-staged-other-data");
  const outside = signedCopy(program, join(root, "outside", "patchbay-secret"));
  refusedThroughHandover(outside, "new-copy");
  mkdirSync(dirname(stagedProgramOf(data)), { recursive: true });
  symlinkSync(outside, stagedProgramOf(data));
  try {
    refusedThroughHandover(stagedProgramOf(data), "new-link");
  } finally {
    rmSync(join(data, "secrets", "bin"), { recursive: true, force: true });
  }
  assert.ok(!journalResults().includes("moved"));
});

test("handover.sock refuses any op but handover", async () => {
  for (const request of [{ op: "list" }, { op: "hello" }, { op: "show", name: "TOKEN" }, { op: "journal" }, { op: "handover" }]) {
    const replies = await talk(handoverSocketOf(data), `${JSON.stringify(request)}\n`);
    assert.deepEqual(replies, [DENIED], request.op);
  }
  noPresenceAsked();
  const listed = cli(old, ["list", "--data", data]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout).secrets.map((item) => item.name), ["TOKEN"]);
});
