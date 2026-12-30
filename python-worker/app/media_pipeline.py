from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SILENCE_START_RE = re.compile(r"silence_start:\s*([0-9.]+)")
SILENCE_END_RE = re.compile(r"silence_end:\s*([0-9.]+)")
OUT_TIME_US_RE = re.compile(r"out_time_us=(\d+)")

ProgressCallback = Callable[[str, int, str], None]


def register_windows_cuda_dlls() -> None:  # pragma: no cover
    if os.name != "nt":
        return
    venv_root = (
        Path(__file__).resolve().parent.parent / ".venv" / "Lib" / "site-packages" / "nvidia"
    )
    if not venv_root.exists():
        return
    for dll_dir in venv_root.glob("*/bin"):
        if dll_dir.is_dir():
            os.add_dll_directory(str(dll_dir))
            os.environ["PATH"] = f"{dll_dir};{os.environ.get('PATH', '')}"


def _parse_rate_fraction(rate_str: str) -> float:
    parts = rate_str.split("/")
    if len(parts) == 2:
        num = float(parts[0] or 0.0)
        den = float(parts[1] or 0.0)
        return (num / den) if den > 0 else 0.0
    return float(rate_str or 0.0)


def detect_vfr_from_rates(r_frame_rate: str, avg_frame_rate: str) -> bool:
    r_fps = _parse_rate_fraction(r_frame_rate)
    avg_fps = _parse_rate_fraction(avg_frame_rate)
    if r_fps <= 0.0 or avg_fps <= 0.0:
        return False
    return abs(r_fps - avg_fps) > 1.25


def extract_waveform_peaks_from_pcm(pcm_bytes: bytes, bucket_count: int = 120) -> list[float]:
    safe_buckets = max(1, bucket_count)
    if not pcm_bytes:
        return [0.0] * safe_buckets
    samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32)
    chunks = np.array_split(np.abs(samples), safe_buckets)
    peaks: list[float] = []
    for chunk in chunks:
        peak = float(np.max(chunk) / 32768.0) if chunk.size > 0 else 0.0
        peaks.append(round(min(1.0, peak), 4))
    return peaks


def decode_pcm_float32_from_bytes(pcm_bytes: bytes) -> np.ndarray:
    """Convert raw 16 kHz mono little-endian float32 PCM bytes into a 1D float32 array."""
    usable_len = len(pcm_bytes) - (len(pcm_bytes) % 4)
    if usable_len <= 0:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(pcm_bytes[:usable_len], dtype=np.float32).copy()


def parse_ffmpeg_progress_fraction(line: str, duration_us: int) -> float | None:
    if duration_us <= 0:
        return None
    match = OUT_TIME_US_RE.search(line)
    if not match:
        return None
    elapsed_us = int(match.group(1))
    return min(1.0, max(0.0, elapsed_us / float(duration_us)))


def compute_whisper_progress_pct(seg_end_sec: float, total_duration_sec: float) -> int:
    if total_duration_sec <= 0.0:
        return 68
    frac = min(1.0, max(0.0, seg_end_sec / total_duration_sec))
    return 48 + round(frac * 42)


def format_mm_ss(seconds: float) -> str:
    clamped = max(0, round(seconds))
    return f"{clamped // 60}:{clamped % 60:02d}"


