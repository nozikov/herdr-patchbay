const AGAIN_MS = [0, 30, 80, 160, 300];

export function focusWhenShown(cx, current) {
  let took = false;
  const watched = new Set();
  const focus = () => {
    const input = current();
    if (!input) return;
    if (!watched.has(input)) {
      watched.add(input);
      input.on("focus", () => { took = true; });
    }
    input.focus();
  };
  focus();
  for (const ms of AGAIN_MS) cx.timer.after(ms, () => { if (!took) focus(); });
}
