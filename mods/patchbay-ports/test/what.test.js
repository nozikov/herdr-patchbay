import { test } from "node:test";
import assert from "node:assert/strict";
import { whatOf } from "../lib/what.js";

const cases = [
  ["java", "java -cp x com.acme.PrtApplication", "java · PrtApplication"],
  ["java", "java -jar /x/app-1.2.jar", "java · app-1.2.jar"],
  ["node", "node /x/node_modules/.bin/vite --host", "node · vite"],
  ["python3", "python3 -m http.server 3000", "python3 · http.server"],
  ["node", "node", "node"],
  ["redis-ser", "redis-server *:6379", "redis-server"],
  ["java", "java -classpath a:b com.acme.Main", "java · Main"],
  ["node", "node --inspect /x/y.js", "node · y.js"],
];

for (const [command, args, expected] of cases) {
  test(`${args} is named ${expected}`, () => {
    assert.equal(whatOf(command, args), expected);
  });
}

test("no arguments known: the command alone", () => {
  assert.equal(whatOf("node", ""), "node");
});

const hardCases = [
  ["java", "/Applications/IntelliJ IDEA.app/Contents/jbr/bin/java -Dx=1 -cp a b.Main", "java · Main"],
  ["java", "java --class-path a com.acme.Main", "java · Main"],
  ["node", "node -r ts-node/register /x/app.ts", "node · app.ts"],
  ["java", "java -Dx=1 -Xmx2g -jar /x/app.jar", "java · app.jar"],
];

for (const [command, args, expected] of hardCases) {
  test(`${args} is named ${expected} (paths with spaces, long flags)`, () => {
    assert.equal(whatOf(command, args), expected);
  });
}

const realCases = [
  ["Python", "/opt/homebrew/Frameworks/Python.app/Contents/MacOS/Python -m http.server 8000", "Python · http.server"],
  ["java", "/Library/Java/jdk/bin/java @/private/var/folders/x/idea_arg_file123 -Dx=1", "java"],
  ["java", "java @/tmp/argfile com.acme.PrtApplication", "java · PrtApplication"],
  ["bun", "bun run dev", "bun · dev"],
  ["deno", "deno run -A main.ts", "deno · main.ts"],
  ["postgres", "/opt/homebrew/opt/postgresql@16/bin/postgres -D /opt/homebrew/var/postgresql@16", "postgres"],
  ["Google Drive", "/Applications/Google Drive.app/Contents/MacOS/Google Drive --single_process", "Google Drive"],
  ["npx", "npx @scope/pkg", "npx · pkg"],
];

for (const [command, args, expected] of realCases) {
  test(`${args} is named ${expected} (real command lines)`, () => {
    assert.equal(whatOf(command, args), expected);
  });
}
