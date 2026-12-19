#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
host=kbmac16@macbook-pro
action=$1
shift
dry=false
if [[ ${1:-} == --dry-run ]]; then dry=true; shift; fi
image=/dev/null
digest=-
case "$action:$#" in
  deploy:0)
    $dry && { echo "Dry run requires the AppImage path." >&2; exit 2; }
    out=$(mktemp -d)
    trap 'rm -rf -- "$out"' EXIT
    "$here/build-linux.sh" --output-dir "$out"
    set -- "$out"/*x86_64.AppImage
    [[ $# == 1 ]]
    image=$1 ;;
  deploy:1) image=$1 ;;
  rollback:0) ;;
  *) echo "Use deploy-macbook.sh [--dry-run] [image] or rollback-macbook.sh [--dry-run]." >&2; exit 2 ;;
esac
if [[ $action == deploy ]]; then
  [[ -f $image && $(file -b -- "$image") == "ELF 64-bit"*"x86-64"* &&
     $(od -An -tx1 -j8 -N3 -- "$image" | tr -d ' ') == 414902 ]] ||
    { echo "Expected a Linux x64 type-2 AppImage." >&2; exit 1; }
  digest=$(sha256sum < "$image" | cut -d' ' -f1)
  echo "$digest  $image"
fi
bash -n "$here/install.sh"
if $dry; then
  echo "Dry run: $action → $host:.local/share/t3code/T3-Code.AppImage; no SSH or restart."
  exit
fi
# Bash on Omarchy. Stream the image on stdin; the restart never inherits the SSH channel.
ssh -T "$host" "bash -c $(printf %q "$(<"$here/install.sh")") -- $action $digest" < "$image"
