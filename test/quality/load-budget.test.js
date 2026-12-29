import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atBase } from '../../tools/quality/lib/git.mjs';
import { BUDGET, breakdown, ceilingIssues, facts, failuresOf, flat, growthIssues, measure, shrunk } from '../../tools/perf/budget.mjs';
import { counts, processName, resetWorld, setShared, shared, sharedKeys, utf8Bytes, world } from '../../tools/perf/host.mjs';
import { DEAD, hasOwner, namesInCode, sharedSizes } from '../../tools/perf/shared-keys.mjs';
import { stage } from '../../tools/perf/stage.mjs';
import { div } from '../../tools/perf/kit.mjs';
import { fixture } from './kit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SECOND = 1000;
const STEP_OF_A_WORKING_LIGHT_MS = 175;
const MINUTE_AT_WORK_MS = 60 * SECOND;

function withAllowed(ids, run) {
  const before = process.env.QUALITY_ALLOW;
  const write = process.stderr.write;
  let warned = '';
  process.env.QUALITY_ALLOW = ids;
  process.stderr.write = (chunk) => { warned += chunk; return true; };
  try { return { result: run(), warned }; } finally {
    process.stderr.write = write;
    if (before === undefined) delete process.env.QUALITY_ALLOW; else process.env.QUALITY_ALLOW = before;
  }
}

fixture('ceiling: more load than the ceiling fails, less asks to lower it, load without a ceiling fails, a gone entry is removed', () => {
  const ceilings = { 'timers per second': { 'all views': 200 }, 'processes per minute': 90 };
  assert.deepEqual(ceilingIssues(ceilings, ceilings), []);
  assert.match(ceilingIssues(ceilings, { 'timers per second': { 'all views': 201 }, 'processes per minute': 90 })[0], /timers per second \/ all views grew: 201 > ceiling 200/);
  assert.match(ceilingIssues(ceilings, { 'timers per second': { 'all views': 200 }, 'processes per minute': 60 })[0], /down to 60, lower the ceiling to 60 \(npm run debt:shrink\)/);
  assert.match(ceilingIssues(ceilings, { ...ceilings, 'host calls per second': { panes: 3 } })[0], /host calls per second \/ panes is 3 and has no ceiling/);
  assert.match(ceilingIssues(ceilings, { 'processes per minute': 90 })[0], /timers per second \/ all views is gone, remove the entry/);
});

fixture('ceiling: a counter at zero needs no entry', () => {
  assert.deepEqual(ceilingIssues({}, { 'setShared per minute': 0 }), []);
});

fixture('against the base: a raised or new ceiling fails, a lowered one passes, a base without the budget passes', () => {
  const base = { 'processes per minute': 90, 'shared kilobytes': { 'all keys': 105 } };
  assert.deepEqual(growthIssues(base, { 'processes per minute': 20, 'shared kilobytes': { 'all keys': 105 } }), []);
  assert.match(growthIssues(base, { 'processes per minute': 91 })[0], /processes per minute is 91 \(was 90\), the load budget only shrinks/);
  assert.match(growthIssues(base, { 'shared kilobytes': { 'largest key': 9 } })[0], /shared kilobytes \/ largest key is 9 \(new entry\).*QUALITY_ALLOW=load:shared kilobytes \/ largest key/);
  assert.deepEqual(growthIssues(null, { 'processes per minute': 500 }), []);
});

fixture('against the base: QUALITY_ALLOW=load:<counter> lets a meant raise through, loudly, and no other counter with it', () => {
  const base = { 'processes per minute': 90, 'redraws per second': 1 };
  const raised = { 'processes per minute': 95, 'redraws per second': 2 };
  const { result, warned } = withAllowed('load:processes per minute', () => growthIssues(base, raised));
  assert.equal(result.length, 1);
  assert.match(result[0], /redraws per second/);
  assert.match(warned, /WARNING.*processes per minute is 95 \(was 90\).*QUALITY_ALLOW=load:processes per minute/);
});

fixture('debt:shrink lowers a loose ceiling, never raises a tight one or adds an entry, drops what is gone; --init fills only entries without a ceiling', () => {
  const ceilings = { loose: 10, tight: 5, gone: 3, nest: { inner: 7 } };
  const actual = { loose: 8, tight: 6, fresh: 2, nest: { inner: 7 } };
  const plain = shrunk(ceilings, actual);
  assert.deepEqual(plain.next, { loose: 8, tight: 5, nest: { inner: 7 } });
  assert.equal(plain.excess.length, 2);
  assert.match(plain.excess.join('\n'), /tight is 6 > ceiling 5[\s\S]*fresh is 2, no ceiling/);
  const first = shrunk(ceilings, actual, { init: true });
  assert.deepEqual(first.next, { loose: 8, tight: 5, fresh: 2, nest: { inner: 7 } });
  assert.equal(first.excess.length, 1);
  assert.deepEqual(shrunk(ceilings, actual, { raise: ['load:tight'] }).next.tight, 6);
});

