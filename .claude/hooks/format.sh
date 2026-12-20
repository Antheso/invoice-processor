#!/bin/sh
# PostToolUse hook: formats the file an Edit or Write just changed with the
# repo's Prettier (its config and .prettierignore apply). Files outside the
# repository, files that are gone and types Prettier doesn't know are left alone.
root=$(realpath "${CLAUDE_PROJECT_DIR:-.}") || exit 0
file=$(jq -r '.tool_input.file_path // empty') || exit 0
[ -f "$file" ] || exit 0
file=$(realpath "$file") || exit 0
case "$file" in
  "$root"/*) ;;
  *) exit 0 ;;
esac
cd "$root" && node_modules/.bin/prettier --write --ignore-unknown --log-level warn "$file"
