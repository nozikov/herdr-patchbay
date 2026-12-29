export const H = {};
export function resetHost(over = {}) {
  for (const k of Object.keys(H)) delete H[k];
  Object.assign(H, { props: {}, shared: {}, settings: { dark: true, zoom: 1 }, theme: {}, spaces: [], panes: [], agents: [],
    terminals: [], focused: null, layout: null, window: { width: 1440, height: 900 }, home: "/Users/me", appHome: "/Users/me/.config/herdr-app",
    keys: [], files: {}, runs: [], placement: null, machines: [] }, over);
}
resetHost();
const never = () => new Promise(() => {});
export const props = () => H.props, shared = (k) => H.shared[k] ?? null, setShared = (k, v) => { H.shared[k] = v; return null; };
export const run = (name, args) => { H.runs.push([name, args]); return null; };
export const openOverlay = () => "ov", closeOverlay = () => null, notify = () => null;
export const layout = () => H.layout, layouts = () => [], settings = () => H.settings, theme = () => H.theme, themes = () => [], fonts = () => [];
export const home = () => H.home, appHome = () => H.appHome, window = () => H.window, placement = () => H.placement, machines = () => H.machines;
export const spaces = () => H.spaces, panes = () => H.panes, agents = () => H.agents, terminals = () => H.terminals, focused = () => H.focused;
export const keys = () => H.keys, commands = () => [], setAgentOrder = () => null, playSound = () => null;
export const readTextFile = async (p) => H.files[p] ?? null;
export const writeTextFile = async () => null;
export const exec = async () => ({ code: 1, stdout: "", stderr: "" }), hc = async () => ({ code: 1, stdout: "", stderr: "" });
export const watchFolder = never, nextCommand = never, knownAgents = async () => [], pickFolder = async () => null, pickFiles = async () => null;
