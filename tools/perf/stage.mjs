import { mock } from 'node:test';
import { count, scope, world } from './host.mjs';
import { handle, motion } from './kit.mjs';

export const STEP_MS = 50;
const TURNS_TO_SETTLE = 3;
const ENDLESS_FRAMES_PER_SECOND = 30;
const FRAMES_PER_STEP = (ENDLESS_FRAMES_PER_SECOND * STEP_MS) / 1000;

export const settle = async () => { for (let turn = 0; turn < TURNS_TO_SETTLE; turn++) await new Promise((done) => setImmediate(done)); };

const fail = (view, what) => (error) => world.failures.push(`${view.owner} ${what}: ${error?.stack ?? error}`);
const inside = (view, what, run) => scope.run(view, () => { try { return run(); } catch (error) { return fail(view, what)(error); } });

function task(timers, timer) {
  timers.push(timer);
  return { cancel() { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); }, is_done: () => !timers.includes(timer) };
}

function contextOf(view, { timers, sleeps }) {
  const cx = {
    notify() { view.redraw = true; },
    stop_propagation() {},
    bind_keys() {},
    write_to_clipboard() {},
    open_url() {},
    focus_handle: () => handle(),
    sleep: (ms = 0) => new Promise((wake) => sleeps.push({ at: Date.now() + ms, view, wake })),
    spawn(body) { inside(view, 'spawn', () => Promise.resolve().then(() => body(cx)).catch(fail(view, 'spawn'))); },
    timer: {
      every: (ms, run) => task(timers, { ms, at: Date.now() + ms, run, view, name: `every ${ms} ms` }),
      after: (ms, run) => task(timers, { ms, at: Date.now() + ms, run, view, once: true, name: 'after' }),
    },
  };
  return cx;
}

function wakeSleeps({ sleeps }) {
  for (const sleep of sleeps.filter((waiting) => waiting.at <= Date.now())) {
    sleeps.splice(sleeps.indexOf(sleep), 1);
    if (sleep.view.closed) continue;
    scope.run(sleep.view, () => count('wake', 'sleep'));
    sleep.wake();
  }
}

function fireTimers({ timers }) {
  for (const timer of [...timers]) {
    if (timer.view.closed || timer.at > Date.now()) continue;
    if (timer.once) timers.splice(timers.indexOf(timer), 1);
    else timer.at += timer.ms;
    inside(timer.view, timer.name, () => { count('timer', timer.name); return timer.run(timer.view.cx); });
  }
}

function redraw({ views }) {
  const everyone = world.redraw;
  world.redraw = false;
  for (const view of [...views]) {
    if (view.closed || !(everyone || view.redraw)) continue;
    view.redraw = false;
    motion.drawn = false;
    motion.stepMs = Infinity;
    inside(view, 'render', () => { count('render', 'render'); return view.instance.render(view.cx); });
    view.moves = motion.drawn;
    view.stepMs = motion.stepMs;
  }
}

function countFrames({ views }) {
  const open = views.filter((view) => !view.closed);
  const moving = open.find((view) => view.moves);
  if (moving) return scope.run(moving, () => count('frame', 'endless animation', FRAMES_PER_STEP));
  const stepping = open.filter((view) => view.stepMs < Infinity).sort((a, b) => a.stepMs - b.stepMs)[0];
  if (stepping) scope.run(stepping, () => count('frame', 'stepped motion', STEP_MS / stepping.stepMs));
  return null;
}

function closeOverlay({ views }, id) {
  for (const view of views) {
    if (view.overlay !== id || view.closed) continue;
    view.closed = true;
    inside(view, 'close', () => view.instance.close?.());
  }
  return null;
}

export function stage(classes) {
  const state = { views: [], timers: [], sleeps: [], opened: 0 };

  function raise(mod, props = {}, owner = mod) {
    const view = { owner, props, mod, redraw: true, closed: false };
    view.instance = new classes[mod]();
    view.cx = contextOf(view, state);
    state.views.push(view);
    inside(view, 'init', () => view.instance.init(props, view.cx));
    return view;
  }

  function openOverlay(spec) {
    const id = `overlay-${++state.opened}`;
    const role = spec.props?.role ?? spec.props?.view ?? 'overlay';
    raise(spec.mod, { ...spec.props, overlay: id }, `${spec.mod}/${role}`).overlay = id;
    return id;
  }

  async function advance(ms) {
    for (let gone = 0; gone < ms; gone += STEP_MS) {
      mock.timers.tick(STEP_MS);
      wakeSleeps(state);
      fireTimers(state);
      await settle();
      redraw(state);
      countFrames(state);
      await settle();
    }
  }

  world.open = openOverlay;
  world.close = (id) => closeOverlay(state, id);
  return { raise, advance, views: state.views };
}
