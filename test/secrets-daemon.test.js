import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { builtSecretProgram } from "./secrets-build.mjs";

const SENTINEL = "s3cr3t-SENTINEL-daemon";
const START_LIMIT_MS = 10000;
const POLL_MS = 50;
const TALK_LIMIT_MS = 5000;
const UNANSWERED_CONNECT_MS = 300;
const RUN_LIMIT_MS = 10000;
const PRIVATE_FILE = 0o600;
const PRIVATE_FOLDER = 0o700;
const EXIT_USAGE = 64;
const EXIT_UNAVAILABLE = 69;
const GUARD_MESSAGE = /^patchbay-secret: (a test store and --presence yes\|no\|wait need an existing --data folder of yours other than|--presence yes\|no\|wait needs a test store|--config and --answer-wait need a test store|the keychain store needs the real data folder)/;
const SOCKET_PATH_LIMIT = 104;

const socketOf = (dir) => join(dir, "secrets", "issuer.sock");
const asksOf = (dir) => join(dir, "secret-asks");
const modeOf = (path) => statSync(path).mode & 0o777;

let program;
let data;
let daemon;
let daemonOutput = "";

async function waitFor(check) {
  const end = Date.now() + START_LIMIT_MS;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting for the daemon");
    await delay(POLL_MS);
  }
}

async function startDaemon(dir) {
  const child = spawn(program, ["daemon", "--data", dir, "--store", "memory", "--presence", "yes"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { daemonOutput += chunk; });
  child.stderr.on("data", (chunk) => { daemonOutput += chunk; });
  await waitFor(() => existsSync(socketOf(dir)) || child.exitCode !== null);
  assert.ok(existsSync(socketOf(dir)), daemonOutput);
  return child;
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await exited;
}

const lines = (requests) => requests.map((r) => `${JSON.stringify(r)}\n`).join("");
const replies = (text) => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));

function talk(socket, request) {
  return new Promise((resolve) => {
    let text = "";
    let timedOut = false;
    const client = net.connect(socket);
    client.setEncoding("utf8");
    client.setTimeout(TALK_LIMIT_MS, () => {
      timedOut = true;
      client.destroy();
    });
    let sent = false;
    const send = () => {
      if (sent || client.destroyed) return;
      sent = true;
      client.write(request);
    };
    client.on("data", (chunk) => {
      text += chunk;
      send();
    });
    client.on("error", () => {});
    client.on("connect", () => setTimeout(send, UNANSWERED_CONNECT_MS));
    client.on("close", () => resolve({ text, closedByDaemon: !timedOut }));
  });
}

function list(dir) {
  return spawnSync(program, ["list", "--data", dir], { encoding: "utf8", timeout: RUN_LIMIT_MS });
}

before(async () => {
  program = await builtSecretProgram();
  data = mkdtempSync(join(tmpdir(), "pbs-"));
  mkdirSync(asksOf(data), { recursive: true });
  writeFileSync(join(asksOf(data), `${"0".repeat(32)}.json`), "{}");
  mkdirSync(join(data, "secrets", "incoming"), { recursive: true });
  writeFileSync(join(data, "secrets", "incoming", "left-over"), SENTINEL);
  daemon = await startDaemon(data);
});

after(async () => {
  await stop(daemon);
  if (data) rmSync(data, { recursive: true, force: true });
});

test("a plain socket client that is not the program is refused", async () => {
  const issue = { op: "issue", names: ["TOKEN"], argv: ["node"], cwd: data, path: "/usr/bin:/bin", lang: "en" };
  const add = { op: "add", name: "TOKEN", value: SENTINEL, projects: [] };
  const reply = await talk(socketOf(data), lines([add, issue]));
  assert.ok(reply.closedByDaemon);
  assert.deepEqual(replies(reply.text), [{ ok: false, reason: "denied", test: true }]);
  assert.deepEqual(readdirSync(asksOf(data)), []);
  const listed = list(data);
  assert.equal(listed.status, 0, listed.stderr);
  assert.deepEqual(JSON.parse(listed.stdout), { ok: true, secrets: [], test: true });
});

test("a client refuses a socket path that is a symbolic link", () => {
  const linked = mkdtempSync(join(tmpdir(), "pbs-link-"));
  try {
    mkdirSync(join(linked, "secrets"));
    symlinkSync(socketOf(data), socketOf(linked));
    const run = list(linked);
    assert.equal(run.status, EXIT_UNAVAILABLE);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr, "patchbay-secret: the issuer's socket is a symbolic link\n");
  } finally {
    rmSync(linked, { recursive: true, force: true });
  }
});

test("the program's own client is served", () => {
  const run = list(data);
  assert.equal(run.status, 0, `${run.error ?? ""}\n${run.stderr}`);
  assert.equal(run.stdout.trim(), JSON.stringify({ ok: true, secrets: [], test: true }));
});

test("the socket and folders are 0600/0700", () => {
  assert.equal(modeOf(socketOf(data)), PRIVATE_FILE);
  assert.ok(statSync(socketOf(data)).isSocket());
  assert.equal(modeOf(join(data, "secrets")), PRIVATE_FOLDER);
  assert.equal(modeOf(asksOf(data)), PRIVATE_FOLDER);
  assert.ok(!existsSync(join(data, "secrets", "incoming")));
});

test("at start the daemon sweeps its ask folder and the value folder of earlier builds", () => {
  assert.deepEqual(readdirSync(asksOf(data)), []);
  assert.ok(!existsSync(join(data, "secrets", "incoming")));
});

