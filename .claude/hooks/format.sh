#!/bin/sh
# PostToolUse hook: formats the file an Edit or Write just changed with the
# repo's Prettier (its config and .prettierignore apply). Files outside the
# repository and types Prettier doesn't know are left alone.
root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
file=$(jq -r '.tool_input.file_path // empty')
case "$file" in
  "$root"/*) ;;
  *) exit 0 ;;
esac
cd "$root" && node_modules/.bin/prettier --write --ignore-unknown --log-level warn "$file"
