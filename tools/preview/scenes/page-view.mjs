import { both, text, modImp, view, cx0, LANG } from "./kit.mjs";
import { samplePage } from "./page-samples.mjs";

const VIEWER = "patchbay-picture";
const D = text("page-view");
const { default: Picture } = await modImp(VIEWER, "main.js");
const { PageView } = await modImp(VIEWER, "page-view.js");
const { uiOf } = await modImp("patchbay-code", "lib.js");
const { text: WORDS } = uiOf({ lang: LANG });
const WIDTH = 1104, SIZE = { width: WIDTH, height: 720, bg: (tk) => tk.color.canvas };

export const pageShown = (fields) => Object.assign(new PageView(), { notes: [], ...fields });

function pageScene(state, height, fieldsFor) {
  both(`page-view_${state}`, { ...SIZE, height }, (tk, dark) => ({ about: D.about, note: D.notes[state], build: () => view(Picture, {
    p: { page: "/p/report.html", name: D.name, w: WIDTH, color: tk.color, size: tk.size }, tk: { color: tk.color, size: tk.size, text: WORDS },
    handle: {}, page: pageShown(fieldsFor(tk, dark)) }).render(cx0) }));
}

const whole = (tk, dark) => ({ state: "ok", view: samplePage(tk, dark) });
pageScene("whole", 720, whole);
pageScene("drawing", 300, () => ({ state: "drawing", due: 1 }));
pageScene("net", 720, (tk, dark) => ({ ...whole(tk, dark), notes: ["net"] }));
pageScene("gone", 300, () => ({ state: "gone" }));
