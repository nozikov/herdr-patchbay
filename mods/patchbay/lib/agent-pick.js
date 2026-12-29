import { editConfig } from "./json-edit.js";
import { CHAT_AGENTS } from "./view.js";

export function installedProgram(programs, key) {
  const program = (programs ?? []).find((p) => p?.key === key && p.installed !== false);
  return program?.run?.length ? program : null;
}

const firstInstalled = (programs, keys) => keys.find((key) => installedProgram(programs, key));

export const anyAgentInstalled = (programs) => Boolean(firstInstalled(programs, CHAT_AGENTS));

export function defaultAgentFor(config, programs) {
  if (config.defaultAgentChosen) return config.defaultAgent;
  return firstInstalled(programs, [config.defaultAgent, config.lastAgent, ...CHAT_AGENTS]) ?? config.defaultAgent;
}

export function coordinatorAgentFor(config, programs) {
  const co = config.coordinator;
  if (co.agentChosen) return co.agent;
  return firstInstalled(programs, [co.agent, config.lastAgent, config.defaultAgent, ...CHAT_AGENTS]) ?? co.agent;
}

export function agentToRemember(config, programs, agent) {
  if (config.defaultAgentChosen || installedProgram(programs, config.defaultAgent)) return null;
  return agent !== config.lastAgent && CHAT_AGENTS.includes(agent) ? agent : null;
}

export const rememberAgent = (agent) => (raw) => editConfig(raw, ["lastAgent"], agent);

export const withCoordinatorAgent = (config, programs) =>
  ({ ...config, coordinator: { ...config.coordinator, agent: coordinatorAgentFor(config, programs) } });

export const missingAgentKey = (programs) => (anyAgentInstalled(programs) ? "newnow.noAgent" : "newnow.noAgents");
export const missingFormKey = (programs) => (anyAgentInstalled(programs) ? "new.error.no-agent" : "new.error.no-agents");

export const chosenCoordinatorAgent = (config) => (config?.coordinator?.agentChosen ? config.coordinator.agent : null);
