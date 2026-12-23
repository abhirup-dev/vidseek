#!/bin/sh
# Install vidseek in one step. Run sh install.sh from source or sh vidseek.run from a release.
# Uses the local browser. Does not change shell startup files or download dependencies.
set -eu
platform="$(uname -s)-$(uname -m)"
destination="${VIDSEEK_BIN_DIR:-$HOME/.local/bin}"
case "${1:-}" in
 --help) echo "sh $0 [--check]   Install to $destination or just verify the local build and browser discovery."; exit 0;;
 --check|'') ;;
 *) echo "Unknown option. Use --check or no arguments." >&2; exit 2;;
esac
work=$(mktemp -d "${TMPDIR:-/tmp}/vidseek-setup.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
if [ "${1:-}" != --check ]; then
 mkdir -p "$destination"
 # Use an atomic rename even if the temporary directory is on another volume.
fi
start=$(awk '/^__VIDSEEK_PAYLOAD__$/{print NR+1;exit}' "$0")
if [ -n "$start" ]; then
 case "$platform" in
 Darwin-arm64|Linux-x86_64) ;;
 *) echo "No packaged build for $platform. Run install.sh from source with Bun 1.5." >&2; exit 1;;
 esac
 tail -n +"$start" "$0" | tar -xf - -C "$work" "$platform.gz" "$platform.sha256"
 (cd "$work"; if command -v sha256sum >/dev/null; then sha256sum -c "$platform.sha256"; else shasum -a 256 -c "$platform.sha256"; fi)
 gzip -dc "$work/$platform.gz" >"$work/vidseek"
else
 here=$(dirname "$(realpath "$0")")
 runtime=$(command -v bun || true)
 if [ -z "$runtime" ]; then runtime="$HOME/.local/share/mise/installs/bun/latest/bin/bun"; fi
 if [ ! -x "$runtime" ]; then echo "Source build requires Bun 1.5. Use vidseek.run to install without Bun." >&2; exit 1; fi
 "$runtime" build --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig "$here/watch.ts" --outfile "$work/vidseek"
fi
chmod 755 "$work/vidseek"
"$work/vidseek" doctor
if [ "${1:-}" = --check ]; then exit 0; fi
target="$destination/vidseek"
if [ -L "$target" ] || { [ -e "$target" ] && ! cmp -s "$work/vidseek" "$target"; }; then
 echo "Existing file at $target. Choose VIDSEEK_BIN_DIR to use a different directory." >&2; exit 1
fi
if [ ! -e "$target" ]; then
 stage=$(mktemp "$destination/.vidseek.XXXXXXXX")
 trap 'rm -rf "$work"; rm -f "$stage"' EXIT
 cp "$work/vidseek" "$stage"
 chmod 755 "$stage"
 mv -n "$stage" "$target"
fi
printf 'bin: %s\nversion: %s\n' "$target" "$("$target" --version)"
exit 0
