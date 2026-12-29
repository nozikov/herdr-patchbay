import { both, text, handlers, LANG, modImp, publishedUi } from "./kit.mjs";
import { h_flex, div } from "../dom-stub.mjs";

const D = text("status-line");
const { statusView } = await modImp("patchbay-tabs", "status.js");
const { buttonView } = await modImp("patchbay-ports", "ui/button.js");
const SIZE = { width: 720, height: 28 };
const PORTS_W = 50;
const PORTS_OPEN = 3;

const row = (tk, dark, machine) => h_flex().size_full().bg(tk.color.side)
  .child(div().flex_1().min_w(0).h_full().child(statusView({ tk, c: tk.color, text: publishedUi(tk, dark).text }, { machine, branch: D.branch }, handlers())))
  .child(div().w(PORTS_W).flex_none().h_full().child(buttonView({ own: PORTS_OPEN }, tk, LANG, handlers())));

both("status-line", SIZE, (tk, dark) => ({ about: D.about, note: D.note.here, bg: tk.color.side, build: () => row(tk, dark, null) }));
both("status-line_server", SIZE, (tk, dark) => ({ about: D.about, note: D.note.server, bg: tk.color.side, build: () => row(tk, dark, D.server) }));

const hoverScene = (state, id) => both(`status-line_hover-${state}`, { ...SIZE, hover: [id] }, (tk, dark) => ({ about: D.about, note: D.hover[state],
  bg: tk.color.side, build: () => row(tk, dark, null) }));
hoverScene("machine", "pb-status-machine");
hoverScene("ports", "pb-ports-button");

const { machinesView, machinesHeight, MACHINES } = await modImp("patchbay-tabs", "machines.js");
const machinesList = (names, current) => [{ machine: null, current: current === null }, ...names.map((machine) => ({ machine, current: machine === current }))];
const machinesScene = (state, names, current, over) => both(state === "here" ? "machines-popup" : `machines-popup_${state}`, { width: MACHINES.width, bg: (tk) => tk.color.side, hover: over ? [over] : [] },
  (tk, dark) => ({ about: D.machines.about, note: D.machines[state], height: machinesHeight(names.length + 1, tk.size),
    build: () => machinesView(machinesList(names, current), { tk, c: tk.color, text: publishedUi(tk, dark).text, h: handlers() }) }));
machinesScene("here", [], null, "pb-machine-add");
machinesScene("servers", D.machines.names, null, "pb-machine-1");
