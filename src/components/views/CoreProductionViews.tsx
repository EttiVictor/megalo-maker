'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Download,
  Flame,
  HelpCircle,
  Play,
  RefreshCw,
  Scissors,
  Shield,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import { ASSET_MANIFEST, getOptimizedPictureProps } from '@/lib/assets';
import { UploadProgressBar } from '@/components/UploadProgressBar';
import { GlingScriptEditor } from '@/components/editor/GlingScriptEditor';
import { FilmstripTimeline, formatTimecode } from '@/components/editor/FilmstripTimeline';
import { useStudioData, type StudioSnapshot } from '@/lib/useStudioData';
import {
  calculateKeptDurationMs,
  toggleWordCutInEdl,
} from '@/lib/nle/edl';
import {
  findActiveWordId,
  findNextKeptTimeMs,
  toggleParagraphCutInEdl,
} from '@/lib/nle/paragraphs';
import { getSafeZoneGeometry } from '@/lib/nle/safeZones';
import type { AspectRatio, EditDecisionList, SocialPlatform } from '@/types/studio';

function formatMs(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getStreamUrl(filePath: string | null | undefined): string | null {
  if (!filePath) return null;
  return `/api/stream?path=${encodeURIComponent(filePath)}`;
}

/* ============================================================================
 * 1. PROJECTS HUB (/) — Focused Upload + Playable Video Library
 * ========================================================================== */
export function ProjectsHubView({ initialData }: { initialData?: StudioSnapshot }) {
  const {
    data,
    statusMessage,
    uploadProgress,
    dismissUploadProgress,
    runAction,
    uploadVideo,
  } = useStudioData(initialData);
  const [playingAssetId, setPlayingAssetId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fallbackThumb = getOptimizedPictureProps('reelPlaceholder', { priority: false });

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    void uploadVideo(file, 'talking-head').catch(() => undefined);
  };

  return (
    <div className="stack-lg">
      <header className="glass-card row-between">
        <div className="stack-sm">
          <h1 className="serif-display" style={{ fontSize: '2rem' }}>
            Projects
          </h1>
          <p className="text-secondary">
            Upload raw talking-head footage for Gling-style rough cuts or finished long-form videos
            for OpusClip-style viral shorts — processed locally ({data.workerHealth.gpuName}).
          </p>
        </div>

        <div className="row-wrap">
          <span className="pill-badge pill-hit">
            {data.workerHealth.cudaAvailable ? 'CUDA Whisper Active' : 'CPU Mode'}
          </span>
          <span className="pill-badge">
            AI: {data.settings.aiProvider === 'agy' ? 'Antigravity CLI ($0)' : 'Gemini API'}
          </span>
        </div>
      </header>

      <section aria-label="Upload new video">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/x-matroska,video/webm"
          className="sr-only"
          aria-label="Upload project video"
          onChange={(e) => handleFilePicked(e.target.files?.[0])}
        />
        <button
          type="button"
          className="dropzone-glass"
          style={{ inlineSize: '100%' }}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={26} aria-hidden="true" />
          <strong style={{ fontSize: '1.1rem' }}>Drop or click to upload a video</strong>
          <span className="text-muted">
            Supports 4K 10-bit HEVC phone/camera footage, MP4, MOV, MKV · Auto-generates smooth
            720p playback proxy + Whisper word-level transcript
          </span>
        </button>
      </section>

      <UploadProgressBar progress={uploadProgress} onDismiss={dismissUploadProgress} />

      {statusMessage ? (
        <p role="status" aria-live="polite" className="pill-badge pill-hit">
          {statusMessage}
        </p>
      ) : null}

      <section aria-labelledby="projects-grid-heading" className="stack-md">
        <div className="row-between">
          <h2 id="projects-grid-heading" style={{ fontSize: '1.25rem' }}>
            Your Videos ({data.assets.length})
          </h2>
        </div>

        {data.assets.length === 0 ? (
          <div className="glass-card" style={{ textAlign: 'center', paddingBlock: '2.5rem' }}>
            <p className="text-secondary">
              No videos uploaded yet. Click the upload zone above to process your first video.
            </p>
          </div>
        ) : (
          <div className="grid-cards">
            {data.assets.map((asset) => {
              const thumbUrl = getStreamUrl(asset.thumbnailWebpPath);
              const videoUrl = getStreamUrl(asset.proxyPath ?? asset.storedPath);
              const isPreviewing = playingAssetId === asset.id;

              return (
                <article key={asset.id} className="glass-card stack-sm">
                  <div className="video-card-frame">
                    {isPreviewing && videoUrl ? (
                      <video
                        className="phone-video"
                        src={videoUrl}
                        controls
                        autoPlay
                        playsInline
                      >
                        <track kind="captions" label="Project captions" />
                      </video>
                    ) : thumbUrl ? (
                      <img
                        src={thumbUrl}
                        width={480}
                        height={270}
                        alt={`${asset.title} video thumbnail`}
                        loading="lazy"
                        decoding="async"
                        className="phone-video"
                      />
                    ) : (
                      <picture>
                        <source srcSet={ASSET_MANIFEST.reelPlaceholder.avif} type="image/avif" />
                        <img
                          src={ASSET_MANIFEST.reelPlaceholder.webp}
                          width={fallbackThumb.width}
                          height={fallbackThumb.height}
                          alt={`${asset.title} thumbnail placeholder`}
                          loading={fallbackThumb.loading}
                          decoding={fallbackThumb.decoding}
                          className="phone-video"
                        />
                      </picture>
                    )}
                  </div>

                  <div className="row-between">
                    <span className="pill-badge">
                      {asset.width}×{asset.height} · {formatMs(asset.durationMs)}
                    </span>
                    {asset.proxyPath ? (
                      <span className="pill-badge pill-hit">Proxy Ready</span>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void runAction(
                            { action: 'repairAssetProxy', assetId: asset.id },
                            `Building 8-bit playback proxy for ${asset.title}...`,
                          )
                        }
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        <span>Build Proxy</span>
                      </button>
                    )}
                  </div>

                  <h3 style={{ fontSize: '1.08rem' }}>{asset.title}</h3>
                  <p className="text-muted">
                    {asset.transcriptJson.length} transcribed words
                  </p>

                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setPlayingAssetId(isPreviewing ? null : asset.id)}
                    >
                      <Play size={15} aria-hidden="true" />
                      <span>{isPreviewing ? 'Close Preview' : 'Play'}</span>
                    </button>
                    <Link href={`/editor?assetId=${asset.id}`} className="btn btn-primary">
                      <Scissors size={15} aria-hidden="true" />
                      <span>Open in Editor</span>
                    </Link>
                    <Link href={`/clipper?assetId=${asset.id}`} className="btn">
                      <Flame size={15} aria-hidden="true" />
                      <span>Viral Clips</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
 * 2. GLING-STYLE SCRIPT & VIDEO EDITOR (/editor)
 * ========================================================================== */
export function VideoEditorView({ initialData }: { initialData?: StudioSnapshot }) {
  const {
    data,
    statusMessage,
    setStatusMessage,
    uploadProgress,
    dismissUploadProgress,
    runAction,
    uploadVideo,
  } = useStudioData(initialData);

  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [edlStack, setEdlStack] = useState<EditDecisionList[]>([]);
  const [redoStack, setRedoStack] = useState<EditDecisionList[]>([]);
  const [currentEdl, setCurrentEdl] = useState<EditDecisionList | null>(null);
  const [playheadMs, setPlayheadMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [showCuts, setShowCuts] = useState<boolean>(true);
  const [skipCuts, setSkipCuts] = useState<boolean>(true);
  const [showSafeZone, setShowSafeZone] = useState<boolean>(false);
  const [safePlatform, setSafePlatform] = useState<SocialPlatform>('reels');
  const [showCaptionsOverlay, setShowCaptionsOverlay] = useState<boolean>(false);
  const [burnCaptionsOnExport, setBurnCaptionsOnExport] = useState<boolean>(false);
  const [showExportPanel, setShowExportPanel] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('assetId');
    if (fromQuery) {
      setSelectedAssetId(fromQuery);
    }
  }, []);

  const activeAsset = useMemo(() => {
    if (selectedAssetId) {
      return data.assets.find((a) => a.id === selectedAssetId) ?? data.assets[0] ?? null;
    }
    return data.assets[0] ?? null;
  }, [data.assets, selectedAssetId]);

  const activeClip = useMemo(() => {
    if (activeAsset) {
      return data.clips.find((c) => c.assetId === activeAsset.id) ?? data.clips[0] ?? null;
    }
    return data.clips[0] ?? null;
  }, [data.clips, activeAsset]);

  useEffect(() => {
    if (activeClip) {
      setCurrentEdl(activeClip.edl);
      setEdlStack([]);
      setRedoStack([]);
      setPlayheadMs(0);
    }
  }, [activeClip]);

  const applyEdlMutation = (next: EditDecisionList) => {
    if (currentEdl) {
      setEdlStack((prev) => [...prev, currentEdl]);
      setRedoStack([]);
    }
    setCurrentEdl(next);
  };

  const handleUndo = () => {
    const prev = edlStack[edlStack.length - 1];
    if (!prev || !currentEdl) return;
    setEdlStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, currentEdl]);
    setCurrentEdl(prev);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next || !currentEdl) return;
    setRedoStack((r) => r.slice(0, -1));
    setEdlStack((s) => [...s, currentEdl]);
    setCurrentEdl(next);
  };

  const seekToMs = (ms: number) => {
    const clamped = Math.max(0, ms);
    setPlayheadMs(clamped);
    /* v8 ignore next 3 */
    if (videoRef.current) {
      videoRef.current.currentTime = clamped / 1000;
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === '?') {
        setShowShortcuts((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    const vid = videoRef.current;
    /* v8 ignore next 9 */
    if (!vid) return;
    vid.playbackRate = playbackRate;
    if (isPlaying) {
      void Promise.resolve(vid.play?.()).catch(() => undefined);
    } else {
      vid.pause?.();
    }
  }, [isPlaying, playbackRate]);

  const activeLook = useMemo(
    () => data.looks.find((l) => l.id === currentEdl?.lookId) ?? data.looks[0],
    [data.looks, currentEdl?.lookId],
  );

  const safeSpec = getSafeZoneGeometry(safePlatform);
  const keptMs = currentEdl ? calculateKeptDurationMs(currentEdl) : 0;
  const activeWordId = currentEdl ? findActiveWordId(currentEdl.words, playheadMs) : null;
  const videoStreamUrl = getStreamUrl(activeAsset?.proxyPath ?? activeAsset?.storedPath);
  const filmstripUrl = getStreamUrl(activeAsset?.filmstripWebpPath);

  const handleVideoTimeUpdate = () => {
    /* v8 ignore start -- live browser HTMLVideoElement timeupdate skip-cuts loop */
    const vid = videoRef.current;
    if (!vid || !currentEdl) return;
    const ms = Math.round(vid.currentTime * 1000);
    if (skipCuts) {
      const jumpTarget = findNextKeptTimeMs(currentEdl, ms);
      if (jumpTarget !== null && jumpTarget > ms + 30) {
        vid.currentTime = jumpTarget / 1000;
        setPlayheadMs(jumpTarget);
        return;
      }
    }
    setPlayheadMs(ms);
    /* v8 ignore stop */
  };

  const handleExport = async () => {
    if (!activeClip || !currentEdl) return;
    await runAction({ action: 'updateClipEdl', clipId: activeClip.id, edl: currentEdl });
    const res = await runAction<{ exportPath: string }>(
      {
        action: 'renderClip',
        clipId: activeClip.id,
        burnCaptions: burnCaptionsOnExport,
      },
      'Rendering MP4 with local hardware encoder (-14 LUFS)...',
    );
    setStatusMessage(`Exported MP4 + SRT + FCPXML to ${res.exportPath}`);
  };

  return (
    <div className="stack-md">
      <header className="glass-card row-between">
        <div className="row-wrap">
          <h1 className="serif-display" style={{ fontSize: '1.7rem' }}>
            Script Editor
          </h1>
          {data.assets.length > 0 ? (
            <>
              <label htmlFor="editor-asset-select" className="sr-only">
                Select uploaded video
              </label>
              <select
                id="editor-asset-select"
                className="select-field"
                style={{ maxInlineSize: '16rem' }}
                value={activeAsset?.id ?? ''}
                onChange={(e) => setSelectedAssetId(e.target.value)}
              >
                {data.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({formatMs(a.durationMs)})
                  </option>
                ))}
              </select>
            </>
          ) : null}
        </div>

        <div className="row-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/quicktime,video/x-matroska"
            className="sr-only"
            aria-label="Upload raw video file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void uploadVideo(f, 'talking-head').catch(() => undefined);
              }
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} aria-hidden="true" />
            <span>Upload video</span>
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => setShowShortcuts((s) => !s)}
            aria-expanded={showShortcuts}
          >
            <HelpCircle size={15} aria-hidden="true" />
            <span>Shortcuts (?)</span>
          </button>

          <button
            type="button"
            className="btn btn-primary"
            aria-expanded={showExportPanel}
            onClick={() => setShowExportPanel((s) => !s)}
          >
            <Download size={15} aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </header>

      <UploadProgressBar progress={uploadProgress} onDismiss={dismissUploadProgress} />

      {showShortcuts ? (
        <section className="glass-card stack-sm" aria-label="Keyboard shortcuts guide">
          <h2 style={{ fontSize: '1rem' }}>NLE Keyboard Shortcuts</h2>
          <p className="text-secondary">
            <code>Space</code> Play/Pause · <code>Ctrl+Z</code> Undo ·{' '}
            <code>Ctrl+Shift+Z</code> Redo · Click any word to seek · Double-click or press{' '}
            <code>X</code> to cut/restore · Click <code>✂</code> to cut a paragraph
          </p>
        </section>
      ) : null}

      {showExportPanel ? (
        <section className="glass-card stack-md" aria-labelledby="export-drawer-heading">
          <div className="row-between">
            <h2 id="export-drawer-heading" style={{ fontSize: '1.1rem' }}>
              Export Settings (Hardware Encoder · -14 LUFS)
            </h2>
            <span className="pill-badge">Writes MP4 + SRT + FCPXML</span>
          </div>

          <div className="row-wrap">
            <label htmlFor="editor-aspect-select" style={{ fontWeight: 600 }}>
              Aspect Ratio
            </label>
            <select
              id="editor-aspect-select"
              className="select-field"
              style={{ maxInlineSize: '14rem' }}
              value={currentEdl?.aspectRatio ?? '9:16'}
              onChange={(e) =>
                currentEdl &&
                applyEdlMutation({ ...currentEdl, aspectRatio: e.target.value as AspectRatio })
              }
            >
              <option value="9:16">9:16 Vertical</option>
              <option value="16:9">16:9 Widescreen (YouTube)</option>
              <option value="1:1">1:1 Square</option>
            </select>

            <label htmlFor="editor-look-select" style={{ fontWeight: 600 }}>
              Caption Style
            </label>
            <select
              id="editor-look-select"
              className="select-field"
              style={{ maxInlineSize: '14rem' }}
              value={currentEdl?.lookId ?? 'look-staple'}
              onChange={(e) =>
                currentEdl && applyEdlMutation({ ...currentEdl, lookId: e.target.value })
              }
            >
              {data.looks.map((look) => (
                <option key={look.id} value={look.id}>
                  {look.name}
                </option>
              ))}
            </select>

            <label className="row-wrap" style={{ fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={burnCaptionsOnExport}
                onChange={(e) => setBurnCaptionsOnExport(e.target.checked)}
              />
              <span>Burn captions into MP4</span>
            </label>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleExport()}
              disabled={!activeClip}
            >
              <Download size={16} aria-hidden="true" />
              <span>Export MP4 (NVENC)</span>
            </button>
          </div>
        </section>
      ) : null}

      {statusMessage ? (
        <div role="status" aria-live="polite" className="pill-badge pill-hit">
          {statusMessage}
        </div>
      ) : null}

      {/* GLING-INSPIRED 2-PANE SPLIT: Prose Script (Left) + Real Video Stage (Right) */}
      <div className="gling-workspace">
        <GlingScriptEditor
          edl={currentEdl}
          activeWordId={activeWordId}
          showCuts={showCuts}
          onSeekToMs={seekToMs}
          onToggleWordCut={(wid) => currentEdl && applyEdlMutation(toggleWordCutInEdl(currentEdl, wid))}
          onToggleParagraphCut={(ids) =>
            currentEdl && applyEdlMutation(toggleParagraphCutInEdl(currentEdl, ids))
          }
        />

        <section className="glass-card stack-md" aria-labelledby="preview-heading">
          <div className="row-between">
            <h2 id="preview-heading" style={{ fontSize: '1.05rem' }}>
              Video Preview
            </h2>
            <div className="row-wrap">
              <button
                type="button"
                className="btn"
                aria-pressed={showCaptionsOverlay}
                onClick={() => setShowCaptionsOverlay((c) => !c)}
              >
                <span>Captions: {showCaptionsOverlay ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                className="btn"
                aria-pressed={showSafeZone}
                onClick={() => setShowSafeZone((s) => !s)}
              >
                <Shield size={15} aria-hidden="true" />
                <span>Safe zones</span>
              </button>
            </div>
          </div>

          {showSafeZone ? (
            <div className="row-between">
              <span className="pill-badge pill-warn">{safeSpec.label} — Safe Zone Active</span>
              <label htmlFor="safe-platform-select" className="sr-only">
                Safe zone platform
              </label>
              <select
                id="safe-platform-select"
                className="select-field"
                style={{ inlineSize: 'auto' }}
                value={safePlatform}
                onChange={(e) => setSafePlatform(e.target.value as SocialPlatform)}
              >
                <option value="reels">Reels</option>
                <option value="tiktok">TikTok</option>
                <option value="shorts">Shorts</option>
              </select>
            </div>
          ) : null}

          <div
            className="phone-frame"
            style={
              currentEdl?.aspectRatio === '16:9'
                ? { aspectRatio: '16 / 9', maxInlineSize: '100%' }
                : undefined
            }
          >
            {videoStreamUrl ? (
              <video
                ref={videoRef}
                className="phone-video"
                src={videoStreamUrl}
                playsInline
                onTimeUpdate={handleVideoTimeUpdate}
                onEnded={() => setIsPlaying(false)}
              >
                <track kind="captions" label="Studio captions" />
              </video>
            ) : (
              <div
                style={{
                  inlineSize: '100%',
                  blockSize: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingInline: '1rem',
                  textAlign: 'center',
                }}
              >
                <span className="text-muted">Upload a video to preview playback here.</span>
              </div>
            )}

            {showCaptionsOverlay && currentEdl ? (
              <div
                style={{
                  position: 'absolute',
                  insetBlockEnd: '22%',
                  insetInline: '8%',
                  textAlign: 'center',
                  paddingBlock: '0.45rem',
                  paddingInline: '0.65rem',
                  borderRadius: '0.65rem',
                  backgroundColor: 'rgb(15 23 42 / 0.84)',
                  color: activeLook?.primaryTextHex ?? '#fff',
                  fontFamily: activeLook?.fontFamily ?? 'Inter',
                  fontWeight: 800,
                }}
              >
                {currentEdl.words
                  .filter((w) => !w.cut)
                  .slice(0, activeLook?.maxWordsPerLine ?? 4)
                  .map((w, idx) => (
                    <span
                      key={w.id}
                      style={{
                        color:
                          idx === 0
                            ? (activeLook?.highlightTextHex ?? '#facc15')
                            : (activeLook?.primaryTextHex ?? '#fff'),
                        marginInline: '0.2rem',
                      }}
                    >
                      {w.word}
                    </span>
                  ))}
              </div>
            ) : null}

            {showSafeZone ? (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  insetBlockStart: `${safeSpec.topHeaderPct}%`,
                  insetBlockEnd: `${safeSpec.bottomCaptionPct}%`,
                  insetInlineStart: `${safeSpec.leftMarginPct}%`,
                  insetInlineEnd: `${safeSpec.rightSidebarPct}%`,
                  border: '2px dashed #38bdf8',
                  borderRadius: '0.5rem',
                  pointerEvents: 'none',
                }}
              />
            ) : null}
          </div>

          <div className="row-between text-muted" style={{ fontFamily: 'var(--font-mono)' }}>
            <span>{formatTimecode(playheadMs)}</span>
            <span>{formatTimecode(currentEdl?.sourceDurationMs ?? 0)}</span>
          </div>
        </section>
      </div>

      {/* FULL-WIDTH BOTTOM FILMSTRIP & TRANSPORT DOCK */}
      <FilmstripTimeline
        edl={currentEdl}
        filmstripUrl={filmstripUrl}
        playheadMs={playheadMs}
        keptDurationMs={keptMs}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        showCuts={showCuts}
        skipCuts={skipCuts}
        canUndo={edlStack.length > 0}
        canRedo={redoStack.length > 0}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onChangeRate={setPlaybackRate}
        onToggleShowCuts={() => setShowCuts((s) => !s)}
        onToggleSkipCuts={() => setSkipCuts((s) => !s)}
        onSeekMs={seekToMs}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />
    </div>
  );
}

