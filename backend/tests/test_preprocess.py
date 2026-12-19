import shutil
import subprocess
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from common import media
from common.errors import AppError, NotFoundError
from common.storage import MediaStorage, upload_key
from common.store import VideoStore
from functions.preprocess.app import Deps, process

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def _make(path: Path, seconds: int, audio: bool = True) -> Path:
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size=1280x720:rate=10:duration={seconds}"]
    if audio:
        cmd += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}"]
    cmd += ["-pix_fmt", "yuv420p", str(path)]
    subprocess.run(cmd, check=True)
    return path


@pytest.fixture(scope="module")
def clips(tmp_path_factory):
    d = tmp_path_factory.mktemp("clips")
    return {
        "ok": _make(d / "ok.mp4", 20),
        "silent": _make(d / "silent.mp4", 5, audio=False),
        "long": _make(d / "long.mp4", 30),
    }


# ---- pure helpers ----------------------------------------------------------
def test_frame_timestamps():
    ts = media.frame_timestamps(120, 12)
    assert len(ts) == 12 and ts[0] == 5.0 and ts[-1] == 115.0 and ts == sorted(ts)
    assert media.frame_timestamps(3.4, 12) == [0.57, 1.7, 2.83]  # at most one frame per whole second
    assert media.frame_timestamps(0.5, 12) == [0.25]
    assert media.frame_timestamps(0, 12) == [] and media.frame_timestamps(10, 0) == []


def test_probe_and_extract(clips, tmp_path):
    info = media.probe(clips["ok"])
    assert info.has_video and info.has_audio and 19.5 < info.duration_sec < 20.5
    assert not media.probe(clips["silent"]).has_audio

    wav = tmp_path / "a.wav"
    media.extract_audio(clips["ok"], wav)
    out = media.probe(wav)
    assert out.has_audio and not out.has_video
    rate = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", str(wav)],
                          capture_output=True, text=True).stdout.strip()
    assert rate == "16000,1"

    frames = media.extract_frames(clips["ok"], [2.0, 10.0], tmp_path / "f")
    assert len(frames) == 2 and all(f.stat().st_size > 1000 for f in frames)
    width = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", str(frames[0])],
                           capture_output=True, text=True).stdout.strip()
    assert width == "768"  # downscaled from 1280


def test_probe_rejects_garbage(tmp_path):
    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"not a video at all")
    with pytest.raises(AppError) as exc:
        media.probe(bad)
    assert exc.value.code == "INVALID_VIDEO"


# ---- full step against mocked AWS -------------------------------------------
@pytest.fixture
def deps(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        table = boto3.resource("dynamodb", region_name="us-east-1").create_table(
            TableName="t", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "PK", "AttributeType": "S"}, {"AttributeName": "SK", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "PK", "KeyType": "HASH"}, {"AttributeName": "SK", "KeyType": "RANGE"}],
        )
        boto3.client("s3", region_name="us-east-1").create_bucket(Bucket="test-bucket")
        yield Deps(VideoStore(table), MediaStorage("test-bucket", region="us-east-1"),
                   frame_count=6, max_video_seconds=25, max_upload_bytes=50 * 1024 * 1024)


def _upload(deps, clip: Path, vid="a" * 32):
    deps.store.create_video("hi", "en", lambda v: upload_key(v, "video/mp4"), "x.mp4", "video/mp4", video_id=vid)
    deps.storage.put_bytes(upload_key(vid, "video/mp4"), clip.read_bytes(), "video/mp4")
    return vid


def test_process_happy_path(deps, clips):
    vid = _upload(deps, clips["ok"])
    out = process({"videoId": vid}, deps)
    assert out["frameCount"] == 6 and out["audioKey"] == f"audio/{vid}/audio.wav"
    meta = deps.store.get_meta(vid)
    assert meta["status"] == "PREPROCESSING" and 19.5 < meta["durationSec"] < 20.5
    frames = deps.store.get_frames(vid)["frames"]
    assert [f["index"] for f in frames] == list(range(6)) and frames[0]["timestamp"] < frames[-1]["timestamp"]
    assert deps.storage.head(frames[0]["s3Key"])["ContentLength"] > 1000
    assert deps.storage.head(out["audioKey"])["ContentLength"] > 10000


@pytest.mark.parametrize("clip,code", [("long", "VIDEO_TOO_LONG"), ("silent", "NO_AUDIO_TRACK")])
def test_process_rejects(deps, clips, clip, code):
    vid = _upload(deps, clips[clip])
    with pytest.raises(AppError) as exc:
        process({"videoId": vid}, deps)
    assert exc.value.code == code
    assert deps.store.get_frames(vid) is None  # nothing stored for a rejected video


def test_process_missing_upload_and_video(deps):
    vid = "b" * 32
    deps.store.create_video("hi", "en", lambda v: upload_key(v, "video/mp4"), "x.mp4", "video/mp4", video_id=vid)
    with pytest.raises(AppError) as exc:
        process({"videoId": vid}, deps)
    assert exc.value.code == "UPLOAD_MISSING"
    with pytest.raises(NotFoundError):
        process({"videoId": "c" * 32}, deps)


def test_process_oversized_upload(deps, clips):
    deps.max_upload_bytes = 1000
    vid = _upload(deps, clips["ok"])
    with pytest.raises(AppError) as exc:
        process({"videoId": vid}, deps)
    assert exc.value.code == "FILE_TOO_LARGE"


# ---- longer videos ---------------------------------------------------------------
def test_frame_count_for_scales_with_duration():
    f = media.frame_count_for
    assert f(60, 12, 40, 15) == 12      # short video: the minimum applies
    assert f(300, 12, 40, 15) == 20     # 5 minutes: about one per 15 s
    assert f(600, 12, 40, 15) == 40     # 10 minutes
    assert f(1800, 12, 40, 15) == 40    # capped
    assert f(0, 12, 40, 15) == 0


def test_longer_video_gets_more_frames(deps, tmp_path):
    clip = _make(tmp_path / "long.mp4", 60)
    deps.max_video_seconds = 120
    deps.frame_count, deps.max_frames, deps.frame_interval_sec = 2, 10, 10
    vid = _upload(deps, clip)
    out = process({"videoId": vid}, deps)
    assert out["frameCount"] == 6 and 59 < out["durationSec"] < 61
    stamps = [f["timestamp"] for f in deps.store.get_frames(vid)["frames"]]
    assert stamps == sorted(stamps) and stamps[0] == 5.0 and stamps[-1] == 55.0  # evenly spread over the whole video
