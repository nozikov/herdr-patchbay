import { OWN } from "../lib/coordinator-settings.js";
import { select } from "./controls.js";

export const LIST_WIDTH = 176;

export function agentOptions(agents, current) {
  const list = agents.map((a) => ({ value: a.key, label: a.name || a.key }));
  return current === OWN || list.some((a) => a.value === current) ? list : [...list, { value: current, label: current }];
}

export function pickList(v, key, options, value, onPick) {
  const { state, tk, idPrefix } = v;
  return select(`${idPrefix}-${key}`, {
    value: options.some((x) => x.value === value) ? value : options[0]?.value, open: state.list === key, width: LIST_WIDTH, options,
    onToggle: (_e, cx) => { state.list = state.list === key ? null : key; cx.notify(); },
    onPick: (picked, e, cx) => { state.list = null; onPick(picked, e, cx); cx.notify(); },
  }, tk);
}
