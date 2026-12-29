import { test } from "node:test";
import assert from "node:assert/strict";
import { createdToOpen, isDoc, ownFile, lookDue, rereadEvery, QUIET_SAFETY, SOON, YOUNG } from "../lib/created.js";

const F = (path, at) => ({ path, at });

test("isDoc: .md, .markdown and .txt only", () => {
  for (const p of ["/a/b.md", "/a/B.MARKDOWN", "/a/n.txt"]) assert.equal(isDoc(p), true, p);
  for (const p of ["/a/b.js", "/a/md", "/a/b.mdx", "/a/.txt/x", ""]) assert.equal(isDoc(p), false, p);
});

test("a document created after the start, by the shown session, opens", () => {
  const start = createdToOpen(null, [F("/old.md", 1)], { fresh: true, shown: true });
  assert.equal(start.open, null, "history from the first read never opens");
  const next = createdToOpen(start.seen, [F("/old.md", 1), F("/new.md", 5)], { fresh: false, shown: true });
  assert.deepEqual(next.open, F("/new.md", 5));
  const again = createdToOpen(next.seen, [F("/old.md", 1), F("/new.md", 5)], { fresh: false, shown: true });
  assert.equal(again.open, null, "once");
});

test("an overwrite (no new entry), a code file, a hidden session and a fresh re-read (after a shrink or a jump past the cap: history again) open nothing", () => {
  const { seen } = createdToOpen(null, [], { fresh: true, shown: true });
  assert.equal(createdToOpen(seen, [F("/x.js", 2)], { fresh: false, shown: true }).open, null);
  const hidden = createdToOpen(seen, [F("/h.md", 3)], { fresh: false, shown: false });
  assert.equal(hidden.open, null);
  assert.equal(createdToOpen(hidden.seen, [F("/h.md", 3)], { fresh: false, shown: true }).open, null, "not later either");
  assert.equal(createdToOpen(seen, [F("/r.md", 4)], { fresh: true, shown: true }).open, null, "a fresh re-read is history again");
});

test("several new documents in one read: the newest opens", () => {
  const { seen } = createdToOpen(null, [], { fresh: true, shown: true });
  assert.deepEqual(createdToOpen(seen, [F("/a.md", 1), F("/b.txt", 2), F("/c.js", 3)], { fresh: false, shown: true }).open, F("/b.txt", 2));
});

const H = "/Users/x";

test("a fresh read (a new session's first): what was created since the sidebar started opens, older not", () => {
  const boot = 1000;
  assert.deepEqual(createdToOpen(null, [F("/a.md", 999), F("/b.md", 1000)], { fresh: true, shown: true, boot, home: H }).open, F("/b.md", 1000));
  assert.equal(createdToOpen(null, [F("/a.md", 999)], { fresh: true, shown: true, boot, home: H }).open, null);
  const first = createdToOpen(null, [F("/b.md", 1000)], { fresh: true, shown: true, boot, home: H });
  assert.equal(createdToOpen(first.seen, [F("/b.md", 1000)], { fresh: true, shown: true, boot, home: H }).open, null, "never twice");
});

test("Claude's own files (memory, plans, anything under ~/.claude, with . and .. resolved, never above /) never open", () => {
  for (const p of [`${H}/.claude/projects/p/memory/a.md`, `${H}/.claude/plans/p.md`, `${H}/./.claude/x/y.md`, `${H}/a/../.claude/n.txt`, `${H}/.claude`]) {
    assert.equal(ownFile(p, H), true, p);
    assert.equal(createdToOpen(new Set(), [F(p, 5)], { fresh: false, shown: true, home: H }).open, null, p);
  }
  assert.equal(ownFile("/../../.claude/a.md", "/"), true, "never above /");
  for (const p of [`${H}/.claudex/a.md`, `${H}/p/.claude.md`, "/tmp/.claude/a.md", `${H}/notes.md`]) assert.equal(ownFile(p, H), false, p);
  assert.deepEqual(createdToOpen(new Set(), [F(`${H}/notes.md`, 5)], { fresh: false, shown: true, home: H }).open, F(`${H}/notes.md`, 5));
});

test("shown is asked only when there is a new document to open", () => {
  let asked = 0;
  const shown = () => { asked++; return true; };
  const { seen } = createdToOpen(null, [F("/a.md", 1)], { fresh: true, shown, home: H });
  createdToOpen(seen, [F("/a.md", 1)], { fresh: false, shown, home: H });
  createdToOpen(seen, [F("/a.md", 1), F("/b.js", 2)], { fresh: false, shown, home: H });
  assert.equal(asked, 0);
  assert.deepEqual(createdToOpen(seen, [F("/c.md", 3)], { fresh: false, shown, home: H }).open, F("/c.md", 3));
  assert.equal(asked, 1);
});

test("lookDue: a session with no log yet is looked up every SOON while YOUNG (its first turn's files open only once its log is read), then every SAFETY", () => {
  const SAFETY = 30000, since = 0;
  assert.equal(lookDue({ since, lookedAt: 0 }, 10, SAFETY), true);
  assert.equal(lookDue({ since, lookedAt: 100 }, 100 + SOON - 1, SAFETY), false);
  assert.equal(lookDue({ since, lookedAt: 100 }, 100 + SOON, SAFETY), true);
  assert.equal(lookDue({ since, lookedAt: YOUNG }, YOUNG + SOON, SAFETY), false);
  assert.equal(lookDue({ since, lookedAt: YOUNG }, YOUNG + SAFETY, SAFETY), true);
});

test("rereadEvery: a log nobody may be writing unseen (Herdr says the agent does not work, its last turn ended, its folder is watched) is looked at every five minutes, any other every SAFETY", () => {
  const SAFETY = 30000;
  assert.equal(QUIET_SAFETY, 300000);
  assert.equal(rereadEvery({ status: "idle", turnState: "ended", watched: true }, SAFETY), QUIET_SAFETY);
  assert.equal(rereadEvery({ status: "blocked", turnState: null, watched: true }, SAFETY), QUIET_SAFETY);
  assert.equal(rereadEvery({ status: "working", turnState: "ended", watched: true }, SAFETY), SAFETY);
  assert.equal(rereadEvery({ status: "idle", turnState: "running", watched: true }, SAFETY), SAFETY, "the log says a turn is on, whatever Herdr says");
  assert.equal(rereadEvery({ status: "idle", turnState: "ended", watched: false }, SAFETY), SAFETY, "no watcher: the safety look is the only one");
});
