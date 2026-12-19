#!/usr/bin/env bash
# Remote half of macbook.sh. No service management; close only the T3 desktop window.
set -euo pipefail
fail() { echo "$*" >&2; exit 1; }
[[ $(id -un) == kbmac16 && $HOME == /home/kbmac16 && $(uname -sm) == 'Linux x86_64' &&
   $(hostname -s) =~ ^(kbmac16-apple-macbookpro161|macbook-pro)$ ]] || fail "Wrong MacBook target."
cd "$HOME/.local/share/t3code"
exec 9<.
flock -n 9 || fail "Another install is running."
app=T3-Code.AppImage
backup=$app.stock-backup
[[ -f $app && ! -L $app && ! -L $backup ]] || fail "Check the desktop installation."
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
[[ $(hyprctl -j instances | jq length) == 1 ]] || fail "Expected one Hyprland session."
windows() {
  hyprctl -i 0 -j clients | jq -r '.[] | select(.class | test("^(com\\.t3tools\\.t3code|t3[ -]?code)$";"i")) | [.address,.pid] | @tsv'
}

rm -f -- "$app.new"
trap 'rm -f -- "$app.new"' EXIT
case $1 in
  deploy)
    cat > "$app.new"
    echo "$2  $app.new" | sha256sum -c -
    chmod 755 "$app.new"
    if [[ ! -e $backup ]]; then
      ln -T "$app" "$backup"
    fi ;;
  rollback)
    [[ -s $backup ]] || fail "No stock backup."
    cp --reflink=auto -p "$backup" "$app.new" ;;
  *) fail "Unknown operation." ;;
esac
[[ -f $backup && -s $backup && -x $backup ]] || fail "Check the stock backup."
window=$(windows)
if [[ -n $window ]]; then
  [[ $window != *$'\n'* ]] || fail "Close extra T3 Code windows and retry."
  read -r address pid <<< "$window"
  [[ $address =~ ^0x[[:xdigit:]]+$ && $pid =~ ^[0-9]+$ ]]
  hyprctl -i 0 dispatch "hl.dsp.window.close({ window = \"address:$address\" })" >/dev/null ||
    hyprctl -i 0 dispatch closewindow "address:$address" >/dev/null
  for _ in {1..100}; do [[ -d /proc/$pid ]] || break; sleep .1; done
  [[ ! -d /proc/$pid ]] || fail "Desktop still running. Quit it normally, then retry."
fi
mv -fT "$app.new" "$app"
launch="$PWD/$app --ozone-platform=wayland"
hyprctl -i 0 dispatch "hl.dsp.exec_cmd(\"$launch\")" >/dev/null ||
  hyprctl -i 0 dispatch exec "$launch" >/dev/null
for _ in {1..150}; do
  window=$(windows)
  if [[ -n $window ]]; then echo "$1: T3 Code window present."; exit; fi
  sleep .1
done
fail "Image replaced, but no T3 window detected. Check the desktop before retrying."
