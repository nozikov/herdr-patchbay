import { both, text as catalog, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";

const D = catalog("copy-text");
const WIDTH = 760, ANSWER = "a2";

function scene(state, height, copied = null) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "idle", width: WIDTH }), at = c.conv.items[0].at ?? 0;
    c.conv.items = [{ kind: "user", id: "u1", text: D.ask, at }, { kind: "agent", id: ANSWER, text: D[state], at: at + 4000 }];
    c.copied = copied;
    return c;
  });
  both(`ChatReadyText_${state}`, { width: WIDTH, height, bg: (tk) => tk.color.panel, measure: "m0-" },
    (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}

scene("letter", 720);
scene("short", 480, `${ANSWER}:q1`);
scene("long", 760);