def build_proxy_command(video_path: Path, proxy_path: Path, use_nvenc: bool = True) -> list[str]:
    """Build a browser-safe 8-bit yuv420p H.264 720p proxy command (handles 10-bit HEVC HDR)."""
    cmd = [
        "ffmpeg",
        "-y",
        "-nostats",
        "-progress",
        "pipe:1",
        "-i",
        str(video_path),
        "-vf",
        "scale=-2:720:flags=fast_bilinear,fps=30,format=yuv420p",
        "-pix_fmt",
        "yuv420p",
    ]
    if use_nvenc:
        cmd.extend(["-c:v", "h264_nvenc", "-profile:v", "main", "-preset", "p2", "-cq", "28"])
    else:
        cmd.extend(["-c:v", "libx264", "-profile:v", "main", "-preset", "veryfast", "-crf", "26"])
    cmd.extend(["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(proxy_path)])
    return cmd


def build_filmstrip_command(
    video_path: Path, filmstrip_path: Path, duration_sec: float, tiles: int = 16
) -> list[str]:
    safe_dur = max(1.0, duration_sec)
    safe_tiles = max(4, tiles)
    fps_expr = f"{safe_tiles}/{safe_dur:.3f}"
    vf = (
        f"fps={fps_expr},scale=160:90:force_original_aspect_ratio=increase,"
        f"crop=160:90,format=yuv420p,tile={safe_tiles}x1"
    )
    return [
        "ffmpeg",
        "-y",
        "-i",
        str(video_path),
        "-vf",
        vf,
        "-frames:v",
        "1",
        "-q:v",
        "72",
        str(filmstrip_path),
    ]


def parse_silencedetect_stderr(stderr_text: str) -> list[dict[str, int]]:
    starts = [float(m.group(1)) for m in SILENCE_START_RE.finditer(stderr_text)]
    ends = [float(m.group(1)) for m in SILENCE_END_RE.finditer(stderr_text)]
    intervals: list[dict[str, int]] = []
    for s_sec, e_sec in zip(starts, ends, strict=False):
        if e_sec > s_sec:
            intervals.append({"startMs": round(s_sec * 1000), "endMs": round(e_sec * 1000)})
    return intervals


def render_hook_card_png(dest_png: Path, headline: str, subheadline: str = "") -> Path:
    dest_png.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGBA", (920, 260), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    draw.rounded_rectangle(
        [(8, 8), (912, 252)],
        radius=36,
        fill=(15, 23, 42, 228),
        outline=(147, 197, 253, 235),
        width=4,
    )

    title_font = ImageFont.load_default(size=42)
    sub_font = ImageFont.load_default(size=28)

    clean_head = headline.strip()[:44]
    clean_sub = subheadline.strip()[:58]

    draw.text(
        (460, 102 if clean_sub else 130),
        clean_head,
        fill=(255, 255, 255, 255),
        anchor="mm",
        font=title_font,
    )
    if clean_sub:
        draw.text((460, 182), clean_sub, fill=(250, 204, 21, 255), anchor="mm", font=sub_font)

    img.save(str(dest_png), format="PNG")
    return dest_png


def smooth_face_centers(
    raw_keyframes: list[dict[str, float]], window: int = 3
) -> list[dict[str, float]]:
    if not raw_keyframes:
        return [{"atMs": 0.0, "xCenterNorm": 0.5}]
    half = max(1, window // 2)
    smoothed: list[dict[str, float]] = []
    for idx, item in enumerate(raw_keyframes):
        lo = max(0, idx - half)
        hi = min(len(raw_keyframes), idx + half + 1)
        avg_x = sum(k["xCenterNorm"] for k in raw_keyframes[lo:hi]) / (hi - lo)
        clamped_x = min(0.85, max(0.15, round(avg_x, 4)))
        smoothed.append({"atMs": float(item["atMs"]), "xCenterNorm": clamped_x})
    return smoothed


def track_face_centers_in_frames(
    timestamped_frames: list[tuple[int, np.ndarray]],
    detector: Callable[[np.ndarray], list[tuple[int, int, int, int]]],
) -> list[dict[str, float]]:
    points: list[dict[str, float]] = []
    for at_ms, frame in timestamped_frames:
        _h, w = frame.shape[:2]
        boxes = detector(frame)
        if boxes and w > 0:
            largest = max(boxes, key=lambda b: b[2] * b[3])
            x_center = (largest[0] + largest[2] / 2.0) / float(w)
            points.append({"atMs": float(at_ms), "xCenterNorm": x_center})
    if not points:
        return [{"atMs": 0.0, "xCenterNorm": 0.5}]
    return smooth_face_centers(points, window=3)


def escape_ffmpeg_filter_path(path: Path) -> str:
    posix = path.resolve().as_posix()
    return posix.replace(":", r"\:")


def build_nvenc_render_command(
    source_path: Path,
    output_path: Path,
    segments: list[dict[str, Any]],
    aspect_ratio: str,
    x_center_norm: float,
    ass_path: Path | None,
    hook_card_png: Path | None,
    sfx_inputs: list[tuple[Path, int, float]],
    target_lufs: float = -14.0,
    use_nvenc: bool = True,
) -> list[str]:
    cmd: list[str] = ["ffmpeg", "-y", "-i", str(source_path)]

    if hook_card_png and hook_card_png.exists():
        cmd.extend(["-i", str(hook_card_png)])
        hook_input_idx: int | None = 1
    else:
        hook_input_idx = None

    sfx_indices: list[tuple[int, int, float]] = []
    next_idx = 2 if hook_input_idx is not None else 1
    for wav_path, delay_ms, gain_db in sfx_inputs:
        cmd.extend(["-i", str(wav_path)])
        sfx_indices.append((next_idx, max(0, delay_ms), min(-14.0, gain_db)))
        next_idx += 1

    kept = [s for s in segments if s.get("keep", True) and int(s["endMs"]) > int(s["startMs"])]

    filter_parts: list[str] = []
    if kept:
        v_labels: list[str] = []
        a_labels: list[str] = []
        for idx, seg in enumerate(kept):
            s_sec = int(seg["startMs"]) / 1000.0
            e_sec = int(seg["endMs"]) / 1000.0
            filter_parts.append(
                f"[0:v]trim=start={s_sec:.3f}:end={e_sec:.3f},setpts=PTS-STARTPTS,"
                f"fps=30,format=yuv420p[v{idx}]"
            )
            filter_parts.append(
                f"[0:a]atrim=start={s_sec:.3f}:end={e_sec:.3f},asetpts=PTS-STARTPTS[a{idx}]"
            )
            v_labels.append(f"[v{idx}]")
            a_labels.append(f"[a{idx}]")
        interleaved = "".join(f"{v}{a}" for v, a in zip(v_labels, a_labels, strict=True))
        filter_parts.append(f"{interleaved}concat=n={len(kept)}:v=1:a=1[vcat][acat]")
    else:
        filter_parts.append("[0:v]fps=30,format=yuv420p[vcat]")
        filter_parts.append("[0:a]anull[acat]")

    clamped_x = min(0.85, max(0.15, x_center_norm))
    if aspect_ratio == "9:16":
        crop_expr = (
            "[vcat]scale=-2:1920,"
            f"crop=1080:1920:'max(0,min(iw-1080,(iw*{clamped_x:.3f})-540))':0[vcrop]"
        )
    elif aspect_ratio == "1:1":
        crop_expr = "[vcat]scale=-2:1080,crop=1080:1080:'(iw-1080)/2':0[vcrop]"
    else:
        crop_expr = (
            "[vcat]scale=1920:1080:force_original_aspect_ratio=decrease,"
            "pad=1920:1080:(ow-iw)/2:(oh-ih)/2[vcrop]"
        )
    filter_parts.append(crop_expr)

    current_v = "[vcrop]"
    if hook_input_idx is not None:
        filter_parts.append(
            f"{current_v}[{hook_input_idx}:v]overlay=(W-w)/2:160:enable='between(t,0,3.4)'[vhook]"
        )
        current_v = "[vhook]"

    if ass_path and ass_path.exists():
        escaped_ass = escape_ffmpeg_filter_path(ass_path)
        filter_parts.append(f"{current_v}ass='{escaped_ass}'[vout]")
        current_v = "[vout]"

    filter_parts.append(f"[acat]loudnorm=I={target_lufs:.1f}:TP=-1.0:LRA=11[anorm]")
    if sfx_indices:
        mix_inputs = ["[anorm]"]
        for s_idx, delay_ms, gain_db in sfx_indices:
            lbl = f"[sfx{s_idx}]"
            filter_parts.append(
                f"[{s_idx}:a]volume={gain_db:.1f}dB,adelay={delay_ms}|{delay_ms}{lbl}"
            )
            mix_inputs.append(lbl)
        filter_parts.append(
            f"{''.join(mix_inputs)}amix=inputs={len(mix_inputs)}:duration=first:dropout_transition=0[aout]"
        )
        current_a = "[aout]"
    else:
        current_a = "[anorm]"

    cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", current_v, "-map", current_a])

    if use_nvenc:
        cmd.extend(
            [
                "-c:v",
                "h264_nvenc",
                "-profile:v",
                "main",
                "-preset",
                "p4",
                "-cq",
                "21",
                "-pix_fmt",
                "yuv420p",
            ]
        )
    else:
        cmd.extend(
            [
                "-c:v",
                "libx264",
                "-profile:v",
                "main",
                "-preset",
                "veryfast",
                "-crf",
                "21",
                "-pix_fmt",
                "yuv420p",
            ]
        )

    cmd.extend(["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(output_path)])
    return cmd


class LiveMediaBackend:  # pragma: no cover -- live hardware/FFmpeg/CUDA adapter
    def __init__(self) -> None:
        register_windows_cuda_dlls()
        self._whisper_cache: dict[str, Any] = {}
        cv2_pkg_dir = Path(cv2.__file__).resolve().parent
        xml_path = cv2_pkg_dir / "data" / "haarcascade_frontalface_default.xml"
        objdetect_mod: Any = getattr(cv2, "objdetect", None)
        cascade_cls: Any = getattr(cv2, "CascadeClassifier", None) or getattr(
            objdetect_mod, "CascadeClassifier", None
        )
        self._face_cascade: Any = (
            cascade_cls(str(xml_path)) if (cascade_cls and xml_path.exists()) else None
        )

    def health_info(self) -> dict[str, Any]:
        import ctranslate2

        cuda_count = ctranslate2.get_cuda_device_count()
        nvenc_ok = False
        gpu_name = "CPU Fallback"
        try:
            enc = subprocess.run(
                ["ffmpeg", "-hide_banner", "-encoders"],
                capture_output=True,
                text=True,
                check=False,
                timeout=10,
            )
            nvenc_ok = "h264_nvenc" in enc.stdout
            smi = subprocess.run(
                ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
                capture_output=True,
                text=True,
                check=False,
                timeout=8,
            )
            if smi.returncode == 0 and smi.stdout.strip():
                gpu_name = smi.stdout.strip().splitlines()[0]
        except OSError:
            pass

        return {
            "status": "ok",
            "cudaAvailable": cuda_count > 0,
            "gpuName": gpu_name,
            "nvencAvailable": nvenc_ok,
        }

    def _run_proxy_with_progress(
        self,
        video_path: Path,
        proxy_path: Path,
        duration_sec: float,
        use_nvenc: bool,
        progress_cb: ProgressCallback | None,
    ) -> bool:
        cmd = build_proxy_command(video_path, proxy_path, use_nvenc=use_nvenc)
        duration_us = max(1, round(duration_sec * 1_000_000))
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        if proc.stdout is not None:
            for line in proc.stdout:
                frac = parse_ffmpeg_progress_fraction(line, duration_us)
                if frac is not None and progress_cb is not None:
                    pct = 26 + round(frac * 20)
                    progress_cb(
                        "ingesting",
                        pct,
                        f"Building smooth 720p playback proxy ({round(frac * 100)}%)...",
                    )
        rc = proc.wait()
        return rc == 0 and proxy_path.exists() and proxy_path.stat().st_size > 1024

    def ingest_video(
        self,
        video_path: Path,
        work_dir: Path,
        progress_cb: ProgressCallback | None = None,
    ) -> dict[str, Any]:
        work_dir.mkdir(parents=True, exist_ok=True)
        if progress_cb:
            progress_cb("ingesting", 26, "Probing video metadata & extracting thumbnail...")

        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        info = json.loads(probe.stdout)
        v_stream: dict[str, Any] = next(
            (s for s in info.get("streams", []) if s.get("codec_type") == "video"),
            {},
        )
        duration_sec = float(
            info.get("format", {}).get("duration") or v_stream.get("duration") or 0.0
        )
        width = int(v_stream.get("width") or 1920)
        height = int(v_stream.get("height") or 1080)
        r_rate = str(v_stream.get("r_frame_rate") or "30/1")
        avg_rate = str(v_stream.get("avg_frame_rate") or r_rate)
        fps = round(_parse_rate_fraction(avg_rate) or 30.0, 2)
        is_vfr = detect_vfr_from_rates(r_rate, avg_rate)

        stem = video_path.stem
        thumb_path = work_dir / f"{stem}-thumb.webp"
        filmstrip_path = work_dir / f"{stem}-filmstrip.webp"
        proxy_path = work_dir / f"{stem}-proxy.mp4"

        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-ss",
                f"{min(1.0, duration_sec * 0.1):.2f}",
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                "-vf",
                "scale=480:-2,format=yuv420p",
                "-q:v",
                "78",
                str(thumb_path),
            ],
            capture_output=True,
            check=False,
        )

        # Build 8-bit yuv420p browser-compatible proxy (handles 10-bit HEVC HDR cleanly)
        proxy_ok = self._run_proxy_with_progress(
            video_path, proxy_path, duration_sec, use_nvenc=True, progress_cb=progress_cb
        )
        if not proxy_ok:
            if proxy_path.exists():
                proxy_path.unlink(missing_ok=True)
            proxy_ok = self._run_proxy_with_progress(
                video_path, proxy_path, duration_sec, use_nvenc=False, progress_cb=progress_cb
            )

        # Extract timeline filmstrip sprite (using the fast 720p proxy when available)
        strip_src = proxy_path if proxy_ok else video_path
        subprocess.run(
            build_filmstrip_command(strip_src, filmstrip_path, duration_sec, tiles=16),
            capture_output=True,
            check=False,
        )

        pcm_proc = subprocess.run(
            [
                "ffmpeg",
                "-i",
                str(video_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "4000",
                "-f",
                "s16le",
                "pipe:1",
            ],
            capture_output=True,
            check=False,
        )
        peaks = extract_waveform_peaks_from_pcm(pcm_proc.stdout, bucket_count=120)

        return {
            "durationMs": round(duration_sec * 1000),
            "width": width,
            "height": height,
            "fps": fps,
            "isVfr": is_vfr,
            "proxyPath": str(proxy_path) if proxy_ok else None,
            "thumbnailWebpPath": str(thumb_path) if thumb_path.exists() else None,
            "filmstripWebpPath": str(filmstrip_path) if filmstrip_path.exists() else None,
            "waveformPeaks": peaks,
        }

    def transcribe_video(
        self,
        video_path: Path,
        model_size: str,
        progress_cb: ProgressCallback | None = None,
    ) -> dict[str, Any]:
        import ctranslate2
        from faster_whisper import WhisperModel

        if progress_cb:
            progress_cb(
                "transcribing", 48, "Preparing audio stream for local Whisper transcription..."
            )

        use_cuda = ctranslate2.get_cuda_device_count() > 0
        device = "cuda" if use_cuda else "cpu"
        compute_type = "float16" if use_cuda else "int8"
        cache_key = f"{model_size}:{device}"

        if cache_key not in self._whisper_cache:
            try:
                self._whisper_cache[cache_key] = WhisperModel(
                    model_size, device=device, compute_type=compute_type
                )
            except Exception:
                self._whisper_cache[cache_key] = WhisperModel(
                    model_size, device="cpu", compute_type="int8"
                )

        model = self._whisper_cache[cache_key]

        audio_proc = subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                str(video_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-f",
                "f32le",
                "pipe:1",
            ],
            capture_output=True,
            check=True,
        )
        audio_np = decode_pcm_float32_from_bytes(audio_proc.stdout)
        total_dur_sec = max(0.1, float(audio_np.size) / 16000.0)
        segments_iter, _info = model.transcribe(audio_np, word_timestamps=True, vad_filter=True)

        words: list[dict[str, Any]] = []
        idx = 1
        for seg in segments_iter:
            seg_end = float(getattr(seg, "end", 0.0) or 0.0)
            if progress_cb:
                pct = compute_whisper_progress_pct(seg_end, total_dur_sec)
                ts_label = f"{format_mm_ss(seg_end)} / {format_mm_ss(total_dur_sec)}"
                progress_cb(
                    "transcribing", pct, f"Transcribing audio ({device.upper()}) · {ts_label}"
                )
            for w in seg.words or []:
                token = (w.word or "").strip()
                if not token:
                    continue
                words.append(
                    {
                        "id": f"w-{idx}",
                        "word": token,
                        "startMs": round(float(w.start) * 1000),
                        "endMs": round(float(w.end) * 1000),
                        "confidence": round(float(w.probability), 3),
                    }
                )
                idx += 1

        sil_proc = subprocess.run(
            [
                "ffmpeg",
                "-i",
                str(video_path),
                "-af",
                "silencedetect=noise=-34dB:d=0.35",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        silences = parse_silencedetect_stderr(sil_proc.stderr)
        return {"model": model_size, "device": device, "words": words, "silences": silences}

    def reframe_video(self, video_path: Path, start_ms: int, end_ms: int) -> list[dict[str, float]]:
        cap = cv2.VideoCapture(str(video_path))
        frames: list[tuple[int, np.ndarray]] = []
        try:
            step_ms = max(500, (end_ms - start_ms) // 12)
            for ts in range(start_ms, max(start_ms + 1, end_ms), step_ms):
                cap.set(cv2.CAP_PROP_POS_MSEC, float(ts))
                ok, frame = cap.read()
                if ok and frame is not None:
                    frames.append((ts, frame))
        finally:
            cap.release()

        def detect(img: np.ndarray) -> list[tuple[int, int, int, int]]:
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            if self._face_cascade is not None:
                rects = self._face_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=5)
                if len(rects) > 0:
                    return [(int(x), int(y), int(w), int(h)) for (x, y, w, h) in rects]
            grad_x = np.abs(cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3))
            col_energy = np.mean(grad_x, axis=0)
            h_px, w_px = gray.shape[:2]
            peak_x = int(np.argmax(col_energy)) if col_energy.size > 0 else (w_px // 2)
            box_w = max(40, w_px // 5)
            return [(max(0, peak_x - box_w // 2), h_px // 4, box_w, box_w)]

        return track_face_centers_in_frames(frames, detector=detect)

    def render_clip(self, payload: dict[str, Any], sfx_dir: Path) -> dict[str, Any]:
        export_dir = Path(payload["exportDir"])
        export_dir.mkdir(parents=True, exist_ok=True)
        out_path = export_dir / payload["outputFilename"]

        with tempfile.TemporaryDirectory(prefix="megalo-render-") as tmp_str:
            tmp = Path(tmp_str)
            ass_path: Path | None = None
            if payload.get("assContent"):
                ass_path = tmp / "captions.ass"
                ass_path.write_text(str(payload["assContent"]), encoding="utf-8")

            hook_png: Path | None = None
            if payload.get("hookHeadline"):
                hook_png = tmp / "hook.png"
                render_hook_card_png(
                    hook_png,
                    str(payload["hookHeadline"]),
                    str(payload.get("hookSubheadline") or ""),
                )

            sfx_inputs: list[tuple[Path, int, float]] = []
            for cue in payload.get("sfxCues") or []:
                wav = (sfx_dir / Path(str(cue["file"])).name).resolve()
                if wav.exists():
                    sfx_inputs.append((wav, int(cue["atMs"]), float(cue["gainDb"])))

            cmd = build_nvenc_render_command(
                source_path=Path(payload["videoPath"]),
                output_path=out_path,
                segments=list(payload.get("segments") or []),
                aspect_ratio=str(payload.get("aspectRatio") or "9:16"),
                x_center_norm=float(payload.get("xCenterNorm") or 0.5),
                ass_path=ass_path,
                hook_card_png=hook_png,
                sfx_inputs=sfx_inputs,
                target_lufs=float(payload.get("targetLufs") or -14.0),
                use_nvenc=bool(payload.get("useNvenc", True)),
            )
            res = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if res.returncode != 0 and payload.get("useNvenc", True):
                cpu_cmd = build_nvenc_render_command(
                    source_path=Path(payload["videoPath"]),
                    output_path=out_path,
                    segments=list(payload.get("segments") or []),
                    aspect_ratio=str(payload.get("aspectRatio") or "9:16"),
                    x_center_norm=float(payload.get("xCenterNorm") or 0.5),
                    ass_path=ass_path,
                    hook_card_png=hook_png,
                    sfx_inputs=sfx_inputs,
                    target_lufs=float(payload.get("targetLufs") or -14.0),
                    use_nvenc=False,
                )
                subprocess.run(cpu_cmd, capture_output=True, text=True, check=True)

        return {"exportPath": str(out_path), "bytes": out_path.stat().st_size}

    def download_youtube(self, url: str, dest_dir: Path) -> dict[str, Any]:
        import yt_dlp

        dest_dir.mkdir(parents=True, exist_ok=True)
        opts: dict[str, Any] = {
            "outtmpl": str(dest_dir / "%(id)s.%(ext)s"),
            "format": "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
            "merge_output_format": "mp4",
            "noplaylist": True,
            "quiet": True,
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            out_file = Path(ydl.prepare_filename(info)).with_suffix(".mp4")
            return {
                "storedPath": str(out_file),
                "title": str(info.get("title") or out_file.stem),
            }
