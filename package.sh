#!/bin/sh
# Assemble both gzip-compressed native builds. sh package.sh BUILD_DIR OUTPUT.run
set -eu
dir=$(realpath "$1")
here=$(dirname "$(realpath "$0")")
out=$2
for target in Darwin-arm64 Linux-x86_64; do
 (cd "$dir"; shasum -a 256 "$target.gz" >"$target.sha256")
done
cat "$here/install.sh" >"$out"
printf '\n__VIDSEEK_PAYLOAD__\n' >>"$out"
COPYFILE_DISABLE=1 tar -cf - -C "$dir" Darwin-arm64.gz Darwin-arm64.sha256 Linux-x86_64.gz Linux-x86_64.sha256 -C "$here/vendor" toon.LICENSE >>"$out"
chmod +x "$out"
