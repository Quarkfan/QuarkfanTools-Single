#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="$ROOT_DIR/runtime/browser-use/arm64"
RUNNER_SOURCE="$ROOT_DIR/scripts/qft-browser-use-runner.py"
RUNNER_TARGET="$TARGET_DIR/qft-browser-use-runner.py"

mkdir -p "$TARGET_DIR"
cp "$RUNNER_SOURCE" "$RUNNER_TARGET"
chmod 755 "$RUNNER_TARGET"

if [[ -x "$TARGET_DIR/bin/python" ]]; then
  "$TARGET_DIR/bin/python" --version
  "$TARGET_DIR/bin/python" - <<'PY'
import sys
try:
	import browser_use
	from browser_use import ChatAnthropic, ChatOpenAI
	import mcp
except Exception as exc:
	print(f"browser-use embedded Python runtime is incomplete: {exc}", file=sys.stderr)
	sys.exit(1)
print("browser-use embedded Python runtime ok")
PY
else
  echo "browser-use embedded Python runtime not found at $TARGET_DIR/bin/python."
  echo "Run scripts/install-arm64-browser-use-runtime.sh before packaging a release build."
  exit 1
fi
