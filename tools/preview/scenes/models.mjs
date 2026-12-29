import { modImp, view, cx0, both, publishedUi, LANG } from "./kit.mjs";

const CHAT_MOD = "patchbay-chat";
const { default: Models } = await modImp("patchbay-models", "main.js");
const chatLib = await modImp(CHAT_MOD, "lib.js");
const chatAgent = await modImp(CHAT_MOD, "agent.js");
const { MENU: MM, menuHeight: modelsMenuHeight } = await modImp(CHAT_MOD, "models-menu.js");
function chatOpenModelsProps(tk, dark, current, lang = LANG) {
  const t = chatLib.uiOf(publishedUi(tk, dark, null, lang));
  const T = t.text;
  const menu = chatAgent.menuFor("claude", { effort: "high" }, current.model);
  const levels = Object.fromEntries(Object.keys(T).filter((k) => k.startsWith("level.")).map((k) => [k.slice(6), T[k]]));
  const H = modelsMenuHeight(menu, levels, t.size.row);
  return { addr: "t1", current, menu, height: H, overlay: "ov", live: true,
    text: { head: T["model.head"], reasoning: T["model.reasoning"], restart: T["model.restart"], switch: T["model.switch"], levels }, color: t.color, size: t.size };
}
export function models(tk, dark, current, sel, lang = LANG) {
  const p = chatOpenModelsProps(tk, dark, current, lang);
  return view(Models, { p, was: { ...current }, sel: { ...current, ...sel }, handle: null }).render(cx0);
}
const MODELS_H = (tk, dark) => chatOpenModelsProps(tk, dark, { model: "opus", effort: "high" }).height;
for (const [state, sel] of [["current", {}], ["changed", { model: "sonnet", effort: "low" }], ["restart", { model: "opus[1m]" }], ["no-levels", { model: "haiku" }]]) {
  both(`models-menu_${state}`, { width: MM.W, bg: (tk) => tk.color.canvas }, (tk, d) => ({ height: MODELS_H(tk, d),
    build: () => models(tk, d, { model: "opus", effort: "high" }, sel) }));
}
