export const codexLines = String.raw`
function codex_line() {
  if (early("\"type\":\"response_item\"")) codex_item()
  else if (early("\"type\":\"event_msg\"")) {
    if (early("\"task_complete\"") || early("\"turn_aborted\"") || early("\"token_count\"")) verdict = "line"
  } else if (early("\"type\":\"turn_context\"")) verdict = "line"
  else return 0
  return 1
}
function codex_item() {
  if (early("\"function_call_output\"") || early("\"custom_tool_call_output\"")) {
    verdict = "result"
    if (only_words) return
    calls_named("\"call_id\":\"")
    pictures = times("\"type\":\"input_image\"")
    failed = has("\"is_error\":true")
  } else if (early("\"type\":\"message\"")) {
    verdict = "line"
    counted = spoken = 1
  } else if (early("_call\"")) {
    verdict = "line"
    is_call = 1
  } else if (early("\"type\":\"reasoning\"") && has("\"summary\":[{")) {
    verdict = "line"
    spoken = 1
  }
}`;
