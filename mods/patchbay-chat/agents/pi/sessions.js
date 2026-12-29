export const find = `
cwd="$2"
clean=$(printf '%s' "$cwd" | sed 's#^[/\\\\]##; s#[/\\\\:]#-#g')
ls -t "$HOME/.pi/agent/sessions/--$clean--"/*.jsonl 2>/dev/null | head -1
true`;

export const resolve = async (found) => found;

export const continues = (argv) => (argv ?? []).slice(1).some((a) => a === "--resume" || a === "-r" || a === "--continue" || a === "-c" || a === "--fork");

export const choices = null;

export const forkOf = null;
