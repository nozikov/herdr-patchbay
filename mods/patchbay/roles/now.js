import {
  layout as hostLayout, focused as hostFocused, terminals as hostTerminals, spaces as hostSpaces, agents as hostAgents, panes as hostPanes, machines as hostMachines, run as hostRun,
} from "herdr";

export const TICK_OVER_BY_MS = 1000;

let tick = null;

const openTick = () => (tick && Math.abs(Date.now() - tick.startedAt) < TICK_OVER_BY_MS ? tick : null);

const oncePerTick = (name, read) => () => {
  const answers = openTick()?.answers;
  if (!answers) return read();
  if (!answers.has(name)) answers.set(name, read());
  return answers.get(name);
};

export const layout = oncePerTick("layout", hostLayout);
export const focused = oncePerTick("focused", hostFocused);
export const terminals = oncePerTick("terminals", hostTerminals);
export const spaces = oncePerTick("spaces", hostSpaces);
export const agents = oncePerTick("agents", hostAgents);
export const panes = oncePerTick("panes", hostPanes);
export const machines = oncePerTick("machines", hostMachines);

export function run(name, args) {
  tick?.answers.clear();
  return hostRun(name, args);
}

export function inOneTick(body) {
  const outer = openTick();
  tick = { startedAt: Date.now(), answers: new Map() };
  try { return body(); } finally { tick = outer; }
}
