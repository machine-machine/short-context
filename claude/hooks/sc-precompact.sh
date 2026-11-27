#!/usr/bin/env bash
# sc-precompact.sh — Claude Code PreCompact hook: shape what survives compaction.
#
# PreCompact hook stdout is appended to Claude Code's own compaction instructions
# (verified in 2.1.304: hook output feeds `newCustomInstructions`). So this hook
# turns every manual and automatic compaction into a forward brief instead of a
# narrative summary. Silent-fail: never blocks compaction.

set -u

_stdin=""; _line=""
while IFS= read -r -t 5 _line 2>/dev/null; do _stdin="${_stdin}${_line}"; done || true
if [ -n "${_line:-}" ]; then _stdin="${_stdin}${_line}"; fi

DIR="$(cd "$(dirname "$0")" && pwd)"
BRIEF=""
for c in "${DIR}/brief.md" "${DIR}/../../lib/brief.md"; do
  [ -f "$c" ] && { BRIEF="$(cat "$c")"; break; }
done
[ -n "$BRIEF" ] || exit 0

# Steer the brief at the existing spill file when the repo already keeps one.
if [ -f "./.context/BRIEF.md" ]; then
  printf '%s\n\nA working brief already exists at .context/BRIEF.md — fold it in and keep its paths.\n' "$BRIEF"
else
  printf '%s\n\nAfter compacting, write the brief to .context/BRIEF.md so it survives the next compaction too.\n' "$BRIEF"
fi