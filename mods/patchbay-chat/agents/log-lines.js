import { antigravityLines } from "./antigravity/lines.js";
import { claudeLines } from "./claude/lines.js";
import { codexLines } from "./codex/lines.js";
import { messageLines } from "./message-lines.js";

const HEAD_CHARS = 400;
const LONGEST_LINE = 262144, LONGEST_CALL = 32768;
const FIELD_CHARS = 200;
const FIELDS = ["activeForm", "command", "description", "file_path", "notebook_path", "path", "pattern", "query", "url"];

const LOOKING = String.raw`
function has(words) { return index(row, words) > 0 }
function early(words) { return index(head, words) > 0 }
function times(words,   rest, n, i) {
  rest = row
  while ((i = index(rest, words)) > 0) { n++; rest = substr(rest, i + length(words)) }
  return n + 0
}
function value_of(name,   opener, i, rest) {
  opener = "\"" name "\":\""
  i = index(row, opener)
  if (!i) return ""
  rest = substr(row, i + length(opener))
  return substr(rest, 1, index(rest, "\"") - 1)
}
function calls_named(opener,   rest, i, id) {
  rest = row
  while ((i = index(rest, opener)) > 0) {
    rest = substr(rest, i + length(opener))
    id = substr(rest, 1, index(rest, "\"") - 1)
    calls = calls (calls == "" ? "" : ",") "\"" id "\""
    call_count++
  }
}`;

const SENDING = String.raw`
function emptied(opener,   rest, done, i, close_at) {
  rest = row
  while ((i = index(rest, opener)) > 0) {
    done = done substr(rest, 1, i + length(opener) - 1)
    rest = substr(rest, i + length(opener))
    close_at = index(rest, "\"")
    if (close_at && substr(rest, close_at - 1, 1) != "\\") rest = substr(rest, close_at)
  }
  row = done rest
}
function lightened() {
  emptied("\"data\":\"")
  emptied("\"image_url\":\"data:")
  if (!has("\"thinking\":") && !early("\"type\":\"reasoning\"")) return
  emptied("\"signature\":\"")
  emptied("\"thinkingSignature\":\"")
  emptied("\"encrypted_content\":\"")
}
function send_result() {
  printf "<%.0f {\"calls\":[%s]", row_at, calls
  if (failed) printf ",\"failed\":true"
  if (pictures) printf ",\"pictures\":%d", (call_count > 1 ? 1 : pictures)
  if (launched != "") printf ",\"launched\":%s", launched
  print "}"
}
function send_whole() { printf "=%.0f ", row_at; print row }
function send_line() {
  lightened()
  if (length(row) <= (is_call && !only_words ? ${LONGEST_CALL} : ${LONGEST_LINE})) send_whole()
  else if (!only_words) send_long()
}
function send_long(   i, n, names) {
  printf "~%.0f %s", row_at, value_of("name")
  n = split("${FIELDS.join(" ")}", names, " ")
  for (i = 1; i <= n; i++) if (has("\"" names[i] "\":\"")) printf "\037%s\037%s", names[i], substr(value_of(names[i]), 1, ${FIELD_CHARS})
  print ""
}`;

const READING = String.raw`
function take() {
  verdict = calls = launched = ""
  counted = spoken = is_call = call_count = pictures = failed = shown_too = 0
  head = substr(row, 1, ${HEAD_CHARS})
  if (!antigravity_line() && !claude_line() && !codex_line()) message_line()
  if (counted && verdict == "line") messages++
  if (only_words) { if (spoken && length(verdict)) send_line(); return }
  if (verdict == "line") send_line()
  if (verdict != "result") return
  send_result()
  if (shown_too && length(row) <= ${LONGEST_LINE}) send_whole()
}
BEGIN { next_at = first = at }
{
  line_at = next_at
  if (stop_at && line_at >= stop_at) exit
  next_at += length($0) + 1
  if (NR == 1 && cut) { first = next_at; next }
  if (held) take()
  row = $0; row_at = line_at; held = 1
}
END {
  if (held && !open) take()
  last = open && held ? row_at : next_at
  if (last > size) last = size
  if (cut && first >= size) { print "none" > "/dev/stderr"; exit }
  printf "@%.0f %.0f\n", first, last
  printf "%.0f %d\n", first, messages > "/dev/stderr"
}`;

export const LINE_RULES = [LOOKING, claudeLines, codexLines, antigravityLines, messageLines, SENDING, READING].join("\n");
