import { both, imp, t, text } from "./kit.mjs";

const { startView } = await imp("ui/start.js");
const TX = text("start");

both("start", { width: 720, height: 420, about: TX.about }, (tk) => ({ build: () => startView(tk, (key) => t("en", key), () => {}) }));
