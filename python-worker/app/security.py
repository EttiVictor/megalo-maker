from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ALLOWED_LOOPBACK_ORIGINS: frozenset[str] = frozenset(
    {
        "http://localhost:3420",
        "http://127.0.0.1:3420",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    }
)

ALLOWED_YOUTUBE_HOSTS: frozenset[str] = frozenset(
    {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "youtu.be",
    }
)

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")


def is_allowed_loopback_origin(origin: str | None) -> bool:
    if not origin:
        return False
    return origin.strip() in ALLOWED_LOOPBACK_ORIGINS


def resolve_safe_path(base_dir: Path, sub_path: str) -> Path:
    if "\x00" in sub_path:
        raise ValueError("Null byte detected in path.")
    canonical_base = base_dir.resolve()
    resolved = (canonical_base / sub_path).resolve()
    try:
        resolved.relative_to(canonical_base)
    except ValueError as exc:
        raise ValueError(f"Path traversal blocked outside {canonical_base}") from exc
    return resolved


def assert_path_within_roots(candidate: Path, allowed_roots: list[Path]) -> Path:
    resolved = candidate.resolve()
    for root in allowed_roots:
        try:
            resolved.relative_to(root.resolve())
            return resolved
        except ValueError:
            continue
    raise ValueError("Path falls outside allowed studio media directories.")


def validate_youtube_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https":
        raise ValueError("YouTube URL must use HTTPS.")

    host = (parsed.hostname or "").lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError(f"Unsupported YouTube host: {host}")

    if host == "youtu.be":
        slug = parsed.path.lstrip("/")
        if not VIDEO_ID_RE.match(slug):
            raise ValueError("Invalid YouTube video identifier.")
        return raw_url.strip()

    if parsed.path.startswith("/shorts/") or parsed.path.startswith("/live/"):
        parts = [p for p in parsed.path.split("/") if p]
        video_id = parts[1] if len(parts) > 1 else ""
        if not VIDEO_ID_RE.match(video_id):
            raise ValueError("Invalid YouTube video identifier.")
        return raw_url.strip()

    qs = parse_qs(parsed.query)
    v_val = (qs.get("v") or [""])[0]
    if not VIDEO_ID_RE.match(v_val):
        raise ValueError("Invalid YouTube video identifier.")
    return raw_url.strip()
