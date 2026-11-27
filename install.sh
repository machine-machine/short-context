#!/usr/bin/env bash
# short-context installer — keeps coding agents on a short, compacted context.
#
#   ./install.sh                 # Claude Code + opencode
#   ./install.sh --claude        # Claude Code only
#   ./install.sh --opencode      # opencode only
#   ./install.sh --window 80000  # different compaction window (default 120000)
#   ./install.sh --uninstall     # remove everything, restore backups
#
# Idempotent: re-running replaces the managed entries and leaves foreign hooks
# alone. Backs up every file it touches to <file>.bak-short-context.

set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
CLAUDE_DIR="$HOME/.claude"
OPENCODE_DIR="$HOME/.config/opencode"
WINDOW="${SHORT_CONTEXT_WINDOW:-120000}"
DO_CLAUDE=1; DO_OPENCODE=1; UNINSTALL=0

while [ $# -gt 0 ]; do
  case "$1" in
    --claude) DO_OPENCODE=0 ;;
    --opencode) DO_CLAUDE=0 ;;
    --window) shift; WINDOW="${1:-120000}" ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown flag: $1" >&2; exit 2 ;;
  esac
  shift
done
case "$WINDOW" in ''|*[!0-9]*) echo "window must be an integer" >&2; exit 2 ;; esac

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing dependency: $1" >&2; exit 1; }; }
backup() { [ -f "$1" ] && [ ! -f "$1.bak-short-context" ] && cp -p "$1" "$1.bak-short-context"; return 0; }

# ---------------------------------------------------------------- uninstall
if [ "$UNINSTALL" -eq 1 ]; then
  need jq
  for f in "$CLAUDE_DIR/settings.json" "$OPENCODE_DIR/opencode.json"; do
    [ -f "$f.bak-short-context" ] && mv -f "$f.bak-short-context" "$f" && echo "restored $f"
  done
  rm -f "$CLAUDE_DIR/hooks"/sc-*.sh "$CLAUDE_DIR/hooks"/sc-*.js \
        "$CLAUDE_DIR/hooks/rules.md" "$CLAUDE_DIR/hooks/brief.md" \
        "$CLAUDE_DIR/agents/brief-writer.md" \
        "$OPENCODE_DIR/plugins/short-context.js"
  rm -rf "$CLAUDE_DIR/skills/short-context"
  rmdir "$CLAUDE_DIR/skills" 2>/dev/null || true
  echo "uninstalled"
  exit 0
fi

# ---------------------------------------------------------------- claude
if [ "$DO_CLAUDE" -eq 1 ]; then
  need jq
  mkdir -p "$CLAUDE_DIR/hooks" "$CLAUDE_DIR/skills/short-context" "$CLAUDE_DIR/agents"
  install -m 0755 "$REPO/claude/hooks/sc-session.sh"   "$CLAUDE_DIR/hooks/sc-session.sh"
  install -m 0755 "$REPO/claude/hooks/sc-precompact.sh" "$CLAUDE_DIR/hooks/sc-precompact.sh"
  install -m 0755 "$REPO/claude/hooks/sc-pressure.js"  "$CLAUDE_DIR/hooks/sc-pressure.js"
  install -m 0644 "$REPO/claude/agents/brief-writer.md" "$CLAUDE_DIR/agents/brief-writer.md"
  install -m 0644 "$REPO/lib/rules.md" "$CLAUDE_DIR/hooks/rules.md"
  install -m 0644 "$REPO/lib/brief.md" "$CLAUDE_DIR/hooks/brief.md"
  install -m 0644 "$REPO/skill/SKILL.md" "$CLAUDE_DIR/skills/short-context/SKILL.md"

  S="$CLAUDE_DIR/settings.json"
  [ -f "$S" ] || echo '{}' > "$S"
  backup "$S"
  jq --argjson w "$WINDOW" '
    def strip($re): map(select((.hooks // []) | map(.command // "") | any(test($re)) | not));
    .hooks = (.hooks // {})
    | .hooks.SessionStart = (((.hooks.SessionStart // []) | strip("sc-session\\.sh"))
        + [{matcher:"*", hooks:[{type:"command", command:"bash ~/.claude/hooks/sc-session.sh", timeout:10}]}])
    | .hooks.PreCompact = (((.hooks.PreCompact // []) | strip("sc-precompact\\.sh"))
        + [{matcher:"*", hooks:[{type:"command", command:"bash ~/.claude/hooks/sc-precompact.sh", timeout:10}]}])
    | .hooks.PostToolUse = (((.hooks.PostToolUse // []) | strip("sc-pressure\\.js"))
        + [{matcher:"Bash|Read|Grep|Glob|Edit|Write|MultiEdit|Task|Agent",
            hooks:[{type:"command", command:"node ~/.claude/hooks/sc-pressure.js", timeout:10}]}])
    | .modelSettings = ((.modelSettings // {}) as $ms
        | $ms + (["claude-opus-5-5","claude-sonnet-5-5","claude-fable-5-1","claude-sonnet-5-6"]
          | map({(.): (($ms[.] // {}) + {autoCompactWindow: $w})}) | add))
  ' "$S" > "$S.tmp" && mv "$S.tmp" "$S"
  jq -e . "$S" >/dev/null
  echo "claude: hooks installed, autoCompactWindow=${WINDOW} (backup: $S.bak-short-context)"
fi

# ---------------------------------------------------------------- opencode
if [ "$DO_OPENCODE" -eq 1 ]; then
  need jq
  mkdir -p "$OPENCODE_DIR/plugins"
  install -m 0644 "$REPO/opencode/plugin/short-context.js" "$OPENCODE_DIR/plugins/short-context.js"

  O="$OPENCODE_DIR/opencode.json"
  [ -f "$O" ] || echo '{}' > "$O"
  backup "$O"
  jq --argjson w "$WINDOW" '
    .compaction = ((.compaction // {})
      + {auto:true, prune:true, tail_turns:1, preserve_recent_tokens:4000, reserved:8000})
    | .tool_output = ((.tool_output // {}) + {max_lines:250, max_bytes:12000})
    | .provider = (.provider // {})
    | .provider |= with_entries(.value.models |= with_entries(
        .value as $m
        | .value.limit = (($m.limit // {})
            + {output: ($m.limit.output // 8000),
               context: ([($m.limit.context // $w), $w] | min)})))
  ' "$O" > "$O.tmp" && mv "$O.tmp" "$O"
  jq -e . "$O" >/dev/null
  echo "opencode: plugin installed, context limits capped at ${WINDOW} (backup: $O.bak-short-context)"
fi

cat <<EOF

Done. Start a new session — the rules load at every session start.

Window: ${WINDOW} tokens. Tighten for cost (--window 60000), widen if a task
needs headroom. Uninstall: ./install.sh --uninstall

Per-repo opt-in brief: agents write .context/BRIEF.md; add .context/ to
.gitignore if you do not want the brief committed.
EOF