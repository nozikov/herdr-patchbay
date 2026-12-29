const ABOUT_CHARS = 90;

const NAME_AND_ABOUT = `
function said(path,   line, about) {
  while ((getline line < path) > 0) {
    if (line !~ /^description:/) continue
    about = substr(line, length("description:") + 1)
    if (about ~ /^[[:space:]]*([>|]-?)?$/ && (getline line < path) > 0) about = line
    break
  }
  close(path)
  sub(/^[[:space:]]+/, "", about)
  gsub(/"/, "", about)
  return substr(about, 1, ${ABOUT_CHARS})
}
{
  name = substr($2, length($1) + 2)
  sub(/(\\/SKILL)?\\.md$/, "", name)
  gsub("/", ":", name)
  print name "\\t" said($2)
}`;

const quoted = (folders) => folders.map((folder) => `"${folder}"`).join(" ");
const commandFiles = (folders) => `for d in ${quoted(folders)}; do
  [ -d "$d" ] && find "$d" -name '*.md' 2>/dev/null | while read -r f; do printf '%s\\t%s\\n' "$d" "$f"; done
done`;
const skillFiles = (folders) => `for d in ${quoted(folders)}; do
  for f in "$d"/*/SKILL.md; do [ -f "$f" ] && printf '%s\\t%s\\n' "$d" "$f"; done
done`;

export const ownCommands = ({ commands = [], skills = [] }) => `
cwd="$1"
{
${commands.length ? commandFiles(commands) : ":"}
${skillFiles(skills)}
} | awk -F '\\t' '${NAME_AND_ABOUT}' 2>/dev/null
true`;
