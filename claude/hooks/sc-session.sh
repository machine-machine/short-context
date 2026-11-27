#!/usr/bin/env bash
# sc-session.sh — Claude Code SessionStart hook: install the short-context rules.
#
# Emits the context-discipline block as additionalContext so every session starts
# with the behaviour in force. Rules live in rules.md next to this hook; a missing
# file exits silently. Never blocks a session.

set -u

_stdin=""; _line=""
while IFS= read -r -t 5 _line 2>/dev/null; do _stdin="${_stdin}${_line}"; done || true
if [ -n "${_line:-}" ]; then _stdin="${_stdin}${_line}"; fi

command -v jq >/dev/null 2>&1 || exit 0

DIR="$(cd "$(dirname "$0")" && pwd)"
RULES=""
for c in "${DIR}/rules.md" "${DIR}/../../lib/rules.md"; do
  [ -f "$c" ] && { RULES="$(cat "$c")"; break; }
done
[ -n "$RULES" ] || exit 0

jq -cn --arg ctx "${RULES}" \
  '{hookSpecificOutput:{hookEventName:"SessionStart",additionalContext:$ctx}}' 2>/dev/null || exit 0