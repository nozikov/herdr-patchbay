import { exec } from "herdr";

const CLOSE_WAIT_S = 15;
const EXEC_SPARE_MS = 5000;
const POLLS_A_SECOND = 10;

const MOUSE_OFF = "\\033[?1000l\\033[?1002l\\033[?1003l\\033[?1006l\\033[?1015l";
const FOCUS_REPORTS_OFF = "\\033[?1004l";
const MAIN_SCREEN = "\\033[?1047l";
const PLAIN_KEYS = "\\033[<u\\033[>4;0m";
const CURSOR_AND_COLOURS = "\\033[?25h\\033[0m";
const PLAIN_TERMINAL = `${MOUSE_OFF}${FOCUS_REPORTS_OFF}${MAIN_SCREEN}${PLAIN_KEYS}${CURSOR_AND_COLOURS}\\r\\n`;

export const END = `
pid=$1
tty=/dev/$(ps -o tty= -p "$pid" | tr -d ' ')
modes=
if [ -c "$tty" ]; then
  modes=$(stty -g < "$tty") && stty sane < "$tty"
fi
kill -TERM "$pid"
left=$2
while kill -0 "$pid" 2>/dev/null; do
  if [ "$left" -le 0 ]; then
    [ -n "$modes" ] && stty "$modes" < "$tty"
    exit 1
  fi
  left=$((left - 1))
  sleep 0.${10 / POLLS_A_SECOND}
done
[ -n "$modes" ] && printf '${PLAIN_TERMINAL}' > "$tty"
exit 0
`;

export async function endProgram(pid, waitS = CLOSE_WAIT_S) {
  const done = await exec("sh", ["-c", END, "patchbay-end", String(pid), String(waitS * POLLS_A_SECOND)], { timeout: waitS * 1000 + EXEC_SPARE_MS }).catch(() => null);
  return done?.code === 0;
}
