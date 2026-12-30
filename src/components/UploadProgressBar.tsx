'use client';

import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';

export interface UploadProgressState {
  filename: string;
  stage: 'uploading' | 'ingesting' | 'transcribing' | 'analyzing' | 'done' | 'error';
  percent: number;
  label: string;
  bytesLoaded?: number;
  bytesTotal?: number;
  error?: string;
}

const STAGE_STEPS: Array<{ key: UploadProgressState['stage']; label: string; minPct: number }> = [
  { key: 'uploading', label: '1. Upload', minPct: 5 },
  { key: 'ingesting', label: '2. Proxy & Audio', minPct: 40 },
  { key: 'transcribing', label: '3. Whisper AI', minPct: 60 },
  { key: 'analyzing', label: '4. AI Cut', minPct: 84 },
];

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadProgressBar({
  progress,
  onDismiss,
}: {
  progress: UploadProgressState | null;
  onDismiss: () => void;
}) {
  if (!progress) {
    return null;
  }

  const clampedPct = Math.min(100, Math.max(0, Math.round(progress.percent)));
  const isError = progress.stage === 'error';
  const isDone = progress.stage === 'done';
  const headingId = 'upload-progress-title';

  const byteReadout =
    progress.stage === 'uploading' &&
    typeof progress.bytesLoaded === 'number' &&
    typeof progress.bytesTotal === 'number' &&
    progress.bytesTotal > 0
      ? `${formatMegabytes(progress.bytesLoaded)} / ${formatMegabytes(progress.bytesTotal)}`
      : null;

  return (
    <section
      className="upload-progress-glass"
      aria-labelledby={headingId}
      aria-live="polite"
    >
      <div className="row-between">
        <div className="row-wrap">
          {isError ? (
            <AlertCircle size={18} aria-hidden="true" />
          ) : isDone ? (
            <CheckCircle2 size={18} aria-hidden="true" />
          ) : (
            <Loader2 size={18} aria-hidden="true" />
          )}
          <strong id={headingId}>
            {isError
              ? `Upload failed: ${progress.filename}`
              : isDone
                ? `Completed: ${progress.filename}`
                : `Processing: ${progress.filename}`}
          </strong>
        </div>

        <div className="row-wrap">
          {byteReadout ? <span className="pill-badge">{byteReadout}</span> : null}
          <span className={`pill-badge ${isError ? 'pill-error' : isDone ? 'pill-hit' : ''}`}>
            {isError ? 'Error' : `${clampedPct}%`}
          </span>
          {isDone || isError ? (
            <button
              type="button"
              className="btn"
              onClick={onDismiss}
              aria-label="Dismiss upload progress"
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="progress-track-glass"
        role="progressbar"
        aria-labelledby={headingId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampedPct}
        aria-valuetext={`${clampedPct}% — ${progress.error ?? progress.label}`}
      >
        <div
          className={`progress-fill-glass ${isError ? 'progress-fill-error' : ''}`}
          style={{ transform: `scaleX(${Math.max(0.03, clampedPct / 100)})` }}
        />
      </div>

      <div className="row-between">
        <p className={isError ? 'pill-badge pill-error' : 'text-secondary'}>
          {progress.error ?? progress.label}
        </p>

        <div className="row-wrap" aria-label="Upload processing stages">
          {STAGE_STEPS.map((step) => {
            const reached = !isError && (isDone || clampedPct >= step.minPct);
            return (
              <span key={step.key} className={`pill-badge ${reached ? 'pill-hit' : ''}`}>
                {reached ? '✓ ' : ''}
                {step.label}
              </span>
            );
          })}
        </div>
      </div>
    </section>
  );
}
