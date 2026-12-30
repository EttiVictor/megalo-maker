from __future__ import annotations

from pathlib import Path
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.media_pipeline import LiveMediaBackend, ProgressCallback
from app.security import (
    assert_path_within_roots,
    is_allowed_loopback_origin,
    validate_youtube_url,
)
from app.sfx_generator import ensure_starter_sfx_pack


class WorkerBackendProtocol(Protocol):
    def health_info(self) -> dict[str, Any]: ...
    def ingest_video(
        self,
        video_path: Path,
        work_dir: Path,
        progress_cb: ProgressCallback | None = None,
    ) -> dict[str, Any]: ...
    def transcribe_video(
        self,
        video_path: Path,
        model_size: str,
        progress_cb: ProgressCallback | None = None,
    ) -> dict[str, Any]: ...
    def reframe_video(
        self, video_path: Path, start_ms: int, end_ms: int
    ) -> list[dict[str, float]]: ...
    def render_clip(self, payload: dict[str, Any], sfx_dir: Path) -> dict[str, Any]: ...
    def download_youtube(self, url: str, dest_dir: Path) -> dict[str, Any]: ...


class IngestRequest(BaseModel):
    videoPath: str
    jobId: str | None = None


class TranscribeRequest(BaseModel):
    videoPath: str
    modelSize: str = Field(
        default="large-v3-turbo", pattern=r"^(base|small|medium|large-v3-turbo)$"
    )
    jobId: str | None = None


class ReframeRequest(BaseModel):
    videoPath: str
    startMs: int = Field(ge=0)
    endMs: int = Field(gt=0)


class RenderRequest(BaseModel):
    videoPath: str
    exportDir: str
    outputFilename: str = Field(pattern=r"^[A-Za-z0-9._ -]+\.mp4$")
    aspectRatio: str = Field(default="9:16", pattern=r"^(9:16|1:1|16:9)$")
    xCenterNorm: float = Field(default=0.5, ge=0.0, le=1.0)
    segments: list[dict[str, Any]] = Field(default_factory=list)
    assContent: str | None = None
    hookHeadline: str | None = None
    hookSubheadline: str | None = None
    sfxCues: list[dict[str, Any]] = Field(default_factory=list)
    targetLufs: float = -14.0
    useNvenc: bool = True


class YoutubeDownloadRequest(BaseModel):
    url: str
    destDir: str


def create_app(
    allowed_roots: list[Path] | None = None,
    sfx_dir: Path | None = None,
    backend: WorkerBackendProtocol | None = None,
) -> FastAPI:
    project_root = Path(__file__).resolve().parent.parent.parent
    roots = allowed_roots or [
        project_root / "media",
        project_root / "proxies",
        project_root / "exports",
        Path.home() / "Videos",
        Path.home() / "Downloads",
    ]
    resolved_sfx_dir = sfx_dir or (project_root / "python-worker" / "assets" / "sfx")
    ensure_starter_sfx_pack(resolved_sfx_dir)
    active_backend: WorkerBackendProtocol = backend or LiveMediaBackend()  # pragma: no cover
    job_progress: dict[str, dict[str, Any]] = {}

    def make_progress_cb(job_id: str | None) -> ProgressCallback | None:
        if not job_id:
            return None

        def _update(stage: str, percent: int, label: str) -> None:
            prev = job_progress.get(job_id, {})
            prev_pct = int(prev.get("percent", 0))
            job_progress[job_id] = {
                "jobId": job_id,
                "stage": stage,
                "percent": max(prev_pct, min(99, percent)),
                "label": label,
            }

        return _update

    app = FastAPI(title="Megalo Maker GPU Media Worker", version="1.1.0")

    @app.middleware("http")
    async def verify_loopback_origin(request: Request, call_next: Any) -> Any:
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if not is_allowed_loopback_origin(origin):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Forbidden: invalid or missing loopback Origin header."},
                )
        return await call_next(request)

    @app.get("/health")
    def get_health() -> dict[str, Any]:
        return active_backend.health_info()

    @app.get("/job-progress/{job_id}")
    def get_job_progress(job_id: str) -> dict[str, Any]:
        state = job_progress.get(job_id)
        if not state:
            raise HTTPException(status_code=404, detail="Job not found.")
        return state

    @app.post("/ingest")
    def post_ingest(body: IngestRequest) -> dict[str, Any]:
        try:
            safe_video = assert_path_within_roots(Path(body.videoPath), roots)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        work_dir = safe_video.parent / "proxies"
        return active_backend.ingest_video(
            safe_video, work_dir, progress_cb=make_progress_cb(body.jobId)
        )

    @app.post("/transcribe")
    def post_transcribe(body: TranscribeRequest) -> dict[str, Any]:
        try:
            safe_video = assert_path_within_roots(Path(body.videoPath), roots)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return active_backend.transcribe_video(
            safe_video, body.modelSize, progress_cb=make_progress_cb(body.jobId)
        )

    @app.post("/reframe-track")
    def post_reframe(body: ReframeRequest) -> dict[str, Any]:
        try:
            safe_video = assert_path_within_roots(Path(body.videoPath), roots)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        keyframes = active_backend.reframe_video(safe_video, body.startMs, body.endMs)
        return {"keyframes": keyframes}

    @app.post("/render-clip")
    def post_render(body: RenderRequest) -> dict[str, Any]:
        try:
            safe_video = assert_path_within_roots(Path(body.videoPath), roots)
            safe_export = assert_path_within_roots(Path(body.exportDir), roots)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        payload = body.model_dump()
        payload["videoPath"] = str(safe_video)
        payload["exportDir"] = str(safe_export)
        return active_backend.render_clip(payload, resolved_sfx_dir)

    @app.post("/download-url")
    def post_download(body: YoutubeDownloadRequest) -> dict[str, Any]:
        try:
            clean_url = validate_youtube_url(body.url)
            safe_dest = assert_path_within_roots(Path(body.destDir), roots)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return active_backend.download_youtube(clean_url, safe_dest)

    return app
