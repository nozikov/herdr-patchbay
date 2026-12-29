secrets_warning() {
  case $1 in
    0) return 0 ;;
    3) print -u2 "WARNING: the secrets program was NOT updated (see above): the installed one keeps all its secrets; the rest is installed." ;;
    4) print -u2 "WARNING: the secrets program is in place but launchd did not start it (see above); nothing is lost; run scripts/secrets-install.sh again." ;;
    5) print -u2 "WARNING: the secrets program update is HALF DONE (see above); nothing is lost, but run scripts/secrets-install.sh again now." ;;
    *) print -u2 "WARNING: the secrets issuer was not installed or updated (see above); the rest is installed." ;;
  esac
}
