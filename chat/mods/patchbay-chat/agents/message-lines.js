export const messageLines = String.raw`
function message_line() {
  if (!early("\"type\":\"message\"")) return 0
  verdict = "line"
  counted = 1
  spoken = has("\"type\":\"text\"") || has("\"role\":\"user\",\"content\":\"") || match(head, /"thinking":"[^"]/)
  return 1
}`;
