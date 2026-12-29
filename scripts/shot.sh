#!/bin/zsh
set -euo pipefail

out=${1-}
if [[ -z $out || $out != *.png ]]; then
  print -u2 "usage: scripts/shot.sh <out.png>"
  exit 2
fi
out=${out:A}
back=
tmp=$(mktemp -d "${TMPDIR:-/tmp}/pb-shot.XXXXXX")

window_id() {
  osascript -l JavaScript -e '
    ObjC.import("CoreGraphics");
    const all = ObjC.deepUnwrap(ObjC.castRefToObject(
      $.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID)));
    const ws = all.filter(w => w.kCGWindowOwnerName === "Herdr" && w.kCGWindowLayer === 0);
    ws.sort((a, b) => b.kCGWindowBounds.Width * b.kCGWindowBounds.Height
                    - a.kCGWindowBounds.Width * a.kCGWindowBounds.Height);
    ws.length ? String(ws[0].kCGWindowNumber) : "";' 2>/dev/null
}

by_herdr() { herdr-app shot "$1" >/dev/null 2>&1 && [[ -s $1 ]]; }
by_screencapture() {
  [[ -n $wid ]] && screencapture -x -o -l "$wid" "$1" >/dev/null 2>&1 && [[ -s $1 ]]
}

switched=0
switch_back() {
  (( switched )) || return 0
  herdr-app do layout.switch --name "$back" >/dev/null 2>&1 || return 1
  switched=0
}
restore() {
  switch_back || print -u2 "shot.sh: could not switch back to $back, switch by hand"
  rm -rf "$tmp"
}
trap restore EXIT INT TERM

hstatus=$(herdr-app status 2>/dev/null || true)
if [[ $hstatus != *'"layout"'* ]]; then
  print -u2 "shot.sh: Herdr is not running (herdr-app status failed)"
  exit 1
fi
back=$(print -r -- "$hstatus" | sed -n 's/^[[:space:]]*"layout":[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
if [[ -z $back ]]; then
  print -u2 "shot.sh: could not read the current layout from herdr-app status"
  exit 1
fi
wid=$(window_id || true)

methods=(by_herdr by_screencapture)
if [[ $back == patchbay ]]; then
  for m in $methods; do
    if $m "$tmp/now-$m.png"; then
      mkdir -p "${out:h}"
      cp "$tmp/now-$m.png" "$out"
      print -u2 "shot.sh: already on patchbay, no switch made; the picture may be a stale frame, check it."
      print -r -- "$out"
      exit 0
    fi
  done
  print -u2 "shot.sh: already on patchbay and no picture could be taken."
  exit 1
fi

for m in $methods; do $m "$tmp/before-$m.png" || true; done

switched=1
herdr-app do layout.switch --name patchbay >/dev/null
sleep 1.5

for m in $methods; do $m "$tmp/after-$m.png" || true; done

if ! switch_back; then
  print -u2 "shot.sh: could not switch back to $back; switch by hand. No picture saved."
  exit 1
fi

for m in $methods; do
  a=$tmp/before-$m.png b=$tmp/after-$m.png
  [[ -s $a && -s $b ]] || continue
  if ! cmp -s "$a" "$b"; then
    mkdir -p "${out:h}"
    cp "$b" "$out"
    print -r -- "$out"
    exit 0
  fi
done

print -u2 "shot.sh: no fresh picture of the window."
print -u2 "  herdr-app shot gave the same (stale) frame before and after the switch, and"
print -u2 "  screencapture gave nothing new. Two causes:"
print -u2 "   - no Screen Recording permission for the terminal app"
print -u2 "     (System Settings > Privacy & Security > Screen Recording);"
print -u2 "   - Herdr does not draw while it is in the background: bring it to the front and run again."
exit 1
