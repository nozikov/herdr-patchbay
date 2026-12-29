export const antigravityLines = String.raw`
function antigravity_line() {
  if (index(head, "{\"step_index\":") != 1) return 0
  if (early("\"type\":\"GENERIC\"")) {
    verdict = "result"
    match(head, /[0-9]+/)
    calls = "\"s" substr(head, RSTART, RLENGTH) "\""
    failed = early("\"status\":\"ERROR\"")
    pictures = has("\"media\":[{") ? 1 : 0
    return 1
  }
  spoken = early("\"type\":\"USER_INPUT\"") || early("\"type\":\"PLANNER_RESPONSE\"")
  if (spoken || early("\"type\":\"ERROR_MESSAGE\"")) verdict = "line"
  counted = has("\"content\":")
  return 1
}`;
