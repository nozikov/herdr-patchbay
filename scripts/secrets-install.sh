#!/bin/zsh
set -euo pipefail

repo=${0:A:h:h}
source_dir=${PATCHBAY_SECRETS_SOURCE:-$repo/secrets}
real_data=${HERDR_APP_HOME:-$HOME/.config/herdr-app}/data/patchbay
account_home=$(id -P "$(id -un)" 2>/dev/null | cut -d: -f9)
account_data=${account_home:-/nonexistent}/.config/herdr-app/data/patchbay
data=${PATCHBAY_SECRETS_DATA:-$real_data}
secrets=$data/secrets
bin_dir=$secrets/bin
bundle=$bin_dir/Patchbay.app
program=$bundle/Contents/MacOS/patchbay-secret
fresh_dir=$bin_dir/new
fresh=$fresh_dir/Patchbay.app
fresh_program=$fresh/Contents/MacOS/patchbay-secret
retired=$bin_dir/Patchbay.app.old
previous_dir=$bin_dir/previous
unverified_dir=$bin_dir/unverified
marker=$bin_dir/updating
lock_file=$secrets/install.lock
bare_program=$bin_dir/patchbay-secret
info_template=$repo/scripts/Patchbay.Info.plist
icon=${PATCHBAY_SECRETS_ICON:-/Applications/Herdr.app/Contents/Resources/Herdr.icns}
stamp=$secrets/source.sha256
label=tech.patchbay.secret
agent=$HOME/Library/LaunchAgents/$label.plist
link=$HOME/.local/bin/patchbay-secret
launchd_retries=3
listed_wait_seconds=10
plan_retry_seconds=2
test_store=${PATCHBAY_SECRETS_TEST_STORE-}
test_presence=${PATCHBAY_SECRETS_TEST_PRESENCE-}
test_agent=${PATCHBAY_SECRETS_TEST_AGENT-}
accept_unreadable=${PATCHBAY_SECRETS_ACCEPT_UNREADABLE-}
drop_variables=${PATCHBAY_SECRETS_DROP_VARIABLES-}
swapping=0
child=
readable=0
unreadable=0
variables=0
vars_off=0
kind=
adopted=
adopted_names=
adopted_vars=
kept_valid=
kept_tail=
settled=0
finishing=0
partial=0
lock_fd=
m_phase=
m_old=
m_new=
m_hash=
m_names=
m_vars=
zmodload zsh/net/socket
zmodload zsh/system

is_real_folder() {
  [[ -d $account_data && $data -ef $account_data ]]
}

elsewhere=0
if [[ -n ${PATCHBAY_SECRETS_DATA-} ]]; then
  if [[ ! -d $data || ! -O $data ]]; then
    print -u2 "secrets: PATCHBAY_SECRETS_DATA must be an existing folder of yours: $data"
    exit 1
  fi
  is_real_folder || elsewhere=1
fi
if [[ -n $test_store || -n $test_presence || -n $test_agent ]] && (( ! elsewhere )); then
  print -u2 "secrets: PATCHBAY_SECRETS_TEST_STORE, PATCHBAY_SECRETS_TEST_PRESENCE and PATCHBAY_SECRETS_TEST_AGENT work only with PATCHBAY_SECRETS_DATA set to a test folder"
  exit 1
fi
if [[ -n $test_presence && $test_presence != (yes|no|wait) ]]; then
  print -u2 "secrets: PATCHBAY_SECRETS_TEST_PRESENCE is yes, no or wait"
  exit 1
fi
launchd=1
if (( elsewhere )) || [[ ${PATCHBAY_SECRETS_NO_LAUNCHD-} == 1 ]]; then
  launchd=0
fi

locked() {
  if ! : >> "$lock_file" 2>/dev/null; then
    print "secrets: the lock $lock_file cannot be written; nothing was changed"
    return 3
  fi
  zsystem flock -t 0 -f lock_fd "$lock_file" 2>/dev/null && return 0
  print "secrets: another secrets install is running; nothing was changed"
  return 3
}

