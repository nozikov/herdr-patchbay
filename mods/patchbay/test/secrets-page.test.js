import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSecrets,
  parseJournal,
  validName,
  addProblem,
  grantLabel,
  grantTip,
  shownGrants,
  secretMeta,
  journalDays,
  failure,
  utf8Bytes,
  valueFileName,
  parseVars,
  varValueProblem,
  varNameProblem,
} from "../lib/secrets-page.js";

const NOW = new Date(2026, 10, 29, 15, 0).getTime();
const HOUR = 3600000;

const listing = (secrets) => JSON.stringify({ ok: true, secrets });
const secret = (name, extra = {}) => ({ name, projects: [], grants: [], lastGiven: null, unreadable: false, ...extra });

test("the list is sorted by name and keeps grants, projects, last given and unreadable", () => {
  const out = parseSecrets(
    listing([
      secret("ZED", { unreadable: true }),
      secret("ALPHA", {
        projects: ["p1"],
        lastGiven: 5,
        grants: [{ id: "U1", file: "/a/.env", display: "a env", project: "p1" }, { id: "U2", file: "/b", project: null }],
      }),
    ]),
  );
  assert.deepEqual(out.map((s) => s.name), ["ALPHA", "ZED"]);
  assert.equal(out[0].grants.length, 2);
  assert.equal(out[0].grants[1].display, undefined);
  assert.equal(out[0].grants[1].project, null);
  assert.equal(out[0].lastGiven, 5);
  assert.equal(out[1].unreadable, true);
});

test("a malformed or refused listing is null", () => {
  assert.equal(parseSecrets("not json"), null);
  assert.equal(parseSecrets(JSON.stringify({ ok: false })), null);
  assert.equal(parseSecrets(JSON.stringify({ ok: true })), null);
  assert.equal(parseSecrets(""), null);
});

test("the journal is newest first and fills missing project and reason with null", () => {
  const out = parseJournal(
    JSON.stringify({
      ok: true,
      lines: [
        { at: 1, command: "a", machine: "m", name: "X", result: "given" },
        { at: 3, command: "c", machine: "m", name: "Y", project: "p", reason: "no", result: "denied" },
      ],
    }),
  );
  assert.deepEqual(out.map((l) => l.at), [3, 1]);
  assert.equal(out[0].project, "p");
  assert.equal(out[0].reason, "no");
  assert.equal(out[1].project, null);
  assert.equal(out[1].reason, null);
});

test("a malformed journal is null", () => {
  assert.equal(parseJournal("{"), null);
  assert.equal(parseJournal(JSON.stringify({ ok: false })), null);
  assert.equal(parseJournal(JSON.stringify({ ok: true, lines: 3 })), null);
});

test("a name is a variable name: capital first, then capitals, digits or underscore, up to 64", () => {
  assert.equal(validName("A"), true);
  assert.equal(validName("API_KEY_2"), true);
  assert.equal(validName("A".repeat(64)), true);
  assert.equal(validName("A".repeat(65)), false);
  assert.equal(validName(""), false);
  assert.equal(validName("a"), false);
  assert.equal(validName("1A"), false);
  assert.equal(validName("_A"), false);
  assert.equal(validName("A-B"), false);
  assert.equal(validName("A\n"), false);
});

test("adding a name is invalid, or exists only for a readable secret", () => {
  const secrets = [secret("TAKEN"), secret("BROKEN", { unreadable: true })];
  assert.equal(addProblem("bad", secrets), "invalid");
  assert.equal(addProblem("TAKEN", secrets), "exists");
  assert.equal(addProblem("BROKEN", secrets), null);
  assert.equal(addProblem("FRESH", secrets), null);
});

test("a grant is labelled by its display, else by its file with ~ for the home folder", () => {
  assert.equal(grantLabel({ file: "/Users/a/p/.env", display: "shown" }, "/Users/a"), "shown");
  assert.equal(grantLabel({ file: "/Users/a/p/.env" }, "/Users/a"), "~/p/.env");
  assert.equal(grantLabel({ file: "/Users/ab/.env" }, "/Users/a"), "/Users/ab/.env");
  assert.equal(grantLabel({ file: "/Users/a" }, "/Users/a"), "~");
  assert.equal(grantLabel({ file: "/x/.env" }, ""), "/x/.env");
});

