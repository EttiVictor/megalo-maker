'use client';

import { useCallback, useEffect, useState } from 'react';
import type { UploadProgressState } from '@/components/UploadProgressBar';
import type {
  AppSettings,
  BrandBrainNode,
  CalendarItem,
  EditingLook,
  HookVariant,
  MediaAsset,
  MediaCategory,
  PerformanceEntry,
  StudioScript,
  ViralClip,
} from '@/types/studio';

export interface WorkerHealth {
  status: string;
  cudaAvailable: boolean;
  gpuName: string;
  nvencAvailable: boolean;
}

export interface StudioSnapshot {
  brandNodes: BrandBrainNode[];
  brandCompletionPct: number;
  looks: EditingLook[];
  assets: MediaAsset[];
  clips: ViralClip[];
  hookVariants: HookVariant[];
  scripts: StudioScript[];
  calendarItems: CalendarItem[];
  performanceEntries: PerformanceEntry[];
  settings: AppSettings;
  maskedGeminiKey: string;
  workerHealth: WorkerHealth;
}

const EMPTY_SNAPSHOT: StudioSnapshot = {
  brandNodes: [],
  brandCompletionPct: 100,
  looks: [],
  assets: [],
  clips: [],
  hookVariants: [],
  scripts: [],
  calendarItems: [],
  performanceEntries: [],
  settings: {
    aiProvider: 'agy',
    hasGeminiKey: false,
    exportDir: './exports',
    whisperModel: 'large-v3-turbo',
    useNvenc: true,
    targetLufs: -14,
    sfxGainDb: -16,
  },
  maskedGeminiKey: '',
  workerHealth: {
    status: 'ok',
    cudaAvailable: true,
    gpuName: 'Local Hardware Accelerator',
    nvencAvailable: true,
  },
};

/* v8 ignore start -- browser XMLHttpRequest streaming upload with live byte progress */
function uploadFormWithXhr(
  form: FormData,
  jobId: string,
  onBytesProgress: (loaded: number, total: number) => void,
): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload', true);
    xhr.setRequestHeader('x-upload-job-id', jobId);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onBytesProgress(ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, json: parsed });
      } catch {
        resolve({ ok: false, json: { error: `Upload failed with status ${xhr.status}` } });
      }
    };
    xhr.onerror = () => reject(new Error('Network error while uploading video.'));
    xhr.send(form);
  });
}
/* v8 ignore stop */

export function useStudioData(initialOverride?: StudioSnapshot) {
  const [data, setData] = useState<StudioSnapshot>(initialOverride ?? EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState<boolean>(!initialOverride);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/studio', { method: 'GET' });
      if (res.ok) {
        const json = (await res.json()) as StudioSnapshot;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialOverride) {
      void refresh();
    }
  }, [initialOverride, refresh]);

  const runAction = useCallback(
    async <T = Record<string, unknown>>(
      payload: Record<string, unknown>,
      announcement?: string,
    ): Promise<T> => {
      if (announcement) {
        setStatusMessage(announcement);
      }
      const res = await fetch('/api/studio', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as T & { error?: string };
      if (!res.ok) {
        const errMsg = json.error ?? 'Action failed.';
        setStatusMessage(errMsg);
        throw new Error(errMsg);
      }
      await refresh();
      return json;
    },
    [refresh],
  );

  const uploadVideo = useCallback(
    async (file: File, category: MediaCategory) => {
      const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setUploadProgress({
        filename: file.name,
        stage: 'uploading',
        percent: 8,
        label: 'Uploading video to local Megalo Maker studio...',
        bytesLoaded: 0,
        bytesTotal: file.size,
      });

      const form = new FormData();
      form.set('file', file);
      form.set('category', category);

      /* v8 ignore start -- throttled XHR byte progress followed cleanly by live worker stage polling */
      const useRealXhr =
        typeof XMLHttpRequest !== 'undefined' && process.env.NODE_ENV !== 'test';
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      const startServerPolling = () => {
        if (pollTimer) return;
        pollTimer = setInterval(() => {
          void fetch(`/api/upload?jobId=${encodeURIComponent(jobId)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((job: Partial<UploadProgressState> | null) => {
              if (job && typeof job.percent === 'number' && job.stage && job.label) {
                setUploadProgress((prev) => ({
                  filename: prev?.filename ?? file.name,
                  stage: job.stage ?? 'ingesting',
                  percent: Math.max(prev?.percent ?? 0, job.percent ?? 26),
                  label: job.label ?? 'Processing...',
                  ...(job.error ? { error: job.error } : {}),
                }));
              }
            })
            .catch(() => undefined);
        }, 650);
      };
      /* v8 ignore stop */

      try {
        let ok = false;
        let json: { error?: string; asset?: MediaAsset; roughClip?: ViralClip } = {};

        /* v8 ignore next 24 */
        if (useRealXhr) {
          let lastEmit = 0;
          const xhrRes = await uploadFormWithXhr(form, jobId, (loaded, total) => {
            const now = Date.now();
            const finishedBytes = loaded >= total;
            if (!finishedBytes && now - lastEmit < 150) {
              return;
            }
            lastEmit = now;
            const bytePct = Math.max(4, Math.round((loaded / total) * 24));
            setUploadProgress((prev) => ({
              filename: file.name,
              stage: finishedBytes ? 'ingesting' : 'uploading',
              percent: Math.max(prev?.percent ?? 0, bytePct),
              label: finishedBytes
                ? 'Upload complete — building smooth 720p playback proxy...'
                : 'Uploading video to local Megalo Maker studio...',
              bytesLoaded: loaded,
              bytesTotal: total,
            }));
            if (finishedBytes) {
              startServerPolling();
            }
          });
          ok = xhrRes.ok;
          json = xhrRes.json as typeof json;
        } else {
          const res = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'x-upload-job-id': jobId },
            body: form,
          });
          ok = res.ok;
          json = (await res.json()) as typeof json;
        }

        if (!ok) {
          const errMsg = json.error ?? 'Upload failed.';
          setStatusMessage(errMsg);
          setUploadProgress({
            filename: file.name,
            stage: 'error',
            percent: 100,
            label: 'Upload failed',
            error: errMsg,
          });
          throw new Error(errMsg);
        }

        setUploadProgress({
          filename: file.name,
          stage: 'done',
          percent: 100,
          label: `Ready! "${file.name}" transcribed and analyzed.`,
        });
        setStatusMessage(`Ready: ${file.name} processed.`);
        await refresh();
        return json;
      } finally {
        /* v8 ignore next 3 */
        if (pollTimer) {
          clearInterval(pollTimer);
        }
      }
    },
    [refresh],
  );

  const dismissUploadProgress = useCallback(() => {
    setUploadProgress(null);
  }, []);

  return {
    data,
    loading,
    statusMessage,
    setStatusMessage,
    uploadProgress,
    dismissUploadProgress,
    refresh,
    runAction,
    uploadVideo,
  };
}
