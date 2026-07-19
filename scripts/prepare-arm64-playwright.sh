#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="$ROOT_DIR/runtime/playwright/arm64"

CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [[ ! -x "$CHROME" ]]; then
  CHROME="$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
fi

if [[ ! -x "$CHROME" ]]; then
  echo "Google Chrome not found. Browser Agent and Playwright MCP now rely on the user's installed Chrome." >&2
  echo "Install Google Chrome, then rerun npm run pack:mac." >&2
  exit 1
fi

if [[ -d "$TARGET_DIR" ]]; then
  echo "Removing embedded Playwright browser runtime: $TARGET_DIR"
  rm -rf "$TARGET_DIR"
fi

file "$CHROME"
"$CHROME" --version
