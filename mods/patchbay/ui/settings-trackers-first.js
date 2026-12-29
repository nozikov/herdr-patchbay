import { FIRST_MESSAGE_KEYS, MESSAGES } from "../lib/trackers.js";
import { collapse, LIMITS } from "../lib/tasks-start.js";
import { textInput, settingRow, sectionHeading, sectionNote } from "./controls.js";

export const firstInputKey = (k) => `first${k[0].toUpperCase()}${k.slice(1)}`;

function firstRow(v, k, width) {
  const { t, tk, st, inp } = v;
  const key = firstInputKey(k);
  return settingRow(t(`settings.trackers.first.${k}`), t(`settings.trackers.first.${k}.sub`),
    textInput(`pb-tr-first-${k}`, inp[key], { focused: Boolean(st.focus[key]), mono: true, width }, tk), tk, `settings.trackers.first.${k}`);
}

export function firstMessageRows(v, width) {
  const { t, tk } = v;
  return [
    sectionHeading(t("settings.trackers.first"), tk),
    sectionNote(t("settings.trackers.first.note"), tk),
    ...FIRST_MESSAGE_KEYS.map((k) => firstRow(v, k, width)),
  ];
}

const defaultText = (v, k) => (MESSAGES[v.ctx.config.language] ?? MESSAGES.en)[k];

export function syncFirstInputs(v) {
  const { st, inp, tr } = v;
  for (const k of FIRST_MESSAGE_KEYS) {
    const key = firstInputKey(k), text = collapse(tr.messages[k]);
    if (st.written[key] === text) delete st.written[key];
    const pending = key in st.written;
    if (!st.focus[key] && !pending && inp[key].value() !== text) inp[key].set_value(text);
  }
}

export function saveFirstMessage(v, k, cx) {
  const { st, inp, tr } = v;
  const key = firstInputKey(k);
  if (st.closed) return;
  const text = collapse(inp[key].value()).slice(0, LIMITS.message);
  const last = key in st.written ? st.written[key] : collapse(tr.messages[k]);
  if (text === last) return;
  st.written[key] = text;
  const value = text === defaultText(v, k) ? undefined : text;
  v.write(["trackers", "messages", k], value, cx).then((r) => { if (!r?.ok) delete st.written[key]; });
}
