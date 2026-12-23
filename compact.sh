#!/bin/sh
# Release header. package-compact.sh appends the bundled application.
set -eu
case "${1:-}" in
 --help) echo "sh $0  Reuse local tools. If Bun 1.5+ is missing, fetch a private runtime via npm."; exit 0;;
 '') ;;
 *) echo "Use --help or no arguments" >&2; exit 2;;
esac
start=$(awk '/^__APPLICATION__$/{print NR+1;exit}' "$0")
[ -n "$start" ] || { echo "Build the installer with package-compact.sh first." >&2; exit 1; }
dir=${VIDSEEK_BIN_DIR:-"$HOME/.local/bin"}
mkdir -p "$dir"
dir=$(cd "$dir" && pwd)
target=$dir/vidseek
if [ -L "$target" ] || { [ -e "$target" ] && ! head -n 2 "$target" | grep -qx '// vidseek compact'; }; then
 echo "Existing file at $target. Set VIDSEEK_BIN_DIR to another directory." >&2; exit 1
fi
private=$dir/.vidseek-deps
runtime=
for b in "$(command -v bun || true)" "$HOME/.bun/bin/bun" "$HOME/.local/share/mise/installs/bun/latest/bin/bun" "$HOME/.local/bin/bun" "$private/node_modules/.bin/bun"; do
 if [ -x "$b" ] && "$b" --version | awk -F. 'NR==1{ok=($1>1||($1==1&&$2>=5))} END{exit !ok}'; then runtime=$b; break; fi
done
if [ -z "$runtime" ]; then
 command -v npm >/dev/null || { echo "Need Bun 1.5+ or npm for the private runtime." >&2; exit 1; }
 npm install --prefix "$private" --no-audit --no-fund --no-save bun@1.5.0
 runtime=$private/node_modules/.bin/bun
fi
stage=$(mktemp "$dir/.vidseek.XXXXXXXX")
trap 'rm -f "$stage"' EXIT
{
 printf '#!%s\n// vidseek compact\n' "$runtime"
 printf '%s\n' 'process.env.PATH += ":" + import.meta.dir + "/.vidseek-deps/media/bin";'
 tail -n +"$start" "$0"
} >"$stage"
chmod 755 "$stage"
"$stage" --backends
mv -f "$stage" "$target"
printf 'Installed %s. Start with %s sample <url>\n' "$target" "$target"
exit 0
