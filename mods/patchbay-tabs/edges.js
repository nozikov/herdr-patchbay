import { run, shared, setShared, openOverlay, closeOverlay, props, spaces, machines, settings } from "herdr";
import { closedJustNow, atOver, POPUP_EDGE } from "./popup.js";
import { machinesView, machinesHeight, machineList, MACHINES } from "./machines.js";
import { STATUS_BUTTON } from "./status-button.js";
import { findNode, newTasks, ideasCount } from "./lib.js";
import { stripeView, TOOL_PANELS, TOOL_WINDOWS } from "./stripe.js";
import { statusView, STATUS } from "./status.js";
import { showSpace } from "./show-tab.js";
import { stripeTips } from "./stripe-tip.js";

export const PANEL_NODE = "panel", PANEL_STACK = "panel-body";
export function showPanel(child) {
  run("layout.select", { stack: PANEL_STACK, child });
  run("layout.show", { id: PANEL_NODE });
}
export const hidePanel = () => run("layout.hide", { id: PANEL_NODE });
export const STRIPE_NODE = "stripe";
const TASKS_STATE = "patchbay.tasks.state", IDEAS = "patchbay.ideas";
export const TASKS_HELLO = "patchbay.tasks.hello";
const WINDOW_REQ = Object.freeze({ tasks: "patchbay.tasks.request", ideas: "patchbay.ideas.request",
  git: "patchbay.git.request", history: "patchbay.history.request", settings: "patchbay.settings.request" });
export const panelOpen = (panel, body, id) => Boolean(panel && !panel.hidden && body?.active === id);

export function panelsOf(root) {
  const listed = shared("workspace.panels") ?? ["files", "changes"];
  const drawn = TOOL_PANELS.filter((p) => findNode(root, p.id)).map((p) => p.id);
  return [...new Set([...listed, ...drawn])];
}

export function togglePanel(panel, body, id) {
  if (panelOpen(panel, body, id)) hidePanel();
  else showPanel(id);
}

export const MACHINES_CLOSED = "patchbay.machines.closed";
const MACHINES_POPUP = "machines";
const zoomNow = () => Number(settings()?.zoom) || 1;
export const showsMachines = () => Boolean(props()?.[MACHINES_POPUP]);
export const machinesClosed = () => setShared(MACHINES_CLOSED, Date.now());
export const machinesAnchor = (bounds, zoom) => ({ x: bounds.x + (STATUS.px - STATUS_BUTTON.px) * zoom, bottom: bounds.y - POPUP_EDGE });

export function machinesSpec(bounds, count, size, zoom) {
  const height = machinesHeight(count, size);
  return { mod: "patchbay-tabs", kind: "popup", at: bounds ? atOver(machinesAnchor(bounds, zoom), height, zoom) : "pointer",
    width: MACHINES.width, height, props: { [MACHINES_POPUP]: true } };
}

export function openMachines(view, size) {
  if (closedJustNow(shared(MACHINES_CLOSED), Date.now())) return;
  openOverlay(machinesSpec(view.bounds ?? null, machineList(spaces(), machines(), null).length, size, zoomNow()));
}

export function machinesHandlers() {
  const done = (name, args) => { closeOverlay(props().overlay); run(name, args); };
  const go = (space) => { closeOverlay(props().overlay); showSpace(space); };
  return {
    pick: (m) => (m.space ? go(m.space) : done("space.new", { machine: m.machine ?? "" })),
    add: () => done("mod.open", { name: "machine-add" }),
    manage: () => done("app.settings", { section: "machines" }),
  };
}

export const renderMachines = (view, tk) => machinesView(machineList(spaces(), machines(), view.core), { tk, c: tk.color, text: tk.text, h: machinesHandlers() });

export function renderStatus(v, space) {
  return statusView(v, { machine: space?.machine ?? null, branch: space?.branch ?? null },
    { machines: () => openMachines(v.view, v.tk.size), anchor: (bounds) => { if (bounds) v.view.bounds = bounds; } });
}

export function renderStripe(view, v, root) {
  const items = TOOL_PANELS.filter((p) => findNode(root, p.id))
    .map((p) => ({ ...p, label: v.text[p.id] ?? p.id, on: panelOpen(v.panel, v.body, p.id) }));
  const counts = { tasks: { count: newTasks(shared(TASKS_STATE), view.start), fresh: true }, ideas: { count: ideasCount(shared(IDEAS)) } };
  const tools = TOOL_WINDOWS.map((w) => ({ ...w, label: v.text[w.id] ?? w.id, key: v.text.keys?.[w.id] ?? null, ...counts[w.id],
    open: () => setShared(WINDOW_REQ[w.id], { at: Date.now() }) }));
  return stripeView({ ...v, ...stripeTips(view, v.tk.size.row), toggle: (id) => togglePanel(v.panel, v.body, id) }, items, tools);
}
