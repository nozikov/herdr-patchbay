import { coordinatedWorld } from "../lib/coordinator.js";
import { isMoved } from "../lib/notebooks-moved.js";
import { readMoved } from "../io.js";

export const memoryIsOff = async (worldId) => isMoved(await readMoved(), worldId);

export async function withMemoryRule(config, request) {
  const worldId = coordinatedWorld(config, {}, request.cwd);
  return worldId && await memoryIsOff(worldId) ? { ...request, memoryOff: true } : request;
}
