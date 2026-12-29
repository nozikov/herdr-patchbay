import { both, text as catalog, modImp, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";

const D = catalog("chat-files");
const { namedPaths } = await modImp("patchbay-chat", "pictures.js");
const WIDTH = 760, SIZE = { width: WIDTH, height: 320, bg: (tk) => tk.color.panel, measure: "m0-" };
const LOG = "/logs/s.jsonl", HOVERED = { top: 84, bottom: 120 };

function known(text) {
  const paths = [...new Set(namedPaths(text).map((p) => p.src))];
  return [`${LOG}|a2|there:${paths.join("\n")}`, { state: "ok", found: Object.fromEntries(paths.map((p) => [p, { dir: p.endsWith("/") }])) }];
}

function readNearWindow(c) {
  c.rows();
  for (const want of c.pictureWants.get("a2") ?? []) if (typeof want === "function") want();
}

function scene(state, edit = () => {}) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "idle", width: WIDTH }), at = c.conv.items[0].at ?? 0;
    c.conv.items = [{ kind: "user", id: "u1", text: D.ask, at }, { kind: "agent", id: "a2", text: D[state], at: at + 4000 }];
    c.tail.path = LOG;
    c.pictures = new Map([known(D[state])]);
    edit(c);
    readNearWindow(c);
    return c;
  });
  both(`ChatFiles_${state}`, SIZE, (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}

scene("alone");
scene("phrase");
scene("many");
scene("kinds");
scene("far", (c) => { c.machine = D.machine; });
scene("hover", (c) => { c.fileTip = { path: namedPaths(D.hover)[0].src, from: 0, row: "a2~f0.0", ...HOVERED }; });