test('a shared value is sized in bytes of UTF-8, two for a Russian letter, not six as when it is escaped', () => {
  const russianLetters = String.fromCharCode(0x43f, 0x440, 0x438);
  assert.equal(utf8Bytes(russianLetters), 2 * russianLetters.length + '""'.length);
  assert.equal(utf8Bytes({ a: 1 }), 7);
  assert.equal(utf8Bytes(null), 4);
});

test('a process is named by its program, and a shell by the program its script runs', () => {
  assert.equal(processName('stat', ['-f', '%z', '/x']), 'stat');
  assert.equal(processName('/data/bin/patchbay-secret', ['asks']), 'patchbay-secret');
  assert.equal(processName('sh', ['-c', 'tail -c "+$1" "$3" | head -c "$2"', 'sh', '1', '2', '/x']), 'sh tail');
  assert.equal(processName('/bin/sh', ['-c', 'kids() { for k in $(pgrep -P "$1"); do echo "$k"; done; }; kids "$1"']), 'sh pgrep');
  assert.equal(processName('zsh', ['-lic', 'command -v claude']), 'zsh command');
});

test('the host counts what a view does only while counting is on, under the view that did it, and remembers the largest value of each shared key', () => {
  resetWorld();
  setShared('patchbay.board', { said: 'x'.repeat(100) });
  assert.equal(counts.size, 0);
  world.counting = true;
  shared('patchbay.board');
  setShared('patchbay.board', { said: 'x' });
  assert.deepEqual(Object.fromEntries(counts), { 'host / nobody / shared': 1, 'setShared / nobody / patchbay.board': 1, 'setSharedBytes / nobody / patchbay.board': 12 });
  assert.equal(sharedKeys.bytes.get('patchbay.board'), 111);
  resetWorld();
});

class Ticker {
  init(_props, cx) {
    this.fired = 0;
    this.woke = 0;
    this.drawn = 0;
    cx.timer.every(150, () => { this.fired++; shared('mail'); });
    cx.timer.after(400, () => { this.fired++; });
    cx.spawn(async (cx) => { for (;;) { await cx.sleep(1000); this.woke++; cx.notify(); } });
  }

  render() { this.drawn++; }
}

test('the stage fires a 150 ms timer twenty times in three seconds, a one-shot timer once, wakes a sleeping loop on time, and redraws a view that asked or everyone after a setShared', async () => {
  mock.timers.enable({ apis: ['Date'], now: 0 });
  try {
    resetWorld();
    const { raise, advance } = stage({ ticker: Ticker });
    const one = raise('ticker', {}, 'ticker/one').instance, two = raise('ticker', {}, 'ticker/two').instance;
    await advance(50);
    assert.deepEqual([one.drawn, two.drawn], [1, 1]);
    world.counting = true;
    await advance(3 * SECOND);
    assert.deepEqual([one.fired, one.woke, one.drawn], [21, 3, 4]);
    assert.equal(counts.get('timer / ticker/one / every 150 ms'), 20);
    assert.equal(counts.get('timer / ticker/two / after'), 1);
    assert.equal(counts.get('wake / ticker/one / sleep'), 3);
    assert.equal(counts.get('host / ticker/two / shared'), 20);
    setShared('mail', 1);
    await advance(50);
    assert.deepEqual([one.drawn, two.drawn], [5, 5]);
    assert.deepEqual(world.failures, []);
  } finally { mock.timers.reset(); resetWorld(); }
});

class Blinker {
  init() { this.on = true; }

  render() { return this.on ? div().loop('opacity', { from: 0.45, to: 1 }) : div(); }
}

test('a view that draws an endless animation costs the window 30 frames a second until it is drawn without one', async () => {
  mock.timers.enable({ apis: ['Date'], now: 0 });
  try {
    resetWorld();
    const { raise, advance } = stage({ blinker: Blinker });
    const view = raise('blinker', {}, 'blinker');
    await advance(50);
    world.counting = true;
    await advance(2 * SECOND);
    assert.equal(counts.get('frame / blinker / endless animation'), 60);
    view.instance.on = false;
    view.redraw = true;
    await advance(2 * SECOND);
    assert.equal(counts.get('frame / blinker / endless animation'), 60);
  } finally { mock.timers.reset(); resetWorld(); }
});

class Stepper {
  init() { this.on = true; }

  render() { return this.on ? div().frames(['a', 'b'], STEP_OF_A_WORKING_LIGHT_MS) : div(); }
}

