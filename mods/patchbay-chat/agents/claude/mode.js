const MODES = {
  default: { key: "mode.ask", free: false },
  plan: { key: "mode.plan", free: false },
  auto: { key: "mode.auto", free: true },
  acceptEdits: { key: "mode.edits", free: true },
  bypassPermissions: { key: "mode.bypass", free: true },
};

export function modeOf(l) {
  const name = l?.type === "permission-mode" || l?.type === "user" ? l.permissionMode : undefined;
  return typeof name === "string" && Object.hasOwn(MODES, name) ? { ...MODES[name] } : null;
}
