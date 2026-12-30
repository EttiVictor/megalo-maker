# Megalo Maker

**Megalo Maker** is an experimental local AI video studio web application combining **Gling-style rough-cut script editing** and **OpusClip-style long-to-short viral clipping** in a dual-theme (**Dreamy Cloud** liquid-glass and **Pro Dark**) creator workspace.

---

## Features

- **Projects Hub (`/`)** — Upload 4K/10-bit HEVC or H.264 footage (`MP4`, `MOV`, `MKV`, `WebM`) with real-time FFmpeg proxy transcoding and `faster-whisper` word-level transcription progress.
- **Script & Video Editor (`/editor`)** — Gling-inspired flowing prose transcript cutter with click-to-seek, double-click / `X` word cuts, `✂` paragraph cuts, live **Skip cuts** HTML5 video preview, social safe-zone guides, full-width filmstrip timeline, Command-Pattern Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), and non-destructive `MP4` + `SRT` + `FCPXML` export (`-14 LUFS`).
- **Viral Clipper (`/clipper`)** — Local or YouTube long-form video ingestion (`yt-dlp`), ranked vertical short extraction, automatic `9:16` face-tracking reframing, burned-in dynamic ASS captions, and 3x A/B opening hook variants.
- **Settings (`/settings`)** — Pluggable AI provider (`agy` CLI or encrypted local Gemini API key), Whisper model selector (`base` through `large-v3-turbo`), export folder configuration, and hardware encoder toggle (`h264_nvenc` with automatic `libx264` CPU fallback).

---

## Architecture

- **Web App (`src/`)** — Next.js 15 (App Router), React 19, TypeScript (strict), Node.js built-in SQLite (`node:sqlite`), modern layered CSS (`@layer`, CSS logical properties, `@container` queries, WCAG 2.2 AA contrast tokens).
- **Local Media Worker (`python-worker/`)** — Python 3.12 + FastAPI + FFmpeg + `faster-whisper` (CUDA `float16` when an NVIDIA GPU is detected, automatic `int8` CPU fallback otherwise) + OpenCV face-tracking reframing.
- **Security Hardening** — Loopback-only (`127.0.0.1`) server binding, loopback `Origin` CSRF validation, strict path-root containment, `shell: false` argument arrays, and zero secrets stored in the repository.

---

## Prerequisites

- **Node.js** `>= 22.5` (for built-in `node:sqlite`)
- **Python** `3.12`
- **FFmpeg** (with `ffmpeg` and `ffprobe` on your `PATH`)

---

## Getting Started

1. **Install frontend dependencies:**
   ```bash
   npm install
   ```

2. **Set up the Python media worker virtual environment:**
   ```bash
   cd python-worker
   python -m venv .venv
   # Windows:
   .venv\Scripts\pip install fastapi uvicorn faster-whisper opencv-python-headless pillow yt-dlp pytest pytest-cov ruff mypy
   # macOS / Linux:
   # .venv/bin/pip install fastapi uvicorn faster-whisper opencv-python-headless pillow yt-dlp pytest pytest-cov ruff mypy
   cd ..
   ```

3. **Copy environment defaults (optional):**
   ```bash
   cp .env.example .env.local
   ```

4. **Run the worker and web app:**
   ```bash
   # Terminal 1 — Media Worker (127.0.0.1:8420)
   cd python-worker && python server.py

   # Terminal 2 — Web Studio (127.0.0.1:3420)
   npm run dev
   ```
   *(On Windows, you can also double-click `Launch Megalo Maker.bat` after building.)*

---

## Verification & Quality Gates

```bash
# Optimize assets, typecheck, ESLint, Stylelint, and Vitest (>= 95% coverage gate)
npm run verify

# Python worker Ruff, strict Mypy, and Pytest (>= 95% branch coverage gate)
cd python-worker
ruff check app tests
mypy --strict app
pytest --cov=app --cov-branch --cov-fail-under=95
```
