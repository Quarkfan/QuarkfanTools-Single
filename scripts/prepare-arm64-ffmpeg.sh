#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/runtime/ffmpeg/arm64/bin"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/quarkfantools-ffmpeg.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

copy_pair() {
  local source_dir="$1"
  [[ -x "$source_dir/ffmpeg" ]] || return 1
  [[ -x "$source_dir/ffprobe" ]] || return 1
  rm -rf "$DEST"
  mkdir -p "$DEST"
  cp "$source_dir/ffmpeg" "$DEST/ffmpeg"
  cp "$source_dir/ffprobe" "$DEST/ffprobe"
  chmod 755 "$DEST/ffmpeg" "$DEST/ffprobe"
}

extract_archive() {
  local archive="$1"
  local extract_dir="$WORK/archive"
  mkdir -p "$extract_dir"
  case "$archive" in
    *.zip)
      ditto -x -k "$archive" "$extract_dir"
      ;;
    *.tar.gz|*.tgz)
      tar -xzf "$archive" -C "$extract_dir"
      ;;
    *.tar.xz)
      tar -xJf "$archive" -C "$extract_dir"
      ;;
    *)
      echo "Unsupported ffmpeg archive: $archive" >&2
      return 1
      ;;
  esac
  local ffmpeg_path ffprobe_path pair_dir
  ffmpeg_path="$(find "$extract_dir" -type f -name ffmpeg -perm -111 | head -1)"
  ffprobe_path="$(find "$extract_dir" -type f -name ffprobe -perm -111 | head -1)"
  [[ -n "$ffmpeg_path" && -n "$ffprobe_path" ]] || return 1
  pair_dir="$WORK/pair"
  mkdir -p "$pair_dir"
  cp "$ffmpeg_path" "$pair_dir/ffmpeg"
  cp "$ffprobe_path" "$pair_dir/ffprobe"
  chmod 755 "$pair_dir/ffmpeg" "$pair_dir/ffprobe"
  copy_pair "$pair_dir"
}

download_archive() {
  local url="$1"
  local archive="$WORK/ffmpeg-runtime"
  curl -L --fail --retry 3 --connect-timeout 20 --max-time 300 "$url" -o "$archive"
  extract_archive "$archive"
}

validate_arm64() {
  local bin="$1"
  local info
  info="$(file "$bin")"
  echo "$info"
  if command -v lipo >/dev/null 2>&1; then
    lipo -archs "$bin" | grep -Eq '(^| )arm64( |$)' || {
      echo "$bin is not arm64 or universal with arm64" >&2
      exit 1
    }
  else
    echo "$info" | grep -Eq 'arm64|universal' || {
      echo "$bin does not look like an arm64/universal Mach-O binary" >&2
      exit 1
    }
  fi
}

if [[ -n "${QFT_FFMPEG_SOURCE_DIR:-}" ]]; then
  copy_pair "$QFT_FFMPEG_SOURCE_DIR" || {
    echo "QFT_FFMPEG_SOURCE_DIR must contain executable ffmpeg and ffprobe" >&2
    exit 1
  }
elif [[ -n "${QFT_FFMPEG_ARCHIVE:-}" ]]; then
  extract_archive "$QFT_FFMPEG_ARCHIVE"
elif [[ -n "${QFT_FFMPEG_ARCHIVE_URL:-}" ]]; then
  download_archive "$QFT_FFMPEG_ARCHIVE_URL"
elif [[ -x "$DEST/ffmpeg" && -x "$DEST/ffprobe" ]]; then
  echo "Using existing ffmpeg runtime at $DEST"
else
  cat >&2 <<EOF
Missing embedded arm64 ffmpeg runtime.

Provide one of:
  QFT_FFMPEG_SOURCE_DIR=/path/to/bin-with-ffmpeg-and-ffprobe
  QFT_FFMPEG_ARCHIVE=/path/to/archive.zip
  QFT_FFMPEG_ARCHIVE_URL=https://example.com/ffmpeg-runtime.zip

The source must contain macOS arm64 or universal ffmpeg and ffprobe binaries.
EOF
  exit 1
fi

validate_arm64 "$DEST/ffmpeg"
validate_arm64 "$DEST/ffprobe"
"$DEST/ffmpeg" -hide_banner -version | head -1
"$DEST/ffprobe" -hide_banner -version | head -1
