from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.media_pipeline import (
    ProgressCallback,
    build_filmstrip_command,
    build_nvenc_render_command,
    build_proxy_command,
    compute_whisper_progress_pct,
    decode_pcm_float32_from_bytes,
    detect_vfr_from_rates,
    extract_waveform_peaks_from_pcm,
    format_mm_ss,
    parse_ffmpeg_progress_fraction,
    parse_silencedetect_stderr,
    render_hook_card_png,
    smooth_face_centers,
    track_face_centers_in_frames,
)
from app.security import is_allowed_loopback_origin, resolve_safe_path, validate_youtube_url
from app.sfx_generator import ensure_starter_sfx_pack


def test_security_guards(tmp_path: Path) -> None:
    child = resolve_safe_path(tmp_path, "clips/sample.mp4")
    assert str(child).startswith(str(tmp_path.resolve()))
    assert resolve_safe_path(tmp_path, ".") == tmp_path.resolve()

    with pytest.raises(ValueError, match="Null byte"):
        resolve_safe_path(tmp_path, "bad\x00.mp4")

    with pytest.raises(ValueError, match="Path traversal"):
        resolve_safe_path(tmp_path, "../../Windows/System32/cmd.exe")

    assert is_allowed_loopback_origin("http://localhost:3000") is True
    assert is_allowed_loopback_origin("http://127.0.0.1:3000") is True
    assert is_allowed_loopback_origin("https://evil.example") is False
    assert is_allowed_loopback_origin(None) is False

    assert (
        validate_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    )
    assert validate_youtube_url("https://youtu.be/dQw4w9WgXcQ") == "https://youtu.be/dQw4w9WgXcQ"
    assert (
        validate_youtube_url("https://youtube.com/shorts/abc123XYZ_-")
        == "https://youtube.com/shorts/abc123XYZ_-"
    )

    with pytest.raises(ValueError, match="HTTPS"):
        validate_youtube_url("http://www.youtube.com/watch?v=dQw4w9WgXcQ")
    with pytest.raises(ValueError, match="host"):
        validate_youtube_url("https://evil.com/watch?v=dQw4w9WgXcQ")
    with pytest.raises(ValueError, match="identifier"):
        validate_youtube_url("https://www.youtube.com/watch?v=bad;id")
    with pytest.raises(ValueError, match="identifier"):
        validate_youtube_url("https://youtu.be/bad;id")
    with pytest.raises(ValueError, match="identifier"):
        validate_youtube_url("https://youtube.com/shorts/bad;id")


def test_sfx_pack_synthesis_and_idempotence(tmp_path: Path) -> None:
    created = ensure_starter_sfx_pack(tmp_path)
    assert len(created) == 6
    for wav_path in created:
        assert wav_path.exists()
        assert wav_path.stat().st_size > 200

    # Calling a second time reuses existing files cleanly
    second = ensure_starter_sfx_pack(tmp_path)
    assert len(second) == 6


def test_vfr_waveform_silence_and_hook_card(tmp_path: Path) -> None:
    assert detect_vfr_from_rates("30/1", "30/1") is False
    assert detect_vfr_from_rates("30000/1001", "2997/100") is False
    assert detect_vfr_from_rates("60/1", "47/1") is True
    assert detect_vfr_from_rates("0/0", "30/1") is False

    samples = np.array([0, 16384, -32767, 8192, -4096, 32767], dtype=np.int16).tobytes()
    peaks = extract_waveform_peaks_from_pcm(samples, bucket_count=3)
    assert len(peaks) == 3
    assert all(0.0 <= p <= 1.0 for p in peaks)
    assert extract_waveform_peaks_from_pcm(b"", bucket_count=4) == [0.0, 0.0, 0.0, 0.0]

    f32_raw = np.array([0.25, -0.5, 0.75], dtype=np.float32).tobytes()
    decoded_f32 = decode_pcm_float32_from_bytes(f32_raw)
    assert decoded_f32.dtype == np.float32
    assert len(decoded_f32) == 3
    assert len(decode_pcm_float32_from_bytes(b"")) == 0

    assert parse_ffmpeg_progress_fraction("out_time_us=5000000", 10_000_000) == 0.5
    assert parse_ffmpeg_progress_fraction("frame=10", 10_000_000) is None
    assert parse_ffmpeg_progress_fraction("out_time_us=100", 0) is None
    assert compute_whisper_progress_pct(150.0, 300.0) == 69
    assert compute_whisper_progress_pct(10.0, 0.0) == 68
    assert format_mm_ss(125.0) == "2:05"

    proxy_nv = build_proxy_command(tmp_path / "in.mp4", tmp_path / "p.mp4", use_nvenc=True)
    assert "-pix_fmt" in proxy_nv and "yuv420p" in proxy_nv and "h264_nvenc" in proxy_nv
    proxy_cpu = build_proxy_command(tmp_path / "in.mp4", tmp_path / "p.mp4", use_nvenc=False)
    assert "libx264" in proxy_cpu
    strip_cmd = build_filmstrip_command(tmp_path / "in.mp4", tmp_path / "strip.webp", 60.0)
    assert any("tile=16x1" in arg for arg in strip_cmd)

    stderr_text = """
    [silencedetect @ 000] silence_start: 1.250
    [silencedetect @ 000] silence_end: 2.100 | silence_duration: 0.850
    [silencedetect @ 000] silence_start: 4.000
    [silencedetect @ 000] silence_end: 4.620 | silence_duration: 0.620
    """
    silences = parse_silencedetect_stderr(stderr_text)
    assert silences == [
        {"startMs": 1250, "endMs": 2100},
        {"startMs": 4000, "endMs": 4620},
    ]

    png_out = tmp_path / "hook.png"
    render_hook_card_png(png_out, "$5,000 SAVED IN 30 DAYS", "Zero subscriptions")
    assert png_out.exists()
    assert png_out.stat().st_size > 500


