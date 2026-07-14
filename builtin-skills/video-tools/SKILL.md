---
name: video-tools
description: Convert video formats, extract frames, create GIFs, inspect video metadata, and summarize video content with multimodal keyframe analysis. Use for MP4, MOV, WebM, codec, resolution, duration, bitrate, frame extraction, and video-to-GIF requests.
---

# Video Tools

Use this Skill for local video processing in the current session workspace. Preserve the original video unless the user explicitly asks to replace it.

QuarkfanTools packages arm64 `ffmpeg` and `ffprobe` for macOS. Prefer these environment variables and do not ask the user to install command-line tools:

- `QFT_FFMPEG_BIN`
- `QFT_FFPROBE_BIN`
- `QFT_FFMPEG_RUNTIME_DIR`

If either binary is missing or not executable, report that the current package is missing the embedded video runtime and ask the operator to rebuild the app with `npm run pack:prepare` after providing the ffmpeg runtime. Do not silently fall back to a user-installed `ffmpeg` unless the user explicitly asks for that diagnostic workaround.

## Helper

This Skill includes `tools/video-tools.sh`. Run it with `bash` and absolute or workspace-relative paths:

```bash
bash /path/to/video-tools/tools/video-tools.sh info input.mp4
bash /path/to/video-tools/tools/video-tools.sh convert input.mov output.mp4
bash /path/to/video-tools/tools/video-tools.sh frames input.mp4 frames 5
bash /path/to/video-tools/tools/video-tools.sh frame input.mp4 00:01:23.500 frame.jpg
bash /path/to/video-tools/tools/video-tools.sh gif input.mp4 output.gif 12 720
bash /path/to/video-tools/tools/video-tools.sh keyframes input.mp4 keyframes 8
```

Keep outputs inside the current session workspace unless the user asks for another path.

## Capabilities

### Video information

Use `info` first when the user asks about encoding, resolution, duration, frame rate, streams, bitrate, or file suitability. Read the JSON and summarize:

- container format
- video codec, pixel format, width, height, frame rate, duration, bitrate
- audio codec, channels, sample rate, bitrate
- file size and any unusual stream metadata

### Format conversion

Use `convert input output` for MP4, MOV, and WebM. Choose the output format from the file extension:

- `.mp4`: H.264 video, AAC audio, `yuv420p`, web-friendly faststart
- `.mov`: H.264 video, AAC audio, `yuv420p`
- `.webm`: VP9 video, Opus audio

After conversion, run `info` on the output and report the new codec, resolution, duration, and file size.

### Frame extraction

- Use `frame input time output.jpg` for a specific timestamp.
- Use `frames input output_dir interval_seconds` for periodic frames.
- Use `keyframes input output_dir max_frames` when the user asks for a summary or representative frames.

Prefer JPG for inspection frames. Keep filenames stable and readable.

### Video to GIF

Use `gif input output.gif fps width`. Default to 12 fps and width 720 unless the user specifies otherwise. Use a palette workflow to avoid low-quality GIFs. If the GIF is too large, lower fps or width and explain the tradeoff.

### Content summary

For video content summary:

1. Run `info`.
2. Extract representative frames with `keyframes`, falling back to periodic frames if scene detection returns too few images.
3. Inspect the extracted images with multimodal vision. If the runtime prompt says multimodal vision is disabled, state that only metadata and filenames can be summarized.
4. Summarize visible scenes, text, people/objects if relevant, timeline changes, and uncertainty. Do not invent audio transcription unless an audio transcription tool is explicitly available and used.

## Safety and limits

- Do not overwrite originals unless explicitly requested.
- Do not process files outside the workspace except explicit user-provided paths.
- Avoid huge outputs by default. For GIFs and frame extraction, choose bounded fps, width, or frame count.
- If a command fails, include the ffmpeg/ffprobe error summary and the exact operation attempted.
