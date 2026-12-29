import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wordAt, declarationRegex, parseRg, isDeclaration, rankHits, SEARCH } from "../lib/search.js";
import { findDeclarations, findUsages } from "../search.js";

const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(here, "../../../tools/preview/text/code-tabs.json"), "utf8"));
const java = sample.java;

test("wordAt returns the identifier under the offset and nothing inside a number or outside the text", () => {
  const at = java.indexOf("findUser");
  assert.ok(at >= 0);
  assert.deepEqual(wordAt(java, at), { word: "findUser", start: at, end: at + 8 });
  assert.equal(wordAt("a = 12", 4), null);
  assert.equal(wordAt("abc", -1), null);
  assert.equal(wordAt("abc", 99), null);
  assert.equal(wordAt(null, 0), null);
});

test("declarationRegex is one rg-compatible pattern that matches the declaration shapes", () => {
  const re = declarationRegex("findUser");
  assert.equal(typeof re, "string");
  assert.equal(re.startsWith("(?:") && re.endsWith(")"), true);
  assert.equal(new RegExp(re).test("    public User findUser(long id) {"), true);
  assert.equal(new RegExp(declarationRegex("UserRepository")).test("public interface UserRepository extends"), true);
  assert.equal(new RegExp(declarationRegex("openCode")).test("function openCode("), true);
  assert.equal(new RegExp(declarationRegex("tabArgs")).test("export const tabArgs = ("), true);
});

test("isDeclaration tells a declaration line from a call or a mention", () => {
  assert.equal(isDeclaration("    public User findUser(long id) {", "findUser"), true);
  assert.equal(isDeclaration("public interface UserRepository extends", "UserRepository"), true);
  assert.equal(isDeclaration("function openCode(", "openCode"), true);
  assert.equal(isDeclaration("export const tabArgs = (", "tabArgs"), true);
  assert.equal(isDeclaration("User user = findUser(id);", "findUser"), false);
  assert.equal(isDeclaration("return users.findUser(id);", "findUser"), false);
  assert.equal(isDeclaration("new UserService(", "UserService"), false);
  assert.equal(isDeclaration("// findUser here", "findUser"), false);
});

test("parseRg turns --vimgrep lines into hits with paths relative to the root", () => {
  const out = "/r/src/A.java:23:17:    public User findUser(long id) {\n/r/src/B.java:5:1:x = 1:2:3\n";
  assert.deepEqual(parseRg(out, "/r"), [
    { path: "src/A.java", line: 23, text: "    public User findUser(long id) {" },
    { path: "src/B.java", line: 5, text: "x = 1:2:3" },
  ]);
  assert.deepEqual(parseRg("", "/r"), []);
  assert.deepEqual(parseRg(null, "/r"), []);
});

test("rankHits puts the from-file first, then its folder, then main before test", () => {
  const hits = [
    { path: "src/test/java/a/T.java", line: 1, text: "" },
    { path: "src/main/java/a/UserService.java", line: 30, text: "" },
    { path: "src/main/java/a/LoanService.java", line: 1, text: "" },
    { path: "src/main/java/a/UserService.java", line: 1, text: "" },
  ];
  assert.deepEqual(rankHits(hits, "src/main/java/a/UserService.java").map((h) => `${h.path}:${h.line}`), [
    "src/main/java/a/UserService.java:1",
    "src/main/java/a/UserService.java:30",
    "src/main/java/a/LoanService.java:1",
    "src/test/java/a/T.java:1",
  ]);
});

test("findDeclarations runs rg with the declaration regex, its root and the timeout, then ranks", async () => {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { code: 1, stdout: "", stderr: "" };
  };
  assert.deepEqual(await findDeclarations(exec, "/r", "findUser", "src/a/A.java", null), []);
  assert.equal(calls.length, 1);
  const { cmd, args, opts } = calls[0];
  assert.equal(cmd, "rg");
  assert.equal(args.at(-1), "/r");
  assert.equal(args.at(-2), declarationRegex("findUser"));
  assert.ok(args.includes("--vimgrep"));
  assert.ok(args.includes("--no-heading"));
  assert.ok(args.includes("!**/build/**"));
  assert.ok(args.includes("!**/node_modules/**"));
  assert.equal(opts.on, null);
  assert.equal(opts.timeout, SEARCH.timeout);
});

test("findUsages runs rg -w, drops declaration lines and caps 500 hits at SEARCH.cap", async () => {
  assert.deepEqual(await findUsages(async () => ({ code: 1, stdout: "", stderr: "" }), "/r", "findUser", null), []);
  const two = [
    "/r/src/A.java:23:1:    public User findUser(long id) {",
    "/r/src/A.java:30:1:        User user = findUser(id);",
  ].join("\n");
  const kept = await findUsages(async () => ({ code: 0, stdout: two }), "/r", "findUser", null);
  assert.deepEqual(kept.map((h) => h.line), [30]);
  const many = Array.from({ length: 500 }, (_, i) => `/r/src/a/F${i}.java:${i + 1}:1:        service.findUser(${i});`).join("\n");
  const capped = await findUsages(async () => ({ code: 0, stdout: many }), "/r", "findUser", null);
  assert.equal(capped.length, SEARCH.cap);
});

test("rg answers in any order, so usages come sorted as IDEA lists them: main code before tests, then by path and line", async () => {
  const out = ["/r/src/test/b/BTest.java:3:1:  findUser(1);", "/r/src/main/b/B.java:9:1:  x.findUser(2);", "/r/src/main/a/A.java:7:1:  y.findUser(3);", "/r/src/main/a/A.java:2:1:  findUser(4);"].join("\n");
  const exec = async () => ({ code: 0, stdout: out, stderr: "" });
  const hits = await findUsages(exec, "/r", "findUser", null);
  assert.deepEqual(hits.map((h) => `${h.path}:${h.line}`), ["src/main/a/A.java:2", "src/main/a/A.java:7", "src/main/b/B.java:9", "src/test/b/BTest.java:3"]);
});

test("findUsages lists the usages in the file it was asked from first, as IDEA's popup does", async () => {
  const out = ["/r/src/a/Other.java:5:9:    x.findUser(1);", "/r/src/b/UserService.java:30:21:        User user = findUser(id);"].join("\n");
  const hits = await findUsages(async () => ({ code: 0, stdout: out }), "/r", "findUser", null, "src/b/UserService.java");
  assert.deepEqual(hits.map((h) => h.path), ["src/b/UserService.java", "src/a/Other.java"]);
});

test("a search that could not run is told apart from one that found nothing", async () => {
  const missing = async () => { throw new Error("rg: command not found"); };
  assert.equal(await findDeclarations(missing, "/r", "findUser", "src/a/A.java", null), null);
  assert.equal(await findUsages(missing, "/r", "findUser", null), null);
});