test("grantLabel shows the home folder as ~ in the displayed command too, only where a path starts", () => {
  assert.equal(grantLabel({ file: "/Users/a/p/run.sh", display: "/Users/a/p/run.sh --x" }, "/Users/a"), "~/p/run.sh --x");
  assert.equal(grantLabel({ file: "/f", display: "bash /Users/a/p/run.sh /Users/a" }, "/Users/a"), "bash ~/p/run.sh ~");
  assert.equal(grantLabel({ file: "/f", display: "cat /Users/ab/x /x/Users/a/y" }, "/Users/a"), "cat /Users/ab/x /x/Users/a/y");
  assert.equal(grantLabel({ file: "/f", display: "cat /Users/a.b/x" }, "/Users/a.b"), "cat ~/x");
});

test("a grant's tooltip is its full file and never the project it was given in: «Always» holds in every project of the secret", () => {
  assert.equal(grantTip({ file: "/Users/a/p/run.sh", project: "alpha", display: "run" }), "/Users/a/p/run.sh");
  assert.equal(grantTip({ file: "/x/tool", project: null }), "/x/tool");
  assert.equal(grantTip({ project: "alpha" }), "");
});

test("twin grants of one command from two projects show once: same file and same shown command, the first kept", () => {
  const twins = [
    { id: "1", file: "/w/run.sh", project: "alpha", display: "run.sh" },
    { id: "2", file: "/w/run.sh", project: "beta", display: "run.sh" },
    { id: "3", file: "/w/run.sh", project: "alpha", display: "run.sh --other" },
    { id: "4", file: "/w/x", project: null },
    { id: "5", file: "/w/x", project: "beta" },
  ];
  assert.deepEqual(shownGrants(twins).map((g) => g.id), ["1", "3", "4"]);
  assert.deepEqual(secretMeta(secret("X", { grants: twins }), NOW), { grants: 3, lastGiven: null });
});

test("meta is the grant count and the last given time", () => {
  const s = secret("X", { lastGiven: 9, grants: [{ id: "1", file: "/a", project: null }] });
  assert.deepEqual(secretMeta(s, NOW), { grants: 1, lastGiven: 9 });
  assert.deepEqual(secretMeta(secret("Y"), NOW), { grants: 0, lastGiven: null });
});

test("journal days group newest-first lines by calendar day", () => {
  const rows = [NOW - HOUR, NOW - 2 * HOUR, NOW - 20 * HOUR, NOW - 10 * 24 * HOUR].map((at) => ({ at }));
  const days = journalDays(rows, NOW);
  assert.deepEqual(days.map((d) => d.day), ["today", "yesterday", "older"]);
  assert.deepEqual(days.map((d) => d.rows.length), [2, 1, 1]);
  assert.deepEqual(journalDays([], NOW), []);
});

test("exit 69 tells which issuer problem it is", () => {
  assert.equal(failure(69, "patchbay-secret: the issuer is not running\n"), "notRunning");
  assert.equal(failure(69, "patchbay-secret: the program on the issuer's socket is not this program\n"), "otherBuild");
  assert.equal(failure(69, "patchbay-secret: the issuer at this folder runs in test mode\n"), "testMode");
  assert.equal(failure(69, "patchbay-secret: the issuer gave no answer\n"), "failed");
});

test("exit 77 maps each reason, and anything else is failed", () => {
  for (const reason of ["cancelled", "unknown", "exists", "unreadable", "invalid", "planted", "store"]) {
    assert.equal(failure(77, `patchbay-secret: NAME: ${reason}\n`), reason);
  }
  assert.equal(failure(77, "patchbay-secret: 3F2-9: unknown\n"), "unknown");
  assert.equal(failure(77, "patchbay-secret: unreadable\n"), "unreadable");
  assert.equal(failure(77, "patchbay-secret: NAME: refused\n"), "failed");
  assert.equal(failure(77, "patchbay-secret: NAME: weird\n"), "failed");
  assert.equal(failure(77, ""), "failed");
  assert.equal(failure(1, "patchbay-secret: NAME: unknown\n"), "failed");
});

const listOf = (secrets) => parseSecrets(JSON.stringify({ ok: true, secrets }));
const journalOf = (lines) => parseJournal(JSON.stringify({ ok: true, lines }));

