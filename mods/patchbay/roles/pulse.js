import { inOneTick } from "./now.js";

export const MAIL_LOOK_MS = 900;
export const MAIL_GAP_MS = 100;
export const ALWAYS = null;

function dueNow(view, name, sign) {
  const ran = (view.pulseRan ??= new Map());
  const now = Date.now(), last = ran.get(name);
  const mark = sign(view);
  if (mark !== ALWAYS && last && last.mark === mark && now - last.at < MAIL_LOOK_MS) return false;
  ran.set(name, { mark, at: now });
  return true;
}

export function pulse(who, steps) {
  return (view, cx) => inOneTick(() => {
    view.mailLooked = Date.now();
    for (const { name, step, sign } of steps) {
      if (sign && !dueNow(view, name, sign)) continue;
      try { step(view, cx); } catch (e) { console.log(`patchbay: ${who}: ${name} failed: ${e?.stack ?? e}`); }
    }
  });
}

export function ringMail(view) {
  view.mailRung = true;
  view.mailRing?.();
}

async function nextRing(view) {
  if (!view.mailRung) await new Promise((ring) => { view.mailRing = ring; });
  view.mailRing = null;
}

export function lookOnRedraw(view, cx, beat) {
  view.mailRung = false;
  cx.timer.every(MAIL_LOOK_MS, (cx) => beat(view, cx));
  cx.spawn(async (cx) => {
    for (;;) {
      await nextRing(view);
      await cx.sleep(Math.max(0, MAIL_GAP_MS - (Date.now() - (view.mailLooked ?? 0))));
      view.mailRung = false;
      cx.spawn(async (cx) => beat(view, cx));
    }
  });
}
