const MEASURE_NAME = "patchbay-disk-measure", STOP_NAME = "patchbay-disk-stop";

const NEWEST = `awk -v root="$2" -v depth="$3" '{
  at = $1; path = substr($0, length($1) + 2); n = split(substr(path, length(root) + 2), part, "/"); folder = root
  for (i = 1; i < n && i <= depth; i++) { folder = folder "/" part[i]; if (at > newest[folder]) newest[folder] = at }
} END { for (folder in newest) print "@" newest[folder] " " folder }'`;

const MEASURE = `set -m
{
  taskpolicy -b nice -n 19 du -kx -d "$3" "$2" 2>/dev/null
  if [ "$3" != 0 ]; then taskpolicy -b nice -n 19 find "$2" -type f ! -name .DS_Store -exec stat -f '%m %N' {} + 2>/dev/null | ${NEWEST}; fi
  :
} &
echo $! > "$1"
wait $!
rm -f "$1"`;

const STOP = `pid=$(cat "$1" 2>/dev/null) || exit 0
case "$pid" in ''|*[!0-9]*) exit 0;; esac
case "$(ps -o command= -p "$pid")" in *${MEASURE_NAME}*) kill -TERM -- "-$pid";; esac
rm -f "$1"`;

export const measureArgs = (note, path, depth) => ["-c", MEASURE, MEASURE_NAME, note, path, String(depth)];
export const stopArgs = (note) => ["-c", STOP, STOP_NAME, note];