def test_face_tracking_and_nvenc_command_builder(tmp_path: Path) -> None:
    smoothed = smooth_face_centers(
        [
            {"atMs": 0, "xCenterNorm": 0.2},
            {"atMs": 500, "xCenterNorm": 0.8},
            {"atMs": 1000, "xCenterNorm": 0.5},
        ],
        window=2,
    )
    assert len(smoothed) == 3
    assert 0.15 <= smoothed[1]["xCenterNorm"] <= 0.85
    assert smooth_face_centers([], window=3) == [{"atMs": 0, "xCenterNorm": 0.5}]

    blank_frame = np.zeros((360, 640, 3), dtype=np.uint8)
    tracked = track_face_centers_in_frames(
        [(0, blank_frame), (500, blank_frame)], detector=lambda _f: [(280, 100, 80, 80)]
    )
    assert len(tracked) == 2
    assert 0.45 <= tracked[0]["xCenterNorm"] <= 0.55

    fallback_tracked = track_face_centers_in_frames([(0, blank_frame)], detector=lambda _f: [])
    assert fallback_tracked == [{"atMs": 0, "xCenterNorm": 0.5}]

    ass_file = tmp_path / "captions.ass"
    ass_file.write_text("[Script Info]\n", encoding="utf-8")
    hook_png = tmp_path / "hook.png"
    render_hook_card_png(hook_png, "HOOK", "SUB")

    cmd_916 = build_nvenc_render_command(
        source_path=tmp_path / "in.mp4",
        output_path=tmp_path / "out.mp4",
        segments=[
            {"startMs": 0, "endMs": 4000, "keep": True},
            {"startMs": 4000, "endMs": 5000, "keep": False},
        ],
        aspect_ratio="9:16",
        x_center_norm=0.5,
        ass_path=ass_file,
        hook_card_png=hook_png,
        sfx_inputs=[(tmp_path / "pop_1.wav", 500, -16.0)],
        target_lufs=-14.0,
        use_nvenc=True,
    )
    assert "h264_nvenc" in cmd_916
    assert any("loudnorm=I=-14.0" in arg for arg in cmd_916)

    cmd_cpu_169 = build_nvenc_render_command(
        source_path=tmp_path / "in.mp4",
        output_path=tmp_path / "out2.mp4",
        segments=[],
        aspect_ratio="16:9",
        x_center_norm=0.5,
        ass_path=None,
        hook_card_png=None,
        sfx_inputs=[],
        target_lufs=-14.0,
        use_nvenc=False,
    )
    assert "libx264" in cmd_cpu_169

    cmd_square = build_nvenc_render_command(
        source_path=tmp_path / "in.mp4",
        output_path=tmp_path / "out3.mp4",
        segments=[{"startMs": 1000, "endMs": 3000, "keep": True}],
        aspect_ratio="1:1",
        x_center_norm=0.5,
        ass_path=None,
        hook_card_png=None,
        sfx_inputs=[],
        target_lufs=-14.0,
        use_nvenc=False,
    )
    assert any("1080:1080" in arg for arg in cmd_square)