test('a view that draws native frames costs the window one frame a step, not 30 a second, until it is drawn without them', async () => {
  mock.timers.enable({ apis: ['Date'], now: 0 });
  try {
    resetWorld();
    const { raise, advance } = stage({ stepper: Stepper });
    const view = raise('stepper', {}, 'stepper');
    await advance(50);
    world.counting = true;
    await advance(7 * SECOND);
    assert.equal(Math.round(counts.get('frame / stepper / stepped motion')), 40);
    view.instance.on = false;
    view.redraw = true;
    await advance(2 * SECOND);
    assert.equal(Math.round(counts.get('frame / stepper / stepped motion')), 40);
  } finally { mock.timers.reset(); resetWorld(); }
});

test('a shared key has an owner when the code names it, in full or as a name with a tail put on; a key no code names has none', () => {
  const names = { exact: new Set(['patchbay.sessions', 'patchbay.chat.debug']), heads: new Set(['patchbay.code.tab.']), tails: new Set(['.side']) };
  assert.equal(hasOwner('patchbay.sessions', names), true);
  assert.equal(hasOwner('patchbay.code.tab.t7', names), true);
  assert.equal(hasOwner('patchbay.chat.debug.side', names), true);
  assert.equal(hasOwner('patchbay.factory', names), false);
  assert.equal(hasOwner('patchbay.sessions.side.more', names), false);
  const rows = sharedSizes({ 'patchbay.factory': { a: 1 }, 'patchbay.sessions': [], 'usage.limits': 'of another mod' }, names);
  assert.deepEqual(rows.map((row) => [row.key, row.bytes, row.ownerless, row.dead]), [['usage.limits', 16, false, false], ['patchbay.factory', 7, true, true], ['patchbay.sessions', 2, false, false]]);
});

const runs = measure(root);
const now = facts(runs);
const ceilings = JSON.parse(readFileSync(join(root, BUDGET), 'utf8'));

test('the measuring stand raises every view of the layout over thirty and over ten quiet sessions and nothing in it breaks', () => {
  assert.deepEqual(failuresOf(runs), []);
  assert.deepEqual([runs.many.sessions, runs.few.sessions], [30, 10]);
  for (const view of ['patchbay/keys', 'patchbay/sidebar', 'patchbay/brand', 'patchbay-tabs/bar', 'patchbay-chat/chat', 'patchbay-chat/side', 'patchbay-files', 'patchbay-ports', 'patchbay-disk']) {
    assert.ok(runs.many.views.includes(view), `${view} was not raised: ${runs.many.views.join(', ')}`);
  }
  const owners = Object.keys(breakdown(runs.many).timer);
  for (const view of ['patchbay/keys', 'patchbay/sidebar', 'patchbay/brand', 'patchbay-chat/chat', 'patchbay-chat/side', 'patchbay-files', 'patchbay-ports']) {
    assert.ok(owners.includes(view), `${view} has no timer counted: ${owners.join(', ')}`);
  }
});

test('the tab bar sets no timer while nothing changes its size: the width is published after a measurement settles, not polled', () => {
  assert.equal(breakdown(runs.many).timer['patchbay-tabs/bar'], undefined);
});

test('with a session working and one waiting from the start and the working one turning to wait a minute in, the window draws the steps of the working minute and the ten seconds of motion of that turn', () => {
  const frames = now['animation frames per second'];
  assert.equal(frames['quiet sessions'], 0);
  const stepsOfTheWorkingMinute = (MINUTE_AT_WORK_MS / STEP_OF_A_WORKING_LIGHT_MS) / runs.atWork.seconds;
  const oneTurnOfMotion = (30 * 10) / runs.atWork.seconds;
  assert.ok(frames['sessions at work'] >= stepsOfTheWorkingMinute, String(frames['sessions at work']));
  assert.ok(frames['sessions at work'] <= stepsOfTheWorkingMinute + oneTurnOfMotion + 0.1, String(frames['sessions at work']));
});

test('every shared key the stand reads or writes has an owner in the code, so a key the size tool calls ownerless is a dead one', () => {
  const names = namesInCode(root);
  const strays = [...runs.many.keysRead, ...runs.many.keysWritten].filter((key) => !hasOwner(key, names) && !DEAD.has(key));
  assert.deepEqual(strays, []);
});

test('the load of idle Patchbay is at its ceilings: timers, host calls, processes, redraws and shared state did not grow', (t) => {
  for (const [name, value] of Object.entries(flat(now))) t.diagnostic(`${name}: ${value}`);
  assert.deepEqual(ceilingIssues(ceilings, now), []);
});

test('the load budget did not grow against the base', () => {
  const base = atBase(root, BUDGET);
  assert.deepEqual(growthIssues(base === null ? null : JSON.parse(base), ceilings), []);
});
