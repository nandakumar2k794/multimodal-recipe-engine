"""FFmpeg/ffprobe helpers. Binaries are located through FFMPEG_PATH / FFPROBE_PATH (default: on PATH)."""
from __future__ import annotations

import json
import logging
import os
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import List

from common.errors import AppError

logger = logging.getLogger(__name__)

AUDIO_SAMPLE_RATE = 16000
FRAME_MAX_WIDTH = 768
_TIMEOUT_SECONDS = 120


def _ffmpeg() -> str:
    return os.environ.get("FFMPEG_PATH", "ffmpeg")


def _ffprobe() -> str:
    return os.environ.get("FFPROBE_PATH", "ffprobe")


def _run(cmd: List[str]) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=_TIMEOUT_SECONDS, check=False)
    except FileNotFoundError as exc:
        raise AppError("MEDIA_TOOL_MISSING", f"Media tool not found: {cmd[0]}", 500) from exc
    except subprocess.TimeoutExpired as exc:
        raise AppError("MEDIA_TIMEOUT", "Media processing timed out", 500) from exc


@dataclass(frozen=True)
class MediaInfo:
    duration_sec: float
    has_video: bool
    has_audio: bool


def probe(path: Path) -> MediaInfo:
    result = _run([_ffprobe(), "-v", "error", "-show_entries", "format=duration:stream=codec_type",
                   "-of", "json", str(path)])
    if result.returncode != 0:
        logger.warning("ffprobe failed: %s", result.stderr[-500:])
        raise AppError("INVALID_VIDEO", "The file could not be read as a video", 400)
    data = json.loads(result.stdout or "{}")
    kinds = {s.get("codec_type") for s in data.get("streams", [])}
    try:
        duration = float(data.get("format", {}).get("duration"))
    except (TypeError, ValueError):
        raise AppError("INVALID_VIDEO", "The video has no readable duration", 400)
    return MediaInfo(duration_sec=duration, has_video="video" in kinds, has_audio="audio" in kinds)


def frame_timestamps(duration_sec: float, count: int) -> List[float]:
    """Midpoints of `count` equal slices of the video. Short videos get at most one frame per second."""
    if duration_sec <= 0 or count <= 0:
        return []
    n = max(1, min(count, int(duration_sec)))
    step = duration_sec / n
    return [round(step * (i + 0.5), 2) for i in range(n)]


def frame_count_for(duration_sec: float, min_frames: int, max_frames: int, interval_sec: float) -> int:
    """Scale the number of frames with video length: about one per `interval_sec`, within [min, max]."""
    if duration_sec <= 0:
        return 0
    wanted = int(-(-duration_sec // max(interval_sec, 1.0)))  # ceil
    return max(min_frames, min(max_frames, wanted))


def extract_audio(video: Path, out_wav: Path) -> None:
    """Mono 16 kHz PCM WAV, the format Amazon Transcribe handles best for speech."""
    result = _run([_ffmpeg(), "-y", "-v", "error", "-i", str(video), "-vn", "-ac", "1",
                   "-ar", str(AUDIO_SAMPLE_RATE), "-c:a", "pcm_s16le", str(out_wav)])
    if result.returncode != 0 or not out_wav.exists() or out_wav.stat().st_size == 0:
        logger.error("Audio extraction failed: %s", result.stderr[-500:])
        raise AppError("AUDIO_EXTRACTION_FAILED", "Could not extract audio from the video", 422)


def extract_frames(video: Path, timestamps: List[float], out_dir: Path) -> List[Path]:
    """One JPEG per timestamp, downscaled to FRAME_MAX_WIDTH to keep model input small."""
    out_dir.mkdir(parents=True, exist_ok=True)
    paths: List[Path] = []
    for i, ts in enumerate(timestamps):
        out = out_dir / f"frame_{i:03d}.jpg"
        result = _run([_ffmpeg(), "-y", "-v", "error", "-ss", str(ts), "-i", str(video), "-frames:v", "1",
                       "-vf", f"scale='min({FRAME_MAX_WIDTH},iw)':-2", "-q:v", "4", str(out)])
        if result.returncode != 0 or not out.exists() or out.stat().st_size == 0:
            logger.error("Frame %d at %.2fs failed: %s", i, ts, result.stderr[-300:])
            raise AppError("FRAME_EXTRACTION_FAILED", f"Could not extract a frame at {ts}s", 422)
        paths.append(out)
    return paths
