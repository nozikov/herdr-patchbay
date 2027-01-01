import { COORDINATOR_DEFAULTS, coordinatorFlags, coordinatorView } from "./coordinator-settings.js";
import { memoryOffFlags } from "./agent-memory.js";
import { nameFlags } from "./models.js";
import { spaceMatches } from "./live.js";

export function coordinatorSpaceName(config, label, worldId) {
  const taken = config.worlds.some((w) => w.projects.some((p) => spaceMatches(p, label)));
  return taken ? `${label} (${worldId})` : label;
}

export function coordinatorLaunch({ config, world, program, spaceList, name, label, folder, memoryOff = false }) {
  const co = config.coordinator ?? COORDINATOR_DEFAULTS;
  const flags = [...program.run, ...coordinatorFlags(program.key, co, config.access)];
  const argv = [...flags, ...(memoryOff ? memoryOffFlags(program.key, flags) : []), ...nameFlags(program.key, name)];
  const spaceName = coordinatorSpaceName(config, label, world.id);
  const space = spaceList.find((s) => !s.machine && s.name === spaceName);
  const command = space ? "tab.new" : "space.new";
  const args = space
    ? { space: space.id, folder, argv, name, focus: true }
    : { name: spaceName, folder, argv, tab: name, focus: true };
  return { command, args, record: { name, coordinates: world.id, cwd: folder, view: coordinatorView(program.key, co) } };
}
