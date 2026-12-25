#!/usr/bin/env bash
# Keep upstream's glibc 2.39 ceiling even when node-gyp rebuilds node-pty on rolling Arch.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(uname -sm) == 'Linux x86_64' ]]
# Staging takes gigabytes, more than the quota on a memory-backed /tmp.
export TMPDIR=${XDG_CACHE_HOME:-$HOME/.cache}/t3code-fork-build
mkdir -p "$TMPDIR"
if [[ $(getconf GNU_LIBC_VERSION | sort -V - <(echo 'glibc 2.39') | tail -1) != 'glibc 2.39' ]]; then
  root=$(mktemp -d)
  trap 'rm -rf -- "$root"' EXIT
  # Launchpad keeps every version; the mirrors drop one as soon as the next is out.
  for pkg in libc6 libc6-dev; do
    curl -fsSL --retry 2 "https://launchpad.net/ubuntu/+archive/primary/+files/${pkg}_2.39-0ubuntu8.13_amd64.deb" -o "$root/$pkg.deb"
  done
  (
    cd "$root"
    sha256sum -c <<'HASHES'
e6fe66bfd5bbb40043020611458689937464965f928832128bb952deb6c4e37f  libc6.deb
130349d4f3ac508d349fcd822aa7b27516c27d21996e6fd1c448bc36741c2a49  libc6-dev.deb
HASHES
    dpkg-deb -x libc6.deb .
    dpkg-deb -x libc6-dev.deb .
    ln -s usr/lib lib
    ln -s usr/lib64 lib64
    ln -sfn ../lib/x86_64-linux-gnu/ld-linux-x86-64.so.2 usr/lib64/ld-linux-x86-64.so.2
    cd usr/include
    ln -s x86_64-linux-gnu/* /usr/include/{linux,asm,asm-generic} .
  )
  export CFLAGS="--sysroot=$root -B$root/usr/lib/x86_64-linux-gnu/"
  export CXXFLAGS="$CFLAGS" LDFLAGS="$CFLAGS -L$root/lib/x86_64-linux-gnu"
fi
pnpm dist:desktop:linux "$@"