/* ============================================================================
 * 3. VIRAL CLIPPER — OPUSCLIP LONG-TO-SHORT ENGINE (/clipper)
 * ========================================================================== */
export function ViralClipperView({ initialData }: { initialData?: StudioSnapshot }) {
  const {
    data,
    statusMessage,
    uploadProgress,
    dismissUploadProgress,
    runAction,
    uploadVideo,
  } = useStudioData(initialData);
  const [ytUrl, setYtUrl] = useState('');
  const [desiredCount, setDesiredCount] = useState(6);
  const [selectedAssetId, setSelectedAssetId] = useState<string>(data.assets[0]?.id ?? '');
  const longFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('assetId');
    if (fromQuery) {
      setSelectedAssetId(fromQuery);
    }
  }, []);

  const handleYoutubeImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim()) return;
    await runAction(
      { action: 'ingestYoutubeUrl', url: ytUrl.trim() },
      'Downloading & transcribing YouTube video locally...',
    );
    setYtUrl('');
  };

  return (
    <div className="stack-lg">
      <header className="glass-card stack-sm">
        <h1 className="serif-display" style={{ fontSize: '1.9rem' }}>
          OpusClip Viral Clipper
        </h1>
        <p className="text-secondary">
          Turn finished long-form videos into 5–20 ranked vertical shorts with automatic face-tracked
          9:16 reframing, burned-in captions, 3x hook variants, and -14 LUFS audio.
        </p>
      </header>

      <UploadProgressBar progress={uploadProgress} onDismiss={dismissUploadProgress} />

      <section className="glass-card stack-md" aria-labelledby="ingest-longform-heading">
        <h2 id="ingest-longform-heading" style={{ fontSize: '1.15rem' }}>
          1. Pick or Import a Long-Form Video
        </h2>

        <div className="row-wrap">
          <input
            ref={longFileRef}
            type="file"
            accept="video/mp4,video/quicktime,video/x-matroska"
            className="sr-only"
            aria-label="Upload long-form video"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void uploadVideo(f, 'long-form').catch(() => undefined);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => longFileRef.current?.click()}
          >
            <Upload size={16} aria-hidden="true" />
            <span>Select local MP4 / MOV</span>
          </button>

          <form
            onSubmit={(e) => void handleYoutubeImport(e)}
            className="row-wrap"
            style={{ flex: 1 }}
          >
            <label htmlFor="yt-url-input" className="sr-only">
              Paste YouTube URL
            </label>
            <input
              id="yt-url-input"
              type="url"
              className="input-field"
              style={{ flex: '1 1 16rem' }}
              placeholder="https://www.youtube.com/watch?v=..."
              value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
            />
            <button type="submit" className="btn">
              <Youtube size={16} aria-hidden="true" />
              <span>Import YouTube Video</span>
            </button>
          </form>
        </div>

        <div className="row-wrap">
          <label htmlFor="clip-source-select" style={{ fontWeight: 600 }}>
            Source video:
          </label>
          <select
            id="clip-source-select"
            className="select-field"
            style={{ maxInlineSize: '20rem' }}
            value={selectedAssetId || data.assets[0]?.id || ''}
            onChange={(e) => setSelectedAssetId(e.target.value)}
          >
            {data.assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} ({formatMs(a.durationMs)})
              </option>
            ))}
          </select>

          <label htmlFor="clip-count-select" style={{ fontWeight: 600 }}>
            Target clips:
          </label>
          <select
            id="clip-count-select"
            className="select-field"
            style={{ inlineSize: '7rem' }}
            value={desiredCount}
            onChange={(e) => setDesiredCount(Number(e.target.value))}
          >
            <option value={3}>3 clips</option>
            <option value={6}>6 clips</option>
            <option value={12}>12 clips</option>
            <option value={20}>20 clips</option>
          </select>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void runAction(
                {
                  action: 'findViralClips',
                  assetId: selectedAssetId || data.assets[0]?.id,
                  desiredCount,
                },
                'Scanning transcript for viral hooks & computing 9:16 face-tracking...',
              )
            }
          >
            <Flame size={16} aria-hidden="true" />
            <span>Find Viral Clips</span>
          </button>
        </div>

        {statusMessage ? (
          <p role="status" aria-live="polite" className="pill-badge pill-hit">
            {statusMessage}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="extracted-clips-heading" className="stack-md">
        <h2 id="extracted-clips-heading" style={{ fontSize: '1.25rem' }}>
          Ranked Viral Shorts ({data.clips.length})
        </h2>

        <div className="grid-cards">
          {data.clips.map((clip) => {
            const parentAsset = data.assets.find((a) => a.id === clip.assetId);
            const clipVideoUrl = getStreamUrl(parentAsset?.proxyPath ?? parentAsset?.storedPath);
            const startSec = Math.floor(clip.startMs / 1000);
            const endSec = Math.max(startSec + 1, Math.ceil(clip.endMs / 1000));
            const variants = data.hookVariants.filter((v) => v.clipId === clip.id);

            return (
              <article key={clip.id} className="glass-card stack-sm">
                <div className="row-between">
                  <span className="pill-badge pill-hit">Virality {clip.viralityScore}/100</span>
                  <span className="pill-badge">9:16 · Captions ON</span>
                </div>

                {clipVideoUrl ? (
                  <div className="video-card-frame">
                    <video
                      className="phone-video"
                      src={`${clipVideoUrl}#t=${startSec},${endSec}`}
                      controls
                      preload="metadata"
                      playsInline
                    >
                      <track kind="captions" label="Clip captions" />
                    </video>
                  </div>
                ) : null}

                <h3 style={{ fontSize: '1.1rem' }}>{clip.title}</h3>
                <p style={{ fontWeight: 600 }}>&ldquo;{clip.openingHook}&rdquo;</p>
                <p className="text-muted">{clip.rationale}</p>
                <div className="row-wrap text-muted">
                  <span>Hook {clip.hookScore}</span>
                  <span>· Flow {clip.flowScore}</span>
                  <span>· Value {clip.valueScore}</span>
                </div>

                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      void runAction(
                        { action: 'renderClip', clipId: clip.id, burnCaptions: true },
                        `Exporting "${clip.title}" with burned captions & NVENC...`,
                      )
                    }
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>Export Short MP4</span>
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void runAction(
                        { action: 'generateHookVariants', clipId: clip.id },
                        'Generated 3 extra A/B hook variants!',
                      )
                    }
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    <span>3 Hook Variants</span>
                  </button>
                </div>

                {variants.length > 0 ? (
                  <div className="stack-sm" style={{ paddingBlockStart: '0.5rem' }}>
                    {variants.map((v) => (
                      <div key={v.id} className="row-between">
                        <span className="text-muted">
                          {v.isWinner ? '★ ' : ''}
                          {v.label}: {v.hookText}
                        </span>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            void runAction({
                              action: 'markHookWinner',
                              clipId: clip.id,
                              variantId: v.id,
                            })
                          }
                        >
                          <Award size={14} aria-hidden="true" />
                          <span>Win</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
