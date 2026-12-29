import { layout } from "herdr";

const PATCHBAY = "patchbay", CHAT = "patchbay-chat";

function modsIn(node, found = new Set()) {
  if (!node || typeof node !== "object") return found;
  if (node.content?.mod) found.add(node.content.mod);
  for (const child of node.children ?? []) modsIn(child, found);
  return found;
}

export function standsAlone(tree = layout()) {
  const mods = modsIn(tree);
  return mods.has(CHAT) && !mods.has(PATCHBAY);
}
