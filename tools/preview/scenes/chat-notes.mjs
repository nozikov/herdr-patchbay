import { both, text as catalog, measuredScene, modImp } from "./kit.mjs";
import { chatView } from "./chat.mjs";
import { asst, user } from "./chat-log.mjs";

const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const D = catalog("chat-notes");
const WIDTH = 760, RECORD_BYTES = 1000, CLAUDE = "claude", NOTE_AT = 5, STORE = "src/BranchStore.js";

const thinks = (s, thinking) => asst(`th${s}`, s, [{ type: "thinking", thinking }]);
const runs = (s, name, input) => asst(`ru${s}`, s, [{ type: "tool_use", id: `tu${s}`, name, input }]);
const reads = (s, path) => runs(s, "Read", { file_path: path });
const npmTest = (s) => runs(s, "Bash", { command: "npm test", description: "Run the tests" });

const BETWEEN = [user(0, D.ask), reads(2, "src/BranchList.js"), runs(4, "Grep", { pattern: "setState", path: "src" }), thinks(NOTE_AT, D.first),
  reads(8, STORE), reads(9, "src/BranchFeed.js"), npmTest(12), thinks(20, D.second), runs(24, "Edit", { file_path: STORE, old_string: "a", new_string: "b" }), npmTest(28)];
const LONG = [user(0, D.ask), reads(2, "src/BranchList.js"), reads(4, STORE), thinks(NOTE_AT, D.long), npmTest(12)];

function conversationOf(log) {
  const conv = new Conversation(CLAUDE);
  conv.feed(log.map((l, i) => ({ off: i * RECORD_BYTES, kind: "line", data: JSON.stringify(l) })));
  return conv;
}

function scene(state, height, log, open = false) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "working", width: WIDTH });
    c.conv = conversationOf(log);
    if (open) c.unfolded.add(c.conv.items.find((x) => x.note).id);
    return c;
  });
  both(`ChatNotes_${state}`, { width: WIDTH, height, bg: (tk) => tk.color.panel, measure: "m0-" },
    (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}

scene("between", 620, BETWEEN);
scene("long", 520, LONG);
scene("open", 760, LONG, true);
