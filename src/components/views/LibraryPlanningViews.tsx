'use client';

import React, { useState } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { useStudioData, type StudioSnapshot } from '@/lib/useStudioData';
import type { AiProviderKind, AppSettings } from '@/types/studio';

/* ============================================================================
 * STUDIO SETTINGS & HARDWARE DIAGNOSTICS (/settings)
 * ========================================================================== */
export function SettingsView({ initialData }: { initialData?: StudioSnapshot }) {
  const { data, statusMessage, runAction } = useStudioData(initialData);
  const [provider, setProvider] = useState<AiProviderKind>(data.settings.aiProvider);
  const [whisperModel, setWhisperModel] = useState<AppSettings['whisperModel']>(
    data.settings.whisperModel,
  );
  const [exportDir, setExportDir] = useState<string>(data.settings.exportDir);
  const [useNvenc, setUseNvenc] = useState<boolean>(data.settings.useNvenc);
  const [geminiKeyInput, setGeminiKeyInput] = useState<string>('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      {
        action: 'updateSettings',
        settings: {
          aiProvider: provider,
          whisperModel,
          exportDir,
          useNvenc,
        },
        ...(geminiKeyInput.trim() ? { geminiApiKey: geminiKeyInput.trim() } : {}),
      },
      'Studio settings & encrypted local credentials updated.',
    );
    setGeminiKeyInput('');
  };

  return (
    <div className="stack-lg">
      <header className="glass-card stack-sm">
        <h1 className="serif-display" style={{ fontSize: '1.9rem' }}>
          Studio Settings &amp; Hardware Diagnostics
        </h1>
        <p className="text-secondary">
          Configure your AI provider, optional encrypted Gemini API key, export directory, and
          hardware video encoders.
        </p>
      </header>

      <section className="glass-card stack-sm" aria-labelledby="gpu-diag-heading">
        <h2 id="gpu-diag-heading" style={{ fontSize: '1.15rem' }}>
          Hardware Acceleration Status
        </h2>
        <div className="row-wrap">
          <span className="pill-badge pill-hit">GPU: {data.workerHealth.gpuName}</span>
          <span className="pill-badge pill-hit">
            CUDA Whisper: {data.workerHealth.cudaAvailable ? 'Active (float16)' : 'CPU Fallback'}
          </span>
          <span className="pill-badge pill-hit">
            NVIDIA NVENC: {data.workerHealth.nvencAvailable ? 'h264_nvenc Active' : 'libx264'}
          </span>
          <span className="pill-badge">Loudness Normalization: -14 LUFS / -1.0 dBTP</span>
        </div>
      </section>

      {statusMessage ? (
        <p role="status" aria-live="polite" className="pill-badge pill-hit">
          {statusMessage}
        </p>
      ) : null}

      <section className="glass-card" aria-labelledby="config-form-heading">
        <form onSubmit={(e) => void handleSave(e)} className="stack-md">
          <h2 id="config-form-heading" style={{ fontSize: '1.15rem' }}>
            AI Brain &amp; Export Pipeline
          </h2>

          <div className="stack-sm">
            <label htmlFor="ai-provider-select" style={{ fontWeight: 600 }}>
              Primary AI Brain Provider
            </label>
            <select
              id="ai-provider-select"
              className="select-field"
              value={provider}
              onChange={(e) => setProvider(e.target.value as AiProviderKind)}
            >
              <option value="agy">
                Antigravity CLI (agy) — Uses your existing subscription ($0 Extra)
              </option>
              <option value="gemini">
                Google Gemini API — Uses local DPAPI-encrypted API Key
              </option>
            </select>
          </div>

          <div className="stack-sm">
            <label htmlFor="gemini-key-field" style={{ fontWeight: 600 }}>
              Optional Gemini API Key (Encrypted outside repo in %LOCALAPPDATA%\MegaloMaker)
            </label>
            {data.maskedGeminiKey ? (
              <div className="row-wrap">
                <span className="pill-badge pill-hit">
                  <KeyRound size={14} aria-hidden="true" />
                  <span>Stored key: {data.maskedGeminiKey}</span>
                </span>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void runAction(
                      { action: 'clearGeminiKey' },
                      'Cleared stored Gemini API key from local DPAPI vault.',
                    )
                  }
                >
                  Clear Stored Key
                </button>
              </div>
            ) : null}
            <input
              id="gemini-key-field"
              type="password"
              autoComplete="off"
              className="input-field"
              placeholder="Paste new Gemini API key only if using Gemini API fallback..."
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
            />
          </div>

          <div className="stack-sm">
            <label htmlFor="whisper-model-select" style={{ fontWeight: 600 }}>
              Local faster-whisper Transcription Model
            </label>
            <select
              id="whisper-model-select"
              className="select-field"
              value={whisperModel}
              onChange={(e) => setWhisperModel(e.target.value as AppSettings['whisperModel'])}
            >
              <option value="large-v3-turbo">
                large-v3-turbo (High accuracy · recommended for CUDA GPUs)
              </option>
              <option value="medium">medium (Balanced)</option>
              <option value="small">small (Ultra lightweight)</option>
              <option value="base">base (Instant draft)</option>
            </select>
          </div>

          <div className="stack-sm">
            <label htmlFor="export-dir-input" style={{ fontWeight: 600 }}>
              MP4 Export Folder
            </label>
            <input
              id="export-dir-input"
              type="text"
              className="input-field"
              value={exportDir}
              onChange={(e) => setExportDir(e.target.value)}
            />
          </div>

          <div className="row-wrap">
            <input
              id="nvenc-checkbox"
              type="checkbox"
              checked={useNvenc}
              onChange={(e) => setUseNvenc(e.target.checked)}
            />
            <label htmlFor="nvenc-checkbox" style={{ fontWeight: 600 }}>
              Enable NVIDIA NVENC Hardware Video Encoding (h264_nvenc)
            </label>
          </div>

          <button type="submit" className="btn btn-primary">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>Save Studio Settings</span>
          </button>
        </form>
      </section>
    </div>
  );
}