test("a planted listing never throws: non-object elements, bad grants and projects are skipped", () => {
  assert.deepEqual(listOf([null, 3, "x", [], secret("OK")]).map((s) => s.name), ["OK"]);
  assert.deepEqual(listOf([secret("A", { grants: "x", projects: "y" })])[0].grants, []);
  assert.deepEqual(listOf([secret("A", { grants: "x", projects: "y" })])[0].projects, []);
  assert.deepEqual(listOf([secret("A", { grants: [null, 4, { file: "/f" }] })])[0].grants, []);
  assert.deepEqual(listOf([secret("A", { projects: ["p", 1, null, {}] })])[0].projects, ["p"]);
  assert.deepEqual(listOf([{ name: 7 }, { name: "" }, {}]), []);
});

test("listing text is capped and typed, numbers are finite or null, equal names do not break the sort", () => {
  const long = "x".repeat(1000000);
  const out = listOf([
    secret("B", { lastGiven: "5" }),
    secret("B", { lastGiven: Infinity }),
    secret("A".repeat(100), { projects: [long] }),
    secret("C", { grants: [{ id: long, file: long, display: long, project: long }] }),
  ]);
  assert.equal(out[0].name.length, 64);
  assert.equal(out[0].projects[0].length, 64);
  assert.equal(out[1].lastGiven, null);
  assert.equal(out[2].lastGiven, null);
  const g = out[3].grants[0];
  assert.equal(g.id.length, 64);
  assert.equal(g.file.length, 200);
  assert.equal(g.display.length, 200);
  assert.equal(g.project.length, 64);
  assert.equal(listOf([{ ...secret("D"), unreadable: "true" }])[0].unreadable, false);
});

test("a planted journal never throws: bad lines are dropped, fields are typed and capped", () => {
  assert.deepEqual(journalOf([null, 1, "s", {}, { at: 1 }]), []);
  const out = journalOf([
    { name: "X", at: "7", command: "c".repeat(1000000), machine: "m".repeat(500), result: "r".repeat(99), reason: 5 },
    { name: 9 },
    { name: "Y", at: NaN },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].at, 0);
  assert.equal(out[0].command, "c".repeat(200));
  assert.equal(out[0].machine.length, 64);
  assert.equal(out[0].result.length, 32);
  assert.equal(out[0].reason, null);
  assert.equal(out[1].at, 0);
});

test("a grant without a file still gets a string label", () => {
  assert.equal(grantLabel({}, "/h"), "");
  assert.equal(grantLabel({ file: 5 }, "/h"), "");
  assert.equal(grantLabel({ display: 3, file: "/a" }, undefined), "/a");
});

test("secretMeta accepts the clock", () => {
  assert.equal(secretMeta(secret("X"), NOW).grants, 0);
});

test("the refusal is the last line shaped patchbay-secret: ..., whatever follows it", () => {
  assert.equal(failure(77, "patchbay-secret: NAME: exists\nnoise\n"), "exists");
  assert.equal(failure(77, "noise\npatchbay-secret: NAME: planted\n"), "planted");
  assert.equal(failure(77, "NAME: exists\n"), "failed");
  assert.equal(failure(69, "patchbay-secret: the issuer is not running\nextra\n"), "notRunning");
  assert.equal(failure(77, undefined), "failed");
});

test("utf8Bytes counts what UTF-8 stores: ASCII 1, Cyrillic 2, CJK 3, an emoji 4, a lone surrogate 3 like its replacement", () => {
  for (const text of ["", "abc", "\u044f\u0437", "\u4e2d", "\u{1F511}", "a\ud800b", "\udfff", "x\u044f\u{1F511}\u4e2d"]) {
    assert.equal(utf8Bytes(text), new TextEncoder().encode(text).length, JSON.stringify(text));
  }
});

test("a value file name is value- and 32 hex characters, a new one each time", () => {
  const names = new Set(Array.from({ length: 50 }, () => valueFileName()));
  assert.equal(names.size, 50);
  for (const name of names) assert.match(name, /^value-[0-9a-f]{32}\.tmp$/);
});

