import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionState, endsWithQuestion, replyParts } from "../lib/state.js";

const base = { live: "idle", pendingAsk: false, lastAssistantText: "Сделал.", lastAssistantAt: 100, lastUserAt: 50, seenAt: 0, dismissedAt: 0, logExists: true };
const st = (o) => sessionState({ ...base, ...o });
test("a question is the last paragraph outside code fences ending in ?, past trailing marks and emoji (a ZWJ sequence, a flag, a keycap)", () => {
  for (const s of ["Готово. Что-нибудь ещё?", "Поправить в ветке или завести подзадачу?", "**Коммитить?**", "Запускать? 🚀", "Готово? 👩‍💻", "Какой выбрать? 1️⃣", "Флаг? 🇷🇺", "Ок? #️⃣"]) assert.equal(endsWithQuestion(s), true, s);
  for (const s of ["Готово.", "Вопрос был: зачем? Ответ: незачем.", "Смотри:\n```\nSELECT 1 WHERE a = ?\n```", "", "Шаг 1"]) assert.equal(endsWithQuestion(s), false, s);
});
test("a reply's text is read apart once: every session is looked at on every render, and Herdr stops a render after about 50 ms", () => {
  const reply = (n) => `Reply ${n}.\n\nGo on?`;
  const first = replyParts(reply(1));
  assert.deepEqual(first, { plain: reply(1), paragraph: "Go on?", short: "Go on?", question: true });
  assert.equal(replyParts(`${"Reply 1."}\n\nGo on?`), first);
  for (let n = 2; n < 100; n++) replyParts(reply(n));
  assert.equal(replyParts(reply(1)), first, "a hundred sessions' replies are all kept");
  for (let n = 100; n < 2000; n++) replyParts(reply(n));
  assert.notEqual(replyParts(reply(1)), first, "but not every reply ever seen");
  assert.deepEqual(replyParts(null), { plain: "", paragraph: "", short: "", question: false });
});
test("blocked is waiting and blocking", () => assert.deepEqual(st({ live: "blocked" }), { state: "waiting", blocking: true }));
test("formal ask is blocking even if Herdr says done", () => assert.deepEqual(st({ live: "done", pendingAsk: true }), { state: "waiting", blocking: true }));
test("text question is waiting, not blocking", () => assert.deepEqual(st({ live: "done", lastAssistantText: "В ветке?" }), { state: "waiting", blocking: false }));
test("opened but unanswered becomes seen", () => assert.equal(st({ live: "idle", lastAssistantText: "В ветке?", seenAt: 150 }).state, "seen"));
test("dismissed question is idle", () => assert.equal(st({ lastAssistantText: "В ветке?", seenAt: 150, dismissedAt: 160 }).state, "idle"));
test("a subagent asking for permission blocks its parent too, though the parent itself is working", () => assert.deepEqual(st({ live: "working", childBlocked: true }), { state: "waiting", blocking: true }));
test("blocked stays waiting after being seen", () => assert.equal(st({ live: "blocked", seenAt: 150 }).state, "waiting"));
test("answered question is not waiting", () => assert.equal(st({ live: "working", lastAssistantText: "В ветке?", lastUserAt: 120 }).state, "working"));
test("done until seen, then idle", () => { assert.equal(st({ live: "done" }).state, "done"); assert.equal(st({ live: "done", seenAt: 150 }).state, "idle"); });
test("a session marked unread after it was seen is done", () => {
  const seen = { live: "idle", seenAt: 100, lastAssistantAt: 50 };
  assert.deepEqual(st({ ...seen, unreadAt: 200 }), { state: "done", blocking: false });
  assert.equal(st({ ...seen, unreadAt: 50 }).state, "idle");
  assert.equal(st({ ...seen, live: "working", unreadAt: 200 }).state, "working");
  assert.equal(st({ ...seen, live: "blocked", unreadAt: 200 }).state, "waiting");
});
test("a seen question marked unread is waiting again", () => {
  const seen = { live: "idle", lastAssistantText: "В ветке?", seenAt: 150 };
  assert.equal(st(seen).state, "seen");
  assert.equal(st({ ...seen, unreadAt: 200 }).state, "waiting");
  assert.equal(st({ ...seen, unreadAt: 100 }).state, "seen");
});
test("no process is sleeping, no log is lost", () => { assert.equal(st({ live: null }).state, "sleeping"); assert.equal(st({ logExists: false }).state, "lost"); });

