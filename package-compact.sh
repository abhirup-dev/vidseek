#!/bin/sh
set -eu
out=$1
here=$(dirname "$(realpath "$0")")
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
bun build "$here/watch.ts" --target=bun --minify --outfile "$temp/app.js"
{
 cat "$here/compact.sh"
 printf '\n__APPLICATION__\n'
 sed '1d' "$temp/app.js"
 printf '\n/*\n'
 cat "$here/vendor/toon.LICENSE"
 printf '\n*/\n'
} >"$out"
chmod 755 "$out"
