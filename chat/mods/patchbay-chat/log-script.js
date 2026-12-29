import { LINE_RULES } from "./agents/log-lines.js";

const FIRST_STEP = 1_000_000, STEP_GROWS_TO = 16_000_000;
const RESULT_BYTES = 65536;
const UNFINISHED_LOOK = 1_000_000;

export const LOG = String.raw`
ask="$1"; f="$2"; shift 2
[ -f "$f" ] || { echo gone; exit 0; }
size=$(wc -c < "$f" | tr -d ' ')
RULES='${LINE_RULES}'
unfinished() { [ "$1" -gt 0 ] && [ -n "$(tail -c +"$1" "$f" | head -c 1)" ]; }
rows() { LC_ALL=C awk -v at="$1" -v size="$2" -v cut="$3" -v open="$4" -v stop_at="$5" -v only_words="$6" "$RULES"; }
between() { tail -c +$(($1 + 1)) "$f" 2>/dev/null | head -c $(($2 - $1)) 2>/dev/null | rows "$1" "$2" "$3" "$4" 0 0; }
last_line_start() {
  look=${UNFINISHED_LOOK}
  while :; do
    [ "$look" -lt "$1" ] || look="$1"
    tail_bytes=$(tail -c +$(($1 - look + 1)) "$f" | head -c "$look" | LC_ALL=C awk '{ n = length($0) } END { print (NR > 1 ? n : -1) }')
    [ "$tail_bytes" -lt 0 ] || { echo $(($1 - tail_bytes)); return; }
    [ "$look" -lt "$1" ] || { echo 0; return; }
    look=$((look * 4))
  done
}
before() {
  hi="$1"; want="$2"; step=${FIRST_STEP}; messages=0; shown=0
  unfinished "$hi" && hi=$(last_line_start "$hi")
  floor=$((hi - $3)); [ "$floor" -gt 0 ] || floor=0
  while [ "$hi" -gt "$floor" ] && [ "$messages" -lt "$want" ]; do
    lo=$((hi - step)); [ "$lo" -gt "$floor" ] || lo="$floor"
    cut=1; [ "$lo" -gt 0 ] || cut=0
    found=$(between "$lo" "$hi" "$cut" 0 2>&1 >&3)
    if [ "$found" = none ]; then
      [ "$lo" -gt "$floor" ] || break
      step=$((step * 2))
    else
      set -- $found
      hi="$1"; messages=$((messages + $2)); shown=1
      [ "$step" -ge ${STEP_GROWS_TO} ] || step=$((step * 2))
    fi
  done
  [ "$shown" = 1 ] || echo "@$hi $hi"
}
exec 3>&1
echo "log $size"
case "$ask" in
newest) before "$size" "$1" "$2" ;;
before) end="$1"; [ "$end" -le "$size" ] || end="$size"; before "$end" "$2" "$3" ;;
since)
  end="$size"; open=0
  if unfinished "$end"; then
    open=1
    if [ $((end - $1)) -gt "$2" ]; then end=$(last_line_start "$end"); open=0; fi
  fi
  if [ "$size" -lt "$1" ] || [ $((end - $1)) -gt "$2" ]; then echo again
  elif [ "$end" -le "$1" ]; then echo "@$1 $1"
  else between "$1" "$end" 0 "$open" 2>/dev/null
  fi ;;
through)
  end="$2"; [ "$end" -le "$size" ] || end="$size"
  if [ "$end" -gt "$1" ]; then tail -c +$(($1 + 1)) "$f" 2>/dev/null | rows "$1" "$size" 0 0 "$end" 0 2>/dev/null
  else echo "@$1 $1"
  fi ;;
words) LC_ALL=C nice awk -v size="$size" -v only_words=1 "$RULES" "$f" 2>/dev/null ;;
lines) for at in "$@"; do
  echo "$at"
  tail -c +$((at + 1)) "$f" | LC_ALL=C awk '{ print substr($0, 1, ${RESULT_BYTES}); exit } END { if (!NR) print "" }'
  done ;;
esac
true`;
