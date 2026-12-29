export function busyOf(status, state, commands = 0) {
  if (status === "blocked") return "blocked";
  if (status !== "working") return "free";
  if (state?.turn !== "ended") return "working";
  if (state.tasks?.some((t) => t.background && t.status === "running")) return "background";
  return commands > 0 ? "free" : "working";
}

export function withActivity(tasks, acts) {
  return (tasks ?? []).map((t) => ({ ...t, activity: t.status === "running" ? acts?.get(t.id) ?? null : null }));
}