def test_fastapi_endpoints_with_injected_runners(tmp_path: Path) -> None:
    media_root = tmp_path / "media"
    export_root = tmp_path / "exports"
    media_root.mkdir()
    export_root.mkdir()
    sample_video = media_root / "clip.mp4"
    sample_video.write_bytes(b"fake-mp4-bytes")

    class FakeBackend:
        def health_info(self) -> dict[str, Any]:
            return {
                "status": "ok",
                "cudaAvailable": True,
                "gpuName": "Mock CUDA Accelerator",
                "nvencAvailable": True,
            }

        def ingest_video(
            self,
            video_path: Path,
            work_dir: Path,
            progress_cb: ProgressCallback | None = None,
        ) -> dict[str, Any]:
            if progress_cb:
                progress_cb("ingesting", 42, "Building proxy...")
            return {
                "durationMs": 45000,
                "width": 1920,
                "height": 1080,
                "fps": 30.0,
                "isVfr": False,
                "proxyPath": str(work_dir / "proxy.mp4"),
                "thumbnailWebpPath": str(work_dir / "thumb.webp"),
                "filmstripWebpPath": str(work_dir / "strip.webp"),
                "waveformPeaks": [0.2, 0.7, 0.4],
            }

        def transcribe_video(
            self,
            video_path: Path,
            model_size: str,
            progress_cb: ProgressCallback | None = None,
        ) -> dict[str, Any]:
            if progress_cb:
                progress_cb("transcribing", 78, "Transcribing 2:30 / 3:10")
            return {
                "model": model_size,
                "words": [
                    {"id": "w-1", "word": "Hello", "startMs": 0, "endMs": 400, "confidence": 0.99}
                ],
                "silences": [{"startMs": 400, "endMs": 950}],
            }

        def reframe_video(
            self, video_path: Path, start_ms: int, end_ms: int
        ) -> list[dict[str, float]]:
            return [{"atMs": float(start_ms), "xCenterNorm": 0.52}]

        def render_clip(self, payload: dict[str, Any], sfx_dir: Path) -> dict[str, Any]:
            out_file = export_root / payload["outputFilename"]
            out_file.write_bytes(b"rendered-mp4")
            return {"exportPath": str(out_file), "bytes": 12}

        def download_youtube(self, url: str, dest_dir: Path) -> dict[str, Any]:
            dl = dest_dir / "yt-video.mp4"
            dl.write_bytes(b"yt")
            return {"storedPath": str(dl), "title": "Downloaded Video"}

    app = create_app(
        allowed_roots=[media_root, export_root],
        sfx_dir=tmp_path / "sfx",
        backend=FakeBackend(),
    )
    client = TestClient(app)

    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["gpuName"] == "Mock CUDA Accelerator"

    # Reject cross-site POST without loopback Origin
    res_forbidden = client.post(
        "/ingest",
        json={"videoPath": str(sample_video)},
        headers={"origin": "https://attacker.example"},
    )
    assert res_forbidden.status_code == 403

    loopback_headers = {"origin": "http://127.0.0.1:3000"}

    # Reject path outside allowed roots
    res_traversal = client.post(
        "/ingest",
        json={"videoPath": "C:\\Windows\\System32\\cmd.exe"},
        headers=loopback_headers,
    )
    assert res_traversal.status_code == 400

    res_ingest = client.post(
        "/ingest",
        json={"videoPath": str(sample_video), "jobId": "job-99"},
        headers=loopback_headers,
    )
    assert res_ingest.status_code == 200
    assert res_ingest.json()["durationMs"] == 45000
    assert client.get("/job-progress/job-99").json()["percent"] == 42
    assert client.get("/job-progress/unknown-job").status_code == 404

    res_transcribe = client.post(
        "/transcribe",
        json={"videoPath": str(sample_video), "modelSize": "large-v3-turbo", "jobId": "job-99"},
        headers=loopback_headers,
    )
    assert res_transcribe.status_code == 200
    assert res_transcribe.json()["words"][0]["word"] == "Hello"
    assert client.get("/job-progress/job-99").json()["percent"] == 78

    res_reframe = client.post(
        "/reframe-track",
        json={"videoPath": str(sample_video), "startMs": 0, "endMs": 10000},
        headers=loopback_headers,
    )
    assert res_reframe.status_code == 200
    assert res_reframe.json()["keyframes"][0]["xCenterNorm"] == 0.52

    res_render = client.post(
        "/render-clip",
        json={
            "videoPath": str(sample_video),
            "exportDir": str(export_root),
            "outputFilename": "clip-final.mp4",
            "aspectRatio": "9:16",
            "xCenterNorm": 0.5,
            "segments": [{"startMs": 0, "endMs": 5000, "keep": True}],
            "assContent": "[Script Info]\n",
            "hookHeadline": "STOP SCROLLING",
            "hookSubheadline": "Watch this",
            "sfxCues": [{"file": "pop_1.wav", "atMs": 200, "gainDb": -16.0}],
            "targetLufs": -14.0,
            "useNvenc": True,
        },
        headers=loopback_headers,
    )
    assert res_render.status_code == 200
    assert res_render.json()["exportPath"].endswith("clip-final.mp4")

    res_yt = client.post(
        "/download-url",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "destDir": str(media_root)},
        headers=loopback_headers,
    )
    assert res_yt.status_code == 200
    assert res_yt.json()["title"] == "Downloaded Video"

    res_bad_yt = client.post(
        "/download-url",
        json={"url": "https://evil.site/watch?v=123", "destDir": str(media_root)},
        headers=loopback_headers,
    )
    assert res_bad_yt.status_code == 400
