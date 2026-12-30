'use client';

import React from 'react';
import { Pause, Play, Redo2, Undo2 } from 'lucide-react';
import type { EditDecisionList } from '@/types/studio';

export interface FilmstripTimelineProps {
  edl: EditDecisionList | null;
  filmstripUrl: string | null;
  playheadMs: number;
  keptDurationMs: number;
  isPlaying: boolean;
  playbackRate: number;
  showCuts: boolean;
  skipCuts: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onTogglePlay: () => void;
  onChangeRate: (rate: number) => void;
  onToggleShowCuts: () => void;
  onToggleSkipCuts: () => void;
  onSeekMs: (ms: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export function formatTimecode(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const hundredths = Math.floor((clamped % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(
    hundredths,
  ).padStart(2, '0')}`;
}

export function FilmstripTimeline({
  edl,
  filmstripUrl,
  playheadMs,
  keptDurationMs,
  isPlaying,
  playbackRate,
  showCuts,
  skipCuts,
  canUndo,
  canRedo,
  onTogglePlay,
  onChangeRate,
  onToggleShowCuts,
  onToggleSkipCuts,
  onSeekMs,
  onUndo,
  onRedo,
}: FilmstripTimelineProps) {
  const totalMs = Math.max(1000, edl?.sourceDurationMs ?? 1000);
  const playheadPct = Math.min(100, Math.max(0, (playheadMs / totalMs) * 100));

  return (
    <section className="glass-card stack-sm" aria-label="Video timeline and transport controls">
      <div className="row-between">
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause video' : 'Play video'}
          >
            {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <label htmlFor="playback-rate-select" className="sr-only">
            Playback speed
          </label>
          <select
            id="playback-rate-select"
            className="select-field"
            style={{ inlineSize: '5.5rem' }}
            value={playbackRate}
            onChange={(e) => onChangeRate(Number(e.target.value))}
          >
            <option value={1}>1x</option>
            <option value={1.25}>1.25x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>

          <button
            type="button"
            role="switch"
            aria-checked={showCuts}
            className={`btn ${showCuts ? 'btn-primary' : ''}`}
            onClick={onToggleShowCuts}
          >
            <span>Show cuts: {showCuts ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={skipCuts}
            className={`btn ${skipCuts ? 'btn-primary' : ''}`}
            onClick={onToggleSkipCuts}
          >
            <span>Skip cuts: {skipCuts ? 'On' : 'Off'}</span>
          </button>
        </div>

        <div className="row-wrap">
          <span className="pill-badge" style={{ fontFamily: 'var(--font-mono)' }}>
            {formatTimecode(playheadMs)} / {formatTimecode(keptDurationMs)} kept
          </span>
          <button
            type="button"
            className="btn"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo cut"
          >
            <Undo2 size={15} aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="btn"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo cut"
          >
            <Redo2 size={15} aria-hidden="true" />
            <span>Redo</span>
          </button>
        </div>
      </div>

      <div className="filmstrip-track">
        {filmstripUrl ? (
          <img
            src={filmstripUrl}
            width={1600}
            height={90}
            alt="Video timeline filmstrip frames"
            className="filmstrip-img"
            loading="lazy"
            decoding="async"
          />
        ) : null}

        {edl?.segments
          .filter((s) => !s.keep)
          .map((seg) => {
            const leftPct = (seg.startMs / totalMs) * 100;
            const widthPct = Math.max(0.4, ((seg.endMs - seg.startMs) / totalMs) * 100);
            return (
              <div
                key={seg.id}
                className="filmstrip-cut-mask"
                aria-hidden="true"
                style={{
                  insetInlineStart: `${leftPct}%`,
                  inlineSize: `${widthPct}%`,
                }}
              />
            );
          })}

        <div
          className="filmstrip-playhead"
          aria-hidden="true"
          style={{ insetInlineStart: `${playheadPct}%` }}
        />
      </div>

      <div>
        <label htmlFor="filmstrip-seek-slider" className="sr-only">
          Timeline Playhead Scrubber
        </label>
        <input
          id="filmstrip-seek-slider"
          type="range"
          min={0}
          max={totalMs}
          value={Math.min(totalMs, Math.round(playheadMs))}
          onChange={(e) => onSeekMs(Number(e.target.value))}
          aria-valuetext={`${formatTimecode(playheadMs)} of ${formatTimecode(totalMs)}`}
          style={{ inlineSize: '100%' }}
        />
      </div>
    </section>
  );
}