test("the daemon prints nothing while it serves", () => {
  assert.equal(daemonOutput, "");
});

test("the keychain store refuses a data folder that comes from HOME or HERDR_APP_HOME instead of the account's home", () => {
  const home = mkdtempSync(join(tmpdir(), "pbs-home-"));
  try {
    const longHome = join(home, "h".repeat(SOCKET_PATH_LIMIT));
    mkdirSync(join(longHome, ".config", "herdr-app", "data", "patchbay"), { recursive: true });
    const plainEnv = { ...process.env, HOME: longHome };
    delete plainEnv.HERDR_APP_HOME;
    const plain = spawnSync(program, ["daemon"], { encoding: "utf8", env: plainEnv, timeout: RUN_LIMIT_MS });
    assert.equal(plain.status, EXIT_USAGE, plain.stderr);
    assert.match(plain.stderr, /^patchbay-secret: the keychain store needs the real data folder .*another data folder needs a test store\n$/);
    const customApp = join(home, "a".repeat(SOCKET_PATH_LIMIT));
    mkdirSync(join(customApp, "data", "patchbay"), { recursive: true });
    const custom = spawnSync(program, ["daemon"], { encoding: "utf8", env: { ...plainEnv, HERDR_APP_HOME: customApp }, timeout: RUN_LIMIT_MS });
    assert.equal(custom.status, EXIT_USAGE, custom.stderr);
    assert.match(custom.stderr, /a custom HERDR_APP_HOME .* is not supported\n$/);
    assert.ok(!existsSync(join(longHome, ".config", "herdr-app", "data", "patchbay", "secrets")));
    assert.ok(!existsSync(join(customApp, "data", "patchbay", "secrets")));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the memory store, test presence and --config are refused for the real data folder, test presence without a test store, the keychain for any other folder", () => {
  const home = mkdtempSync(join(tmpdir(), "pbs-home-"));
  try {
    const real = join(home, "data", "patchbay");
    mkdirSync(real, { recursive: true });
    const literal = join(home, ".config", "herdr-app", "data", "patchbay");
    mkdirSync(literal, { recursive: true });
    const env = { ...process.env, HOME: home, HERDR_APP_HOME: join(home, "elsewhere") };
    const realEnv = { ...env, HERDR_APP_HOME: home };
    const unbindable = join(home, "u".repeat(SOCKET_PATH_LIMIT));
    mkdirSync(unbindable);
    assert.ok(socketOf(unbindable).length > SOCKET_PATH_LIMIT);
    const runs = [
      [realEnv, ["daemon", "--data", real, "--store", "memory", "--presence", "yes"]],
      [realEnv, ["daemon", "--data", `${real}/`, "--store", "memory", "--presence", "no"]],
      [realEnv, ["daemon", "--store", "memory", "--presence", "yes"]],
      [env, ["daemon", "--data", literal, "--store", "memory", "--presence", "yes"]],
      [env, ["daemon", "--data", join(home, "other"), "--presence", "yes"]],
      [env, ["daemon", "--data", join(home, "other"), "--presence", "no"]],
      [realEnv, ["daemon", "--data", real, "--config", join(home, "config.json")]],
      [realEnv, ["daemon", "--config", join(home, "config.json")]],
      [realEnv, ["daemon", "--data", real, "--answer-wait", "1"]],
      [env, ["daemon", "--data", join(home, "missing"), "--store", "memory", "--presence", "yes"]],
      [realEnv, ["daemon", "--data", join(home, "link"), "--store", "memory", "--presence", "yes"]],
      [env, ["daemon", "--data", unbindable]],
      [env, ["daemon", "--data", unbindable, "--store", "keychain"]],
      [env, ["daemon", "--data", unbindable, "--presence", "wait"]],
      [env, ["daemon", "--data", unbindable, "--config", join(home, "config.json")]],
      [env, ["daemon", "--data", unbindable, "--answer-wait", "1"]],
    ];
    symlinkSync(real, join(home, "link"));
    for (const [runEnv, args] of runs) {
      const run = spawnSync(program, args, { encoding: "utf8", env: runEnv, timeout: RUN_LIMIT_MS });
      assert.equal(run.status, EXIT_USAGE, `${args.join(" ")}\n${run.stderr}`);
      assert.match(run.stderr, GUARD_MESSAGE, args.join(" "));
      assert.ok(!existsSync(socketOf(real)), args.join(" "));
      assert.ok(!existsSync(socketOf(literal)), args.join(" "));
      assert.ok(!existsSync(socketOf(join(home, "other"))), args.join(" "));
      assert.ok(!existsSync(join(unbindable, "secrets")), args.join(" "));
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the program will not write into a connection to a named socket", async () => {
  const home = mkdtempSync(join(tmpdir(), "pbs-sock-"));
  const path = join(home, "catch.sock");
  let caught = "";
  const server = net.createServer((socket) => socket.on("data", (chunk) => { caught += chunk; }));
  await new Promise((resolve) => server.listen(path, resolve));
  const client = net.connect(path);
  await new Promise((resolve) => client.once("connect", resolve));
  try {
    const child = spawn(program, ["list", "--data", data], { stdio: ["ignore", client, "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const [code] = await new Promise((resolve) => child.once("exit", (...result) => resolve(result)));
    assert.equal(code, EXIT_USAGE);
    assert.equal(stderr, "");
    await delay(POLL_MS);
    assert.equal(caught, "");
  } finally {
    client.destroy();
    await new Promise((resolve) => server.close(resolve));
    rmSync(home, { recursive: true, force: true });
  }
});
