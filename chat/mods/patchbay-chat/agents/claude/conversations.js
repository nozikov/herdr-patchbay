const PROCESS_AND_ITS_CHILDREN = `ps -axo pid=,ppid= 2>/dev/null | awk -v root="$1" '
{ children[$2] = children[$2] " " $1 }
END {
  waiting = split(root, line)
  for (i = 1; i <= waiting; i++) {
    print line[i]
    n = split(children[line[i]], own)
    for (k = 1; k <= n; k++) line[++waiting] = own[k]
  }
}'`;

export const find = `
for p in $(${PROCESS_AND_ITS_CHILDREN}); do
  id=$(awk -F '"sessionId":"' 'NF > 1 { sub(/".*/, "", $2); print $2; exit }' "$HOME/.claude/sessions/$p.json" 2>/dev/null)
  [ -n "$id" ] || continue
  set -- "$HOME"/.claude/projects/*/"$id".jsonl
  if [ -f "$1" ]; then echo "$1"; else echo pending; fi
  break
done
true`;

export const logOf = `
set -- "$HOME"/.claude/projects/*/"$1".jsonl
[ -f "$1" ] && echo "$1"
true`;