agent_ctl() {
  (( launchd )) && is_real_folder || return 0
  launchctl "$@"
}

cdhash_of() {
  { codesign -dvvv "$1" 2>&1 || true; } | sed -n 's/^CDHash=//p'
}

source_hash() {
  local sum
  sum=$({
    (cd "$source_dir" && find Package.swift Sources -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256)
    shasum -a 256 < "$info_template"
  } | shasum -a 256)
  print -r -- "${sum%% *}"
}

xml_text() {
  local text=$1
  text=${text//&/&amp;}
  text=${text//</&lt;}
  text=${text//>/&gt;}
  print -r -- "$text"
}

copy_program() {
  if [[ -n ${PATCHBAY_SECRETS_PREBUILT-} ]]; then
    cp "$PATCHBAY_SECRETS_PREBUILT" "$fresh_program"
    return
  fi
  swift build --package-path "$source_dir" -c release || return 1
  cp "$(swift build --package-path "$source_dir" -c release --show-bin-path)/patchbay-secret" "$fresh_program"
}

add_icon() {
  if [[ -f $icon ]]; then
    mkdir -p "$fresh/Contents/Resources" && cp "$icon" "$fresh/Contents/Resources/Patchbay.icns"
  else
    plutil -remove CFBundleIconFile "$fresh/Contents/Info.plist"
  fi
}

build_fresh() {
  rm -rf "$fresh_dir"
  mkdir -p "${fresh_program:h}" || return 1
  copy_program || return 1
  chmod 755 "$fresh_program" || return 1
  cp "$info_template" "$fresh/Contents/Info.plist" || return 1
  add_icon || return 1
  codesign -s - -o runtime --force "$fresh"
}

place_fresh() {
  rm -rf "$retired"
  if [[ -e $bundle ]]; then
    mv "$bundle" "$retired"
  fi
  mv "$fresh" "$bundle"
  rm -rf "$retired" "$fresh_dir" "$bare_program"
}

load_agent() {
  if [[ -n $test_agent ]]; then
    "$test_agent" load "$program" "$data"
    return
  fi
  (( launchd )) || return 0
  mkdir -p "${agent:h}"
  local text
  text=$(<"$repo/scripts/$label.plist")
  text=${text//__PROGRAM__/$(xml_text "$program")}
  text=${text//__DATA__/$(xml_text "$data")}
  print -r -- "$text" > "$agent"
  agent_ctl bootout "gui/$UID/$label" 2>/dev/null || true
  local try
  for try in {1..$launchd_retries}; do
    agent_ctl bootstrap "gui/$UID" "$agent" && return 0
    sleep 1
  done
  print -u2 "secrets: launchd did not load $agent"
  return 1
}

stop_agent() {
  if [[ -n $test_agent ]]; then
    "$test_agent" stop "$program" "$data" || true
    return 0
  fi
  (( launchd )) || return 0
  agent_ctl bootout "gui/$UID/$label" 2>/dev/null || true
}

agent_missing() {
  (( launchd )) && is_real_folder && ! agent_ctl print "gui/$UID/$label" >/dev/null 2>&1
}

unload_agent() {
  stop_agent
  (( launchd )) && is_real_folder || return 0
  rm -f "$agent"
}

is_our_link() {
  [[ -L $link ]] || return 1
  local target
  target=$(readlink "$link")
  [[ $target == "$program" || $target == "$bare_program" ]]
}

link_program() {
  (( elsewhere )) && return 0
  mkdir -p "${link:h}"
  if [[ -e $link || -L $link ]] && ! is_our_link; then
    print -u2 "secrets: $link is not Patchbay's link and is left alone"
    return 0
  fi
  ln -sfn "$program" "$link"
}

unlink_program() {
  (( elsewhere )) && return 0
  if is_our_link; then
    rm -f "$link"
  fi
}

installed_program() {
  if [[ -x $program ]]; then
    print -r -- "$program"
  elif [[ -x $bare_program ]]; then
    print -r -- "$bare_program"
  fi
}

say_unreadable() {
  print "secrets: this is a new build (${1[1,12]}); the keychain lets only the build that stored a secret read it."
  print "secrets: secrets stored by the previous build now show as unreadable; enter each again with its projects:"
  print "secrets:   patchbay-secret add NAME --value-stdin --projects a,b   (without --projects a secret is offered in every project)"
}

adopt_flags() {
  reply=(--data "$data")
  (( elsewhere )) || return 0
  if [[ -n $test_store ]]; then
    reply+=(--store "file:$test_store")
  else
    reply+=(--store memory)
  fi
  reply+=(--presence "${test_presence:-no}")
}

waited() {
  local rc=0
  "$@" &
  child=$!
  wait $child || rc=$?
  child=
  return $rc
}

flush() {
  /bin/sync
}

dead_socket() {
  [[ -S $1 ]] || return 1
  zsocket "$1" 2>/dev/null || return 0
  exec {REPLY}>&-
  return 1
}

clear_dead_sockets() {
  local socket
  for socket in "$secrets/issuer.sock" "$secrets/handover.sock"; do
    if dead_socket "$socket"; then
      rm -f "$socket"
    fi
  done
}

issuer_live() {
  [[ -S $secrets/issuer.sock ]] && ! dead_socket "$secrets/issuer.sock"
}

ensure_agent() {
  if agent_missing || ! issuer_live; then
    load_agent
  fi
}

write_marker() {
  local lines=("$1 $2 $3" "$4" "$5")
  [[ -z ${6-} ]] || lines+=("$6")
  print -rl -- "${lines[@]}" > "$marker.tmp" || return 1
  mv "$marker.tmp" "$marker" || return 1
  flush
}

read_marker() {
  local text first rest words
  m_phase=
  m_old=
  m_new=
  m_hash=
  m_names=
  m_vars=
  text=$(<"$marker") 2>/dev/null || return 1
  first=${text%%$'\n'*}
  words=(${=first})
  if (( ${#words} == 1 )); then
    m_phase=swapping
    m_old=${words[1]}
  elif (( ${#words} == 3 )); then
    m_phase=${words[1]}
    m_old=${words[2]}
    m_new=${words[3]}
    if [[ $text == *$'\n'* ]]; then
      rest=${text#*$'\n'}
      m_hash=${rest%%$'\n'*}
      if [[ $rest == *$'\n'* ]]; then
        rest=${rest#*$'\n'}
        m_names=${rest%%$'\n'*}
        [[ $rest != *$'\n'* ]] || m_vars=${rest#*$'\n'}
      fi
    fi
  else
    return 1
  fi
  [[ $m_old =~ '^[0-9a-f]{16}$' && $m_phase == (swapping|started) ]] || return 1
  [[ $m_phase == swapping ]] || [[ $m_new =~ '^[0-9a-f]{16}$' && $m_hash =~ '^[0-9a-f]{64}$' ]]
}

set_aside() {
  [[ -e $bundle ]] || return 0
  local hex
  hex=$(cdhash_of "$program")
  hex=${hex[1,16]}
  [[ -n $hex ]] || hex=unknown-$(date +%s)-$$
  rm -rf "$unverified_dir/$hex" || return 1
  mkdir -p "$unverified_dir/$hex" || return 1
  mv "$bundle" "$unverified_dir/$hex/Patchbay.app"
}

restore_guessed() {
  local kept=("$previous_dir"/*/Patchbay.app(N/))
  [[ ! -e $bundle && ${#kept} == 1 ]] || return 1
  mv "$kept[1]" "$bundle" || return 1
  rm -f "${kept[1]:h}/unadopted"
  rmdir "${kept[1]:h}" "$previous_dir" 2>/dev/null || true
}

restore_previous() {
  local hex=$1
  [[ -n $hex ]] || { restore_guessed; return; }
  local kept=$previous_dir/$hex/Patchbay.app
  [[ -d $kept ]] || return 0
  [[ $(cdhash_of "$program") != $hex* ]] || return 0
  set_aside || return 1
  mv "$kept" "$bundle" || return 1
  rm -f "$previous_dir/$hex/unadopted"
  rmdir "$previous_dir/$hex" "$previous_dir" 2>/dev/null || true
}

recover_update() {
  [[ -e $marker ]] || return 0
  read_marker || m_old=
  unload_agent
  restore_previous "$m_old" || return 5
  rm -f "$marker" || return 5
  flush
  swapping=0
  rm -rf "$fresh_dir" || true
  clear_dead_sockets
  load_agent || return 4
}

say_undone() {
  case $1 in
    4) print "secrets: NOT updated: the previous program is back, but launchd did not start it; run scripts/secrets-install.sh again" ;;
    5) print "secrets: the update is half done: the previous program could not be put back by itself (it is kept in $previous_dir); run scripts/secrets-install.sh again now" ;;
  esac
}

undo_update() {
  local rc=0
  recover_update || rc=$?
  swapping=0
  say_undone $rc
  return $rc
}

interrupted() {
  [[ -z $child ]] || kill "$child" 2>/dev/null || true
  local rc=0
  if (( settled && partial )); then
    print "secrets: interrupted while finishing: the new program is in place, and the previous one in $previous_dir stays the only reader of the secrets it alone could read; run scripts/secrets-install.sh again to finish"
    exit $1
  elif (( settled )); then
    print "secrets: interrupted while finishing: the new program is in place with all the secrets; run scripts/secrets-install.sh again to finish"
    exit $1
  elif (( finishing )); then
    print "secrets: interrupted while completing an earlier update: nothing was removed; run scripts/secrets-install.sh again"
    exit $1
  elif (( swapping )); then
    undo_update || rc=$?
    (( rc == 0 )) || exit $rc
    print "secrets: NOT updated: interrupted; the previous program is back and keeps all its secrets"
  elif [[ -e $fresh_dir ]]; then
    print "secrets: NOT updated: interrupted; the installed program keeps all its secrets"
  fi
  rm -rf "$fresh_dir"
  exit $1
}

left_unfinished() {
  (( swapping && ! settled )) || return 0
  local rc=0
  undo_update || rc=$?
  (( rc != 0 )) || print "secrets: NOT updated: stopped during the swap; the previous program is back and keeps all its secrets"
}

trap 'interrupted 129' HUP
trap 'interrupted 130' INT
trap 'interrupted 143' TERM
trap 'left_unfinished' EXIT

plan_update() {
  local out rc try words
  for try in 1 2; do
    rc=0
    out=$("$fresh_program" adopt --from "$program" --plan "${flags[@]}") || rc=$?
    (( rc == 69 && try == 1 )) || break
    if agent_missing; then
      load_agent || true
    fi
    sleep $plan_retry_seconds
  done
  (( rc == 0 )) || return $rc
  words=(${=${out%%$'\n'*}})
  (( ${#words} >= 3 && ${#words} <= 5 )) || return 70
  readable=${words[1]}
  unreadable=${words[2]}
  kind=${words[3]}
  variables=${words[4]:-0}
  vars_off=0
  if (( ${#words} == 5 )); then
    [[ ${words[5]} == off ]] || return 70
    vars_off=1
  fi
  [[ $readable == <-> && $unreadable == <-> && $kind == (handover|legacy) && $variables == <-> ]] || return 70
  (( vars_off == 0 )) || variables=0
}

no_adopt() {
  [[ ${PATCHBAY_SECRETS_NO_ADOPT-} == 1 ]] && return 0
  [[ ! -t 0 && -z $test_store ]]
}

secrets_word() {
  (( $1 == 1 )) && print "1 secret" || print "$1 secrets"
}

vars_word() {
  (( $1 == 1 )) && print "1 variable" || print "$1 variables"
}

moving_words() {
  local words=$(secrets_word $readable)
  (( variables == 0 )) || words+=" and $(vars_word $variables)"
  print -r -- "$words"
}

say_touches() {
  local count=$(moving_words)
  if [[ $kind == legacy ]]; then
    print "secrets: moving $count to the new build asks for $(( readable + 1 )) Touch ID touches: one to accept them, then one for each secret."
  else
    print "secrets: moving $count to the new build asks for 2 Touch ID touches: one from the installed program, one from the new build."
  fi
  print "secrets: nothing is replaced until every touch is answered; cancelling one leaves the installed program as it is."
}

adopt_staged() {
  local legacy=() rc=0
  [[ $kind == legacy ]] && legacy=(--legacy)
  say_touches
  "$fresh_program" adopt --from "$program" "${legacy[@]}" --expect "$readable" --expect-variables "$variables" "${flags[@]}" > "$fresh_dir/adopted" &
  child=$!
  wait $child || rc=$?
  child=
  adopted=$(<"$fresh_dir/adopted")
  return $rc
}

read_kept() {
  local text=${1#kept: }
  kept_valid=
  kept_tail=
  [[ -n $1 ]] || return 0
  if [[ $text == '(+'* ]]; then
    kept_tail=$text
    return 0
  fi
  kept_valid=${text%% *}
  [[ $text != *' '* ]] || kept_tail=${text#* }
}

read_adopted() {
  local lines=("${(@f)adopted}") i
  adopted_names=${lines[1]-}
  adopted_vars=
  read_kept ""
  for (( i = 2; i <= ${#lines}; i++ )); do
    case ${lines[i]} in
      'variables: '*) adopted_vars=${lines[i]#variables: } ;;
      'kept: '*) read_kept "${lines[i]}" ;;
      *) return 1 ;;
    esac
  done
}

checked_names() {
  local all=()
  [[ -z $1 ]] || all+=($1)
  [[ -z $kept_valid ]] || all+=($kept_valid)
  print -r -- ${(j:,:)all}
}

keep_previous() {
  local hex=$1 new=$2 hash=$3 names=$4 unadopted=$5 vars=${6-}
  write_marker swapping "$hex" "$new" "$hash" "$names" "$vars" || return 1
  swapping=1
  unload_agent
  rm -rf "$previous_dir/$hex" || return 1
  mkdir -p "$previous_dir/$hex" || return 1
  chmod 700 "$previous_dir" || return 1
  if (( unadopted )); then
    : > "$previous_dir/$hex/unadopted" || return 1
  fi
  mv "$bundle" "$previous_dir/$hex/Patchbay.app" || return 1
  [[ ! -e $bundle ]] || return 1
  mv "$fresh" "$bundle" || return 1
  flush
}

verify_lists() {
  reply=()
  [[ -z $1 ]] || reply+=(--names "$1")
  [[ -z $2 ]] || reply+=(--variables "$2")
}

verify_installed() {
  [[ -n $1 || -n ${2-} ]] || return 0
  verify_lists "$1" "${2-}"
  waited "$program" adopt --verify "${reply[@]}" "${flags[@]}"
}

check_through_daemon() {
  (( launchd )) || [[ -n $test_agent ]] || return 0
  [[ -n $1 || -n ${2-} ]] || return 0
  local rc try lists
  verify_lists "$1" "${2-}"
  lists=("${reply[@]}")
  for try in {1..$listed_wait_seconds}; do
    rc=0
    waited "$program" adopt --verify --listed "${lists[@]}" "${flags[@]}" || rc=$?
    (( rc == 69 )) || break
    sleep 1
  done
  return $rc
}

drop_older_previous() {
  local entry
  for entry in "$previous_dir"/*(N); do
    [[ ${entry:t} == $1 || -e $entry/unadopted ]] || rm -rf "$entry"
  done
}

write_stamp() {
  print -r -- "$1" > "$stamp"
  chmod 600 "$stamp"
}

finish_placed() {
  write_stamp "$1"
  link_program
  if ! load_agent; then
    print "secrets: installed $program, but launchd did not start it; run scripts/secrets-install.sh again"
    return 4
  fi
  print "secrets: installed $program"
}

refused() {
  rm -rf "$fresh_dir"
  print -r -- "secrets: NOT updated$1"
  return 3
}

plan_refused() {
  if (( $1 == 69 )); then
    refused ": the installed issuer did not answer, so its secrets cannot be moved; start Herdr (or the issuer) and run scripts/secrets-install.sh again"
  else
    refused ": the installed program could not say what it holds (adopt --plan exit $1); it keeps all its secrets"
  fi
}

adopt_refused() {
  refused " (adopt exit $1); the installed program keeps all its secrets"
}

unreadable_refused() {
  refused ": the installed program reports $(secrets_word $unreadable) it cannot read right now; this may be temporary (a locked keychain), so it stays in place; to update anyway, run again with PATCHBAY_SECRETS_ACCEPT_UNREADABLE=1; the installed program is then kept at $previous_dir/$1/Patchbay.app as the only one that can read them, and it is not removed automatically"
}

say_unadopted() {
  print -r -- "secrets: the previous program is kept at $1 and is the only one that can read $2; it is not removed automatically"
}

swap_refused() {
  local rc=0
  undo_update || rc=$?
  (( rc == 0 )) || return $rc
  refused ": $1; the previous program is back and keeps all its secrets"
}

swap_in() {
  local hash=$1 hex=$2 new=$3 names=$4 unadopted=$5 vars=${6-}
  keep_previous "$hex" "$new" "$hash" "$names" "$unadopted" "$vars" || { swap_refused "the bundles could not be swapped"; return; }
  verify_installed "$names" || { swap_refused "the new build could not read the moved secrets at its final place"; return; }
  verify_installed "" "$vars" || { swap_refused "the new build could not read the moved variables at its final place"; return; }
  write_marker started "$hex" "$new" "$hash" "$names" "$vars" || { swap_refused "the update marker could not be written"; return; }
  load_agent || { swap_refused "the new issuer could not be started"; return; }
  check_through_daemon "$names" || { swap_refused "the new issuer does not list every moved secret as readable"; return; }
  check_through_daemon "" "$vars" || { swap_refused "the new issuer does not list every moved variable"; return; }
  settled=1
  rm -f "$marker"
  flush
  swapping=0
  rm -rf "$fresh_dir"
  drop_older_previous "$hex"
  write_stamp "$hash"
  link_program
  print "secrets: installed $program; the previous program is kept at $previous_dir/$hex/Patchbay.app"
}

unaccepted_count() {
  local n=${1#\(+}
  print -r -- ${n%% *}
}

say_unchecked() {
  local n=$(unaccepted_count "$kept_tail")
  if (( n == 1 )); then
    print "secrets: 1 kept record with a name this build does not accept cannot be checked"
  else
    print "secrets: $n kept records with names this build does not accept cannot be checked"
  fi
}

say_adopted() {
  local kept=() tail
  [[ -z $kept_valid ]] || kept+=($kept_valid)
  [[ -z $kept_tail ]] || kept+=("$(unaccepted_count "$kept_tail") with names this build does not accept")
  (( ${#kept} == 0 )) || print -r -- "secrets: the new build already held these and keeps them: ${(pj:, plus :)kept}"
  [[ -z $kept_tail ]] || say_unchecked
  [[ $kind != legacy ]] || print "secrets: \"Always\" was not carried over from this build; each command that had it asks once more on its first run."
}

update_program() {
  local hash=$1 hex=${2[1,16]} new=${3[1,16]} rc=0 names
  clear_dead_sockets
  plan_update || rc=$?
  (( rc == 0 )) || { plan_refused $rc; return; }
  if (( vars_off )); then
    [[ $drop_variables == 1 ]] || { refused ": the installed program's variables are switched off (changed from outside); enter the secrets again or add the variables again first, or, to update without them, run again with PATCHBAY_SECRETS_DROP_VARIABLES=1"; return; }
    print "secrets: the installed program's variables are switched off (changed from outside); none are moved, add them again after the update"
  fi
  if (( readable == 0 )); then
    if (( variables > 0 )); then
      refused ": the installed program lists variables without a readable secret"
      return
    fi
    if (( unreadable == 0 )); then
      swap_in "$hash" "$hex" "$new" "" 0
      return
    fi
    [[ $accept_unreadable == 1 ]] || { unreadable_refused "$hex"; return; }
    say_unreadable "$3"
    partial=1
    swap_in "$hash" "$hex" "$new" "" 1 || return
    say_unadopted "$previous_dir/$hex/Patchbay.app" "those $(secrets_word $unreadable)"
    return
  fi
  if no_adopt; then
    refused ": $(moving_words) need your Touch ID to move; run scripts/secrets-install.sh in a terminal"
    return
  fi
  adopt_staged || rc=$?
  (( rc == 0 )) || { adopt_refused $rc; return; }
  read_adopted || { refused ": adopt printed an unknown line"; return; }
  names=$adopted_names
  local moved=(${(s:,:)names}) carried=(${(s:,:)adopted_vars})
  if (( ${#moved} != readable )); then
    refused ": the installed program's readable secrets changed between the plan and the move ($readable planned, ${#moved} moved); run scripts/secrets-install.sh again"
    return
  fi
  if (( ${#carried} != variables )); then
    refused ": the installed program's variables changed between the plan and the move ($variables planned, ${#carried} moved); run scripts/secrets-install.sh again"
    return
  fi
  swap_in "$hash" "$hex" "$new" "$(checked_names "$names")" 0 "$adopted_vars" || return
  say_adopted
}

keep_bare() {
  local hex=${1[1,16]}
  rm -rf "$previous_dir/$hex" || return 1
  mkdir -p "$previous_dir/$hex" || return 1
  chmod 700 "$previous_dir" || return 1
  mv "$bare_program" "$previous_dir/$hex/patchbay-secret" || return 1
  : > "$previous_dir/$hex/unadopted"
}

finish_forward() {
  finishing=1
  if verify_installed "$m_names" "$m_vars" && ensure_agent && check_through_daemon "$m_names" "$m_vars"; then
    rm -f "$marker"
    flush
    rm -rf "$fresh_dir"
    drop_older_previous "$m_old"
    write_stamp "$m_hash"
    link_program
    print "secrets: an interrupted update was completed: $program is the new build; the previous program is kept at $previous_dir/$m_old/Patchbay.app"
    return 0
  fi
  print "secrets: an interrupted update could not be confirmed: the new build ($m_new) stays installed at $bundle and the previous build ($m_old) stays at $previous_dir/$m_old/Patchbay.app; nothing was removed; run scripts/secrets-install.sh again"
  return 5
}

drop_garbled_marker() {
  rm -f "$marker"
  flush
  print "secrets: an unreadable update marker was removed; the installed program stays as it is"
  if ! ensure_agent; then
    print "secrets: launchd did not start the issuer; run scripts/secrets-install.sh again"
    return 4
  fi
}

recover_first() {
  rm -f "$marker.tmp"
  [[ -e $marker ]] || return 0
  if ! read_marker; then
    if [[ -x $program ]]; then
      drop_garbled_marker
      return
    fi
  elif [[ $m_phase == started && $(cdhash_of "$program") == $m_new* ]]; then
    finish_forward
    return
  fi
  local rc=0
  recover_update || rc=$?
  case $rc in
    0) print "secrets: an unfinished update was undone; the previous program is back" ;;
    4) say_undone 4; return 4 ;;
    *) say_undone 5; return 5 ;;
  esac
}

install_program() {
  if (( launchd )) && ! is_real_folder; then
    print -u2 "secrets: the issuer runs only on ${account_data}; a custom HERDR_APP_HOME is not supported, so nothing is installed"
    return 1
  fi
  mkdir -p "$secrets" || return 1
  chmod 700 "$secrets"
  locked || return
  adopt_flags
  flags=("${reply[@]}")
  recover_first || return
  if [[ -e $bundle && ! -x $program ]]; then
    refused ": the installed bundle $bundle has no runnable program, so it stays in place as it is"
    return
  fi
  local hash current old_build new_build
  hash=$(source_hash)
  if [[ -x $program && -f $stamp && $(<"$stamp") == "$hash" ]]; then
    print "secrets: up to date ($program)"
    if agent_missing && ! load_agent; then
      print "secrets: launchd did not start the issuer; run scripts/secrets-install.sh again"
      return 4
    fi
    return 0
  fi
  mkdir -p "$bin_dir"
  chmod 700 "$secrets" "$bin_dir"
  new_build=
  build_fresh && new_build=$(cdhash_of "$fresh_program")
  if [[ -z $new_build ]]; then
    rm -rf "$fresh_dir"
    print -u2 "secrets: the build or its signature failed; the installed program is left as it was"
    return 1
  fi
  current=$(installed_program)
  old_build=
  [[ -z $current ]] || old_build=$(cdhash_of "$current")
  if [[ -z $current || $old_build == "$new_build" ]]; then
    place_fresh
    finish_placed "$hash"
    return
  fi
  if [[ -z $old_build ]]; then
    refused ": the code signature of the installed program $current cannot be read, so it stays in place with all its secrets"
    return
  fi
  if [[ $current == "$bare_program" ]]; then
    keep_bare "$old_build" || { refused ": the earlier program $current could not be kept aside"; return; }
    say_unreadable "$new_build"
    say_unadopted "$previous_dir/${old_build[1,16]}/patchbay-secret" "the secrets it stored"
    place_fresh
    finish_placed "$hash"
    return
  fi
  update_program "$hash" "$old_build" "$new_build"
}

removal_refused() {
  print -r -- "secrets: NOT removed: $1; to remove anyway, run again with PATCHBAY_SECRETS_REMOVE_ANYWAY=1 (what only these programs can read becomes unreadable for good)"
  return 3
}

removal_safe() {
  [[ ${PATCHBAY_SECRETS_REMOVE_ANYWAY-} == 1 ]] && return 0
  local kept=("$previous_dir"/*/unadopted(N)) current out
  if (( ${#kept} )); then
    removal_refused "${kept[1]:h} is the only program that can read secrets it stored; removing it makes them unreadable for good"
    return
  fi
  current=$(installed_program)
  [[ -n $current ]] || return 0
  out=$("$current" list --data "$data" 2>/dev/null) || out=
  if [[ $out == *'"variables":[{'* ]]; then
    removal_refused "the installed program holds variables; removing it makes them unreadable for good"
    return
  fi
  [[ $out != *'"secrets":[]'* ]] || return 0
  if [[ $out == *'"secrets":[{'* ]]; then
    removal_refused "the installed program holds secrets; removing it makes them unreadable for good, since the keychain lets only the build that stored a secret read it"
  else
    removal_refused "the installed issuer did not answer, so it cannot say whether it holds secrets; start Herdr (or the issuer) and run again"
  fi
}

remove_program() {
  if [[ -d $secrets ]]; then
    locked || return
  fi
  if [[ -e $marker ]]; then
    print -u2 "secrets: finish or undo the update first: run scripts/secrets-install.sh"
    return 1
  fi
  rm -f "$marker.tmp"
  removal_safe || return
  unload_agent
  unlink_program
  rm -rf "$bundle" "$fresh_dir" "$retired" "$previous_dir" "$unverified_dir"
  rm -f "$bare_program" "$stamp" "$secrets/vars.sh"
  rmdir "$bin_dir" 2>/dev/null || true
  print "secrets: the program is removed; the secrets and variables stay in the login keychain (search patchbay-secret and patchbay-var in Keychain Access)"
}

case ${1-install} in
  install) install_program ;;
  remove) remove_program ;;
  *) print -u2 "usage: secrets-install.sh [install|remove]"; exit 2 ;;
esac