test("the journal limit is one number the io and the page share, and its line names it in both languages", async () => {
  const { JOURNAL_LIMIT } = await import("../lib/secrets-page.js");
  const { t } = await import("../lib/i18n.js");
  assert.equal(JOURNAL_LIMIT, 500);
  assert.equal(t("en", "settings.secrets.journal.limit", { n: 7 }), "The last 7 are shown");
  assert.equal(t("ru", "settings.secrets.journal.limit", { n: 7 }), "Показаны последние 7");
});

test("parseVars takes the vars line with off, drops rows with bad names or non-string values", () => {
  const line = JSON.stringify({ ok: true, variables: [
    { at: 5, name: "B_URL", value: "https://b.example" }, { at: 7, name: "A_HOST", value: "a" },
    { at: 1, name: "bad-name", value: "x" }, { at: 1, name: "NUM", value: 3 }, { at: 1, value: "x" }, "row", null,
    { name: "NO_TIME", value: "v" }, { at: 2, name: "LONG", value: "x".repeat(20000) },
  ] });
  const out = parseVars(line);
  assert.equal(out.off, false);
  assert.deepEqual(out.vars.map((x) => x.name), ["A_HOST", "B_URL", "LONG", "NO_TIME"]);
  assert.deepEqual(out.vars[0], { name: "A_HOST", value: "a", changedAt: 7 });
  assert.equal(out.vars[2].value.length, 20000, "a value is never clipped");
  assert.equal(out.vars[3].changedAt, 0);
  assert.deepEqual(parseVars(JSON.stringify({ off: true, ok: true, variables: [] })), { vars: [], off: true });
  assert.equal(parseVars(JSON.stringify({ ok: false, reason: "store" })), null);
  assert.equal(parseVars(JSON.stringify({ ok: true })), null);
  assert.equal(parseVars("not json"), null);
});

test("varValueProblem: empty; oneLine for \\n \\t U+200B U+202E U+2028; tooLong past 16 KiB; null for quotes and dollars", () => {
  assert.equal(varValueProblem(""), "empty");
  for (const bad of ["a\nb", "a\tb", "a\u200Bb", "a\u202Eb", "a\u2028b", "a\u2029b", "a\rb", "\u0000", "a\uFEFFb"]) {
    assert.equal(varValueProblem(bad), "oneLine", JSON.stringify(bad));
  }
  assert.equal(varValueProblem("x".repeat(16385)), "tooLong");
  assert.equal(varValueProblem("\u044f".repeat(8193)), "tooLong");
  assert.equal(varValueProblem("x".repeat(16384)), null);
  for (const good of ["it's \"$HOME\" `id` \\ ; …", "jdbc:oracle:thin:@//db:1521/X?a=1&b=2", "\u0440\u0443\u0441"]) {
    assert.equal(varValueProblem(good), null, good);
  }
});

test("varNameProblem and addProblem see both kinds, including an unreadable secret's name", () => {
  const secrets = [secret("TAKEN"), secret("BROKEN", { unreadable: true })];
  const vars = [{ name: "JIRA_URL", value: "u", changedAt: 1 }];
  assert.equal(varNameProblem("bad", vars, secrets), "badName");
  assert.equal(varNameProblem("TAKEN", vars, secrets), "exists");
  assert.equal(varNameProblem("BROKEN", vars, secrets), "exists");
  assert.equal(varNameProblem("JIRA_URL", vars, secrets), "exists");
  assert.equal(varNameProblem("FRESH", vars, secrets), null);
  assert.equal(addProblem("JIRA_URL", secrets, vars), "exists");
  assert.equal(addProblem("BROKEN", secrets, vars), null, "a secret is entered again over its unreadable name");
  assert.equal(addProblem("FRESH", secrets), null);
});

test("parseSecrets ignores the list's variables array", () => {
  const out = parseSecrets(JSON.stringify({ ok: true, secrets: [{ name: "A_KEY" }], variables: [{ at: 1, name: "B_URL" }], variablesOff: true }));
  assert.deepEqual(out.map((s) => s.name), ["A_KEY"]);
});

test("the reason words off, no-secret and last-secret map to their own keys, not failed", () => {
  assert.equal(failure(77, "patchbay-secret: JIRA_URL: off\n"), "off");
  assert.equal(failure(77, "patchbay-secret: JIRA_URL: no-secret\n"), "noSecret");
  assert.equal(failure(77, "patchbay-secret: JIRA_TOKEN: last-secret\n"), "lastSecret");
});
