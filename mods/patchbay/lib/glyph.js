const AGENT_GLYPHS = new Set(["codex"]);
export function glyphOf(program) {
  if (!program) return null;
  if (program.coordinator === true) return program.pic ?? "mods/patchbay/icons/coordinator.svg";
  return AGENT_GLYPHS.has(program.key) ? `mods/patchbay/icons/agent-${program.key}.svg` : program.icon ?? null;
}
