import { rename, moveTo, setTask } from "./store.js";

export function applySettings(store, id, change, now) {
  let next = store;
  if (typeof change?.name === "string") next = rename(next, id, change.name);
  if (typeof change?.projectId === "string" && next.records?.[id]?.coordinates == null) next = moveTo(next, id, change.projectId, now);
  if (typeof change?.task === "string") next = setTask(next, id, change.task);
  return next;
}

const trim = (v) => (typeof v === "string" ? v.trim() : "");

export function settingsChange(orig, typed) {
  const out = {};
  const name = trim(typed?.name);
  if (name && name !== (orig?.name ?? "")) out.name = name;
  const task = trim(typed?.task);
  if (task !== (orig?.task ?? "")) out.task = task;
  if (typed?.projectId && typed.projectId !== orig?.projectId) out.projectId = typed.projectId;
  return Object.keys(out).length ? out : null;
}

const upper = (v) => String(v ?? "").toUpperCase();

export function taskTitle(issues, key) {
  const k = upper(trim(key));
  if (!k) return null;
  const list = Array.isArray(issues) ? issues : [];
  const hit = list.find((i) => upper(i?.key) === k) ?? (k.startsWith("#") ? list.find((i) => upper(i?.key).endsWith(k)) : null);
  return typeof hit?.title === "string" && hit.title ? hit.title : null;
}
