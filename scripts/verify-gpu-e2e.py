from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
WORKER_DIR = REPO_ROOT / "python-worker"
sys.path.insert(0, str(WORKER_DIR))

from app.media_pipeline import LiveMediaBackend  # noqa: E402
from app.sfx_generator import ensure_starter_sfx_pack  # noqa: E402


def main() -> None:
    tmp_root = Path(tempfile.mkdtemp(prefix="megalo_e2e_"))
    sfx_dir = WORKER_DIR / "assets" / "sfx"
    ensure_starter_sfx_pack(sfx_dir)

    try:
        backend = LiveMediaBackend()
        health = backend.health_info()
        print("HEALTH:", json.dumps(health))
        use_nvenc = bool(health["nvencAvailable"])
        video_codec = "h264_nvenc" if use_nvenc else "libx264"

        src_mp4 = tmp_root / "synthetic_source.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=3:size=1920x1080:rate=30",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=3",
                "-c:v",
                video_codec,
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                str(src_mp4),
            ],
            check=True,
            capture_output=True,
        )

        ingested = backend.ingest_video(src_mp4, tmp_root / "proxies")
        print("INGEST:", json.dumps(ingested))
        assert ingested["durationMs"] >= 2800

        keyframes = backend.reframe_video(src_mp4, 0, 2500)
        assert len(keyframes) >= 1

        ass_sample = "\n".join(
            [
                "[Script Info]",
                "ScriptType: v4.00+",
                "PlayResX: 1080",
                "PlayResY: 1920",
                "",
                "[V4+ Styles]",
                "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
                "Style: Default,Arial,62,&H00FFFFFF,&H0015CCFA,&H002A170F,&H64000000,-1,0,0,0,100,100,0,0,1,4,2,2,80,80,320,1",
                "",
                "[Events]",
                "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
                "Dialogue: 0,0:00:00.10,0:00:02.00,Default,,0,0,0,,{\\c&H0015CCFA}LOCAL{\\c&H00FFFFFF} RENDER VERIFIED",
            ]
        )

        rendered = backend.render_clip(
            {
                "videoPath": str(src_mp4),
                "exportDir": str(tmp_root),
                "outputFilename": "verified_vertical_9x16.mp4",
                "aspectRatio": "9:16",
                "xCenterNorm": 0.5,
                "segments": [{"startMs": 200, "endMs": 2600, "keep": True}],
                "assContent": ass_sample,
                "hookHeadline": "MEGALO MAKER LIVE",
                "hookSubheadline": "Hardware Encoder · -14 LUFS",
                "sfxCues": [{"file": "pop_1.wav", "atMs": 200, "gainDb": -16.0}],
                "targetLufs": -14.0,
                "useNvenc": use_nvenc,
            },
            sfx_dir=sfx_dir,
        )
        print("RENDER:", json.dumps(rendered))

        out_file = Path(rendered["exportPath"])
        assert out_file.exists() and out_file.stat().st_size > 5000

        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_streams",
                str(out_file),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        streams = json.loads(probe.stdout)["streams"]
        v_stream = next(s for s in streams if s["codec_type"] == "video")
        assert int(v_stream["width"]) == 1080
        assert int(v_stream["height"]) == 1920
        print("VERIFIED_1080x1920_MP4_OK")
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)


if __name__ == "__main__":
    main()
