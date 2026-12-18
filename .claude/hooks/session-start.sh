#!/bin/bash
# Enable repository git hooks (.githooks/pre-commit) at the start of every session.
set -euo pipefail
repo_dir="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"
if [ -d "$repo_dir/.githooks" ]; then
  git -C "$repo_dir" config --local core.hooksPath .githooks || true
fi
