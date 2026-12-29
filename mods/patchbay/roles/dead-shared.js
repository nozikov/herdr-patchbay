import { shared, setShared } from "herdr";
import { SESSION_SAID_ASK } from "./shared.js";
import { DEAD_SHARED_KEYS } from "../lib/dead-shared-keys.js";

export { DEAD_SHARED_KEYS };

export function clearDeadShared() {
  for (const key of [...DEAD_SHARED_KEYS, SESSION_SAID_ASK]) if (shared(key) != null) setShared(key, null);
}