test('a completed Codex turn settles stale working (Herdr can still say working); blocked and Claude retain their state', () => {
  assert.equal(st({ live: 'working', agent: 'codex', turnState: 'ended', seenAt: 150 }).state, 'idle');
  assert.equal(st({ live: 'working', agent: 'codex', turnState: 'running' }).state, 'working');
  assert.equal(st({ live: 'working', agent: 'codex', turnState: null }).state, 'working');
  assert.equal(st({ live: 'working', agent: 'claude', turnState: 'ended' }).state, 'working');
  assert.equal(st({ live: 'blocked', agent: 'codex', turnState: 'ended' }).state, 'waiting');
});

test("each early return and the fade, captured before the split", () => {
  assert.deepEqual(st({ live: undefined }), { state: "sleeping", blocking: false });
  assert.deepEqual(st({ live: "idle", childBlocked: true }), { state: "waiting", blocking: true });
  assert.deepEqual(st({ logExists: false, live: "blocked" }), { state: "lost", blocking: false });
  const late = 100 + 15 * 60 * 1000;
  assert.deepEqual(st({ live: "done", highlight: false, now: late }), { state: "seen", blocking: false, faded: true });
  assert.deepEqual(st({ live: "working", agent: "codex", turnState: "ended", highlight: false, now: late }), { state: "seen", blocking: false, faded: true });
  assert.deepEqual(st({ live: "working", agent: "codex", turnState: "ended" }), { state: "done", blocking: false });
  assert.deepEqual(st({ live: "done", highlight: true, now: late }), { state: "done", blocking: false });
  assert.deepEqual(st({ live: "done", highlight: false, now: late - 1 }), { state: "done", blocking: false });
  assert.deepEqual(st({ live: "working", agent: "codex", turnState: "ended", lastAssistantText: "В ветке?" }), { state: "waiting", blocking: false });
});

test("a session whose own turn ended while its helpers still work is working, not free and not done", () => {
  assert.equal(st({ childWorking: true }).state, "working");
  assert.equal(st({ childWorking: true, live: "done" }).state, "working");
  assert.equal(st({ childWorking: true, unreadAt: 200 }).state, "working");
  assert.equal(st({ childWorking: false, live: "done" }).state, "done");
});

test("helpers working do not hide what the session itself needs from the person", () => {
  assert.equal(st({ childWorking: true, live: "blocked" }).state, "waiting");
  assert.equal(st({ childWorking: true, pendingAsk: true }).state, "waiting");
  assert.equal(st({ childWorking: true, lastAssistantText: "Какой вариант берём?" }).state, "waiting");
  assert.equal(st({ childWorking: true, live: null }).state, "sleeping");
});

test("a long last paragraph is cut from the front at a sentence start, or else at a word start with «…», never in the middle of a word", () => {
  const head = "Начало длинного абзаца, которое не влезает в строку и будет отрезано целиком без следа. ";
  const said = "Сохранено в ветке; после правки вида у CardHtmlTest упадут два снимка, их надо обновить отдельно.";
  assert.equal(replyParts(head + said).short, said);
  const words = `${"слово ".repeat(40)}конец`;
  const short = replyParts(words).short;
  assert.ok(short.startsWith("…слово "), short);
  assert.ok(short.endsWith("конец"));
  assert.ok([...short].length <= 120);
});
