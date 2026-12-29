export const claudeLines = String.raw`
function claude_line() {
  if (!early("\"isSidechain\":")) return 0
  if (!early("\"isSidechain\":false")) return 1
  if (has("\"type\":\"user\",\"message\"")) claude_person()
  else if (has("\"type\":\"assistant\",\"uuid\"")) {
    verdict = "line"
    counted = 1
    spoken = has("\"type\":\"text\"") || match(head, /"thinking":"[^"]/)
    is_call = has("\"type\":\"tool_use\"")
  } else if (has("\"type\":\"attachment\",\"uuid\"") && has("\"queued_command\"")) {
    verdict = "line"
    spoken = 1
    counted = has("\"type\":\"text\"")
  }
  return 1
}
function claude_person() {
  if (!has("\"tool_result\"")) {
    verdict = "line"
    counted = spoken = has("\"type\":\"text\"") || has("\"role\":\"user\",\"content\":\"")
    return
  }
  verdict = "result"
  spoken = has("\"answers\":{")
  if (only_words) return
  calls_named("\"tool_use_id\":\"")
  pictures = times("\"type\":\"image\"")
  failed = has("\"is_error\":true")
  if (has("Async agent launched")) launched = "{\"model\":\"" value_of("resolvedModel") "\",\"agent\":\"" value_of("agentId") "\"}"
  else if (has("running in background")) launched = "{}"
  shown_too = (spoken && has("\"questions\":[")) || has("wrote in the chat instead: ")
}`;
