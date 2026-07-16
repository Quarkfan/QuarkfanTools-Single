#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="$ROOT_DIR/runtime/browser-use/arm64"
CACHE_DIR="${QFT_BROWSER_USE_CACHE_DIR:-/private/tmp/qft-browser-use-runtime-cache}"
PYTHON_URL="${QFT_BROWSER_USE_PYTHON_URL:-https://github.com/astral-sh/python-build-standalone/releases/download/20260623/cpython-3.12.13%2B20260623-aarch64-apple-darwin-install_only.tar.gz}"
PYTHON_ARCHIVE="$CACHE_DIR/$(basename "${PYTHON_URL//%2B/+}")"
PYTHON_EXTRACT="$CACHE_DIR/python-extract"
PYTHON_ROOT="$PYTHON_EXTRACT/python"
RUNNER_SOURCE="$ROOT_DIR/scripts/qft-browser-use-runner.py"

mkdir -p "$CACHE_DIR" "$TARGET_DIR"

if [[ ! -f "$PYTHON_ARCHIVE" ]]; then
  echo "Downloading standalone Python runtime: $PYTHON_URL"
  curl -L --fail --retry 3 --connect-timeout 30 --output "$PYTHON_ARCHIVE" "$PYTHON_URL"
fi

rm -rf "$PYTHON_EXTRACT"
mkdir -p "$PYTHON_EXTRACT"
tar -xzf "$PYTHON_ARCHIVE" -C "$PYTHON_EXTRACT"

if [[ ! -x "$PYTHON_ROOT/bin/python3" ]]; then
  echo "standalone Python archive layout is not recognized: $PYTHON_ARCHIVE" >&2
  exit 1
fi

mkdir -p "$TARGET_DIR/bin"
rm -rf "$TARGET_DIR/install" "$TARGET_DIR/bin" "$TARGET_DIR/lib" "$TARGET_DIR/include" "$TARGET_DIR/share"
mkdir -p "$TARGET_DIR"
cp -R "$PYTHON_ROOT/." "$TARGET_DIR/"

ln -sf python3 "$TARGET_DIR/bin/python"
cp "$RUNNER_SOURCE" "$TARGET_DIR/qft-browser-use-runner.py"
chmod 755 "$TARGET_DIR/qft-browser-use-runner.py"

"$TARGET_DIR/bin/python" -m pip install --upgrade pip
"$TARGET_DIR/bin/python" -m pip install --upgrade browser-use==0.13.4
"$TARGET_DIR/bin/python" - <<'PY'
import sys
import types
appkit = types.ModuleType("AppKit")
appkit.NSScreen = type("NSScreen", (), {"mainScreen": staticmethod(lambda: (_ for _ in ()).throw(RuntimeError("display disabled")))})
sys.modules["AppKit"] = appkit
screeninfo = types.ModuleType("screeninfo")
screeninfo.get_monitors = lambda: (_ for _ in ()).throw(RuntimeError("display disabled"))
sys.modules["screeninfo"] = screeninfo
import browser_use
from browser_use import Agent, ChatAnthropic, ChatOpenAI
import mcp
print("browser-use runtime ok", getattr(browser_use, "__version__", "unknown"), Agent.__name__, ChatAnthropic.__name__, ChatOpenAI.__name__)
print("mcp import ok")
PY

echo "browser-use runtime installed at $TARGET_DIR"
