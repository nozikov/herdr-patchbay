import { modImp, view, cx0, both, text, measuredScene, NOW } from "./kit.mjs";
import { chatView, CHAT_SIZE } from "./chat.mjs";

const TX = text("opencode");
const CHAT_MOD = "patchbay-chat";
const { Conversation } = await modImp(CHAT_MOD, "conversation.js");
const { parseDefaults, menu } = await modImp(CHAT_MOD, "agents/opencode/config.js");
const { default: Models } = await modImp("patchbay-models", "main.js");
const { MENU, menuHeight } = await modImp(CHAT_MOD, "models-menu.js");
const DFLT = parseDefaults({ catalog: JSON.stringify(TX.catalog) });
const PICK = { model: "opencode-go/qwen4-max", effort: "low" };

function selectedChat(tk, dark) {
  const c = chatView(tk, dark);
  c.kind = "opencode";
  c.conv = new Conversation(c.kind);
  c.conv.feedOne({ off: 0, kind: "line", data: JSON.stringify({ type: "message", timestamp: new Date(NOW).toISOString(),
    message: { role: "model", ...PICK } }) });
  c.fgSince = NOW;
  c.t = { foreground: { argv: ["opencode"] } };
  c.dflts = { "|opencode": DFLT };
  return c;
}

both("chat-opencode", { ...CHAT_SIZE, about: TX.about }, measuredScene(selectedChat));
both("models-opencode", { width: MENU.W, about: TX.about, bg: (tk) => tk.color.panel }, (tk, dark) => {
  const c = selectedChat(tk, dark), T = c.tk.text, catalog = menu(DFLT, "OpenCode");
  const levels = Object.fromEntries(Object.keys(T).filter((k) => k.startsWith("level.")).map((k) => [k.slice(6), T[k]]));
  const height = menuHeight(catalog, levels, c.tk.size.row);
  const p = { current: PICK, menu: catalog, height, text: { head: T["model.head"], reasoning: T["model.reasoning"], restart: T["model.restart"], levels },
    color: c.tk.color, size: c.tk.size };
  return { height, build: () => view(Models, { p, was: PICK, sel: PICK, handle: null }).render(cx0) };
});
