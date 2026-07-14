#!/usr/bin/env bash
set -euo pipefail

FFMPEG="${QFT_FFMPEG_BIN:-}"
FFPROBE="${QFT_FFPROBE_BIN:-}"

die() {
  echo "video-tools: $*" >&2
  exit 1
}

require_runtime() {
  [[ -n "$FFMPEG" && -x "$FFMPEG" ]] || die "embedded ffmpeg is missing or not executable: ${FFMPEG:-unset QFT_FFMPEG_BIN}"
  [[ -n "$FFPROBE" && -x "$FFPROBE" ]] || die "embedded ffprobe is missing or not executable: ${FFPROBE:-unset QFT_FFPROBE_BIN}"
}

usage() {
  cat >&2 <<'EOF'
Usage:
  video-tools.sh info <input>
  video-tools.sh convert <input> <output.mp4|output.mov|output.webm>
  video-tools.sh frame <input> <timestamp> <output.jpg>
  video-tools.sh frames <input> <output_dir> [interval_seconds]
  video-tools.sh gif <input> <output.gif> [fps] [width]
  video-tools.sh keyframes <input> <output_dir> [max_frames]
EOF
  exit 2
}

ext_lower() {
  local name="$1"
  local ext="${name##*.}"
  printf '%s' "${ext,,}"
}

require_input() {
  [[ -f "$1" ]] || die "input file not found: $1"
}

cmd="${1:-}"
[[ -n "$cmd" ]] || usage
shift || true
require_runtime

case "$cmd" in
  info)
    [[ $# -eq 1 ]] || usage
    require_input "$1"
    "$FFPROBE" -hide_banner -v error -print_format json -show_format -show_streams "$1"
    ;;
  convert)
    [[ $# -eq 2 ]] || usage
    input="$1"
    output="$2"
    require_input "$input"
    mkdir -p "$(dirname "$output")"
    case "$(ext_lower "$output")" in
      mp4)
        "$FFMPEG" -hide_banner -y -i "$input" -map 0:v:0 -map 0:a? -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart "$output"
        ;;
      mov)
        "$FFMPEG" -hide_banner -y -i "$input" -map 0:v:0 -map 0:a? -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -c:a aac -b:a 160k "$output"
        ;;
      webm)
        "$FFMPEG" -hide_banner -y -i "$input" -map 0:v:0 -map 0:a? -c:v libvpx-vp9 -crf 32 -b:v 0 -c:a libopus -b:a 128k "$output"
        ;;
      *)
        die "unsupported output extension: $output"
        ;;
    esac
    ;;
  frame)
    [[ $# -eq 3 ]] || usage
    input="$1"
    timestamp="$2"
    output="$3"
    require_input "$input"
    mkdir -p "$(dirname "$output")"
    "$FFMPEG" -hide_banner -y -ss "$timestamp" -i "$input" -frames:v 1 -q:v 2 "$output"
    ;;
  frames)
    [[ $# -ge 2 && $# -le 3 ]] || usage
    input="$1"
    output_dir="$2"
    interval="${3:-5}"
    require_input "$input"
    mkdir -p "$output_dir"
    "$FFMPEG" -hide_banner -y -i "$input" -vf "fps=1/${interval}" -q:v 2 "$output_dir/frame_%04d.jpg"
    ;;
  gif)
    [[ $# -ge 2 && $# -le 4 ]] || usage
    input="$1"
    output="$2"
    fps="${3:-12}"
    width="${4:-720}"
    require_input "$input"
    mkdir -p "$(dirname "$output")"
    palette="$(mktemp "${TMPDIR:-/tmp}/qft-video-palette.XXXXXX.png")"
    trap 'rm -f "$palette"' EXIT
    filters="fps=${fps},scale=${width}:-1:flags=lanczos"
    "$FFMPEG" -hide_banner -y -i "$input" -vf "${filters},palettegen" "$palette"
    "$FFMPEG" -hide_banner -y -i "$input" -i "$palette" -lavfi "${filters} [x]; [x][1:v] paletteuse" "$output"
    ;;
  keyframes)
    [[ $# -ge 2 && $# -le 3 ]] || usage
    input="$1"
    output_dir="$2"
    max_frames="${3:-8}"
    require_input "$input"
    mkdir -p "$output_dir"
    "$FFMPEG" -hide_banner -y -i "$input" -vf "select='gt(scene,0.35)',scale=1280:-1" -vsync vfr -frames:v "$max_frames" -q:v 2 "$output_dir/keyframe_%04d.jpg"
    count="$(find "$output_dir" -maxdepth 1 -name 'keyframe_*.jpg' | wc -l | tr -d ' ')"
    if [[ "${count:-0}" -lt 2 ]]; then
      rm -f "$output_dir"/keyframe_*.jpg
      "$FFMPEG" -hide_banner -y -i "$input" -vf "fps=1/10,scale=1280:-1" -frames:v "$max_frames" -q:v 2 "$output_dir/keyframe_%04d.jpg"
    fi
    ;;
  *)
    usage
    ;;
esac
