const PASSED = /^\[Patchbay\] Message from (the coordinator of the world|the session) "(.*?)" \([^)\n]*\), not from the owner:\n([\s\S]*)$/;
const COORDINATOR = "the coordinator of the world";

export function passedOn(text) {
  const found = PASSED.exec(String(text ?? "").trim());
  return found ? { by: found[1] === COORDINATOR ? null : found[2], text: found[3] } : null;
}
