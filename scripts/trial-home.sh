usual_home=$HOME/.config/herdr-app
trial=
if [[ -n ${PATCHBAY_HOME-} ]]; then
  trial="PATCHBAY_HOME is set"
elif [[ ${home:A} != ${usual_home:A} ]]; then
  trial="HERDR_APP_HOME is not ~/.config/herdr-app"
fi
