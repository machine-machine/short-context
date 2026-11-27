#!/usr/bin/env bash
# Bootstrap from anywhere:  curl -sSL https://raw.githubusercontent.com/machine-machine/short-context/main/bootstrap.sh | bash
# Pass installer flags through:  ... | bash -s -- --claude --window 80000
set -euo pipefail

DEST="${SHORT_CONTEXT_DIR:-$HOME/.cache/short-context}"
REPO="https://github.com/machine-machine/short-context.git"
mkdir -p "$(dirname "$DEST")"

if [ -d "$DEST/.git" ]; then
  git -C "$DEST" pull --ff-only --quiet
else
  git clone --depth 1 --quiet "$REPO" "$DEST"
fi

exec bash "$DEST/install.sh" "$@"