from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np

SAMPLE_RATE = 44100


def _write_mono_wav(dest: Path, samples: np.ndarray) -> None:
    clamped = np.clip(samples, -1.0, 1.0)
    pcm16 = (clamped * 32767.0).astype(np.int16)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dest), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm16.tobytes())


def _synth_pop(freq_start: float, freq_end: float, dur_sec: float) -> np.ndarray:
    t = np.linspace(0.0, dur_sec, int(SAMPLE_RATE * dur_sec), endpoint=False)
    freqs = np.linspace(freq_start, freq_end, t.size)
    phase = 2.0 * math.pi * np.cumsum(freqs) / SAMPLE_RATE
    env = np.exp(-t * 28.0)
    return 0.65 * np.sin(phase) * env


def _synth_whoosh(dur_sec: float, sharpness: float) -> np.ndarray:
    rng = np.random.default_rng(seed=42)
    t = np.linspace(0.0, dur_sec, int(SAMPLE_RATE * dur_sec), endpoint=False)
    noise = rng.normal(0.0, 0.35, size=t.size)
    # Smooth moving-average lowpass sweep
    kernel = np.ones(12) / 12.0
    filtered = np.convolve(noise, kernel, mode="same")
    env = np.sin(math.pi * (t / dur_sec)) ** sharpness
    return 0.6 * filtered * env


def _synth_click() -> np.ndarray:
    dur_sec = 0.045
    t = np.linspace(0.0, dur_sec, int(SAMPLE_RATE * dur_sec), endpoint=False)
    env = np.exp(-t * 85.0)
    return 0.55 * np.sin(2.0 * math.pi * 1850.0 * t) * env


def _synth_chime() -> np.ndarray:
    dur_sec = 0.38
    t = np.linspace(0.0, dur_sec, int(SAMPLE_RATE * dur_sec), endpoint=False)
    env = np.exp(-t * 7.5)
    tone = 0.5 * np.sin(2.0 * math.pi * 880.0 * t) + 0.3 * np.sin(2.0 * math.pi * 1318.5 * t)
    return 0.55 * tone * env


def ensure_starter_sfx_pack(sfx_dir: Path) -> list[Path]:
    sfx_dir.mkdir(parents=True, exist_ok=True)
    specs: list[tuple[str, np.ndarray]] = [
        ("pop_1.wav", _synth_pop(260.0, 620.0, 0.09)),
        ("pop_2.wav", _synth_pop(320.0, 740.0, 0.08)),
        ("whoosh_soft.wav", _synth_whoosh(0.28, 1.8)),
        ("whoosh_fast.wav", _synth_whoosh(0.18, 2.4)),
        ("type_click.wav", _synth_click()),
        ("chime_soft.wav", _synth_chime()),
    ]
    paths: list[Path] = []
    for filename, audio in specs:
        out = sfx_dir / filename
        if not out.exists():
            _write_mono_wav(out, audio)
        paths.append(out)
    return paths
