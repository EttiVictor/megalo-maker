import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getStudioDb, type StudioDatabase } from '@/lib/db';
import { defaultSecretsStore, type createSecretsStore } from '@/lib/secrets';
import {
  sanitizeUuidFilename,
  validateMutatingRequestOrigin,
  validateYoutubeUrl,
} from '@/lib/security';
import { createAiOrchestrator } from '@/lib/ai/orchestrator';
import {
  buildInitialEdlFromTranscript,
  exportEdlToFcpxml,
  exportEdlToSrt,
} from '@/lib/nle/edl';
import { generateAssSubtitleScript } from '@/lib/nle/captions';
import { scheduleRotatedSfx } from '@/lib/nle/sfx';
import type {
  CalendarItem,
  EditDecisionList,
  EditingLook,
  MediaCategory,
  PerformanceEntry,
  SilenceInterval,
  StudioScript,
  WordTimestamp,
} from '@/types/studio';

type SecretsStore = ReturnType<typeof createSecretsStore>;

export interface StudioApiDeps {
  db?: StudioDatabase;
  secrets?: SecretsStore;
  mediaRootDir?: string;
  allowedStreamRoots?: string[];
  workerFetch?: (endpoint: string, body?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  aiPromptRunner?: (prompt: string) => Promise<string>;
}

/* v8 ignore start -- live localhost HTTP bridge to Python FastAPI worker */
async function defaultWorkerFetch(
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const baseUrl = process.env.MEGALO_WORKER_URL ?? 'http://127.0.0.1:8420';
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      origin: 'http://127.0.0.1:3420',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`Worker ${endpoint} failed with status ${res.status}`);
  }
  return (await res.json()) as Record<string, unknown>;
}
/* v8 ignore stop */

function strField(val: unknown, fallback = ''): string {
  return typeof val === 'string' && val.length > 0 ? val : fallback;
}

function isPathUnderAllowedRoots(targetPath: string, roots: string[]): boolean {
  const resolved = path.resolve(targetPath);
  return roots.some((r) => {
    const base = path.resolve(r);
    const rel = path.relative(base, resolved);
    return !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

export interface UploadJobState {
  jobId: string;
  stage: 'uploading' | 'ingesting' | 'transcribing' | 'analyzing' | 'done' | 'error';
  percent: number;
  label: string;
  error?: string;
}

export function createStudioApiHandler(deps: StudioApiDeps = {}) {
  /* v8 ignore start -- default production singletons */
  const db = deps.db ?? getStudioDb();
  const secrets = deps.secrets ?? defaultSecretsStore;
  const mediaRootDir = deps.mediaRootDir ?? path.resolve(process.cwd(), 'media');
  const workerFetch = deps.workerFetch ?? defaultWorkerFetch;
  /* v8 ignore stop */
  const uploadJobs = new Map<string, UploadJobState>();

  function setJobProgress(
    jobId: string | null,
    stage: UploadJobState['stage'],
    percent: number,
    label: string,
    error?: string,
  ): void {
    if (!jobId) {
      return;
    }
    uploadJobs.set(jobId, { jobId, stage, percent, label, ...(error ? { error } : {}) });
  }

  function getAllowedRoots(): string[] {
    /* v8 ignore next 9 */
    if (!deps.allowedStreamRoots) {
      const settings = db.getSettings();
      return [
        mediaRootDir,
        path.resolve(process.cwd(), 'proxies'),
        path.resolve(process.cwd(), 'exports'),
        settings.exportDir,
        path.join(os.homedir(), 'Videos'),
        path.join(os.homedir(), 'Downloads'),
      ];
    }
    return deps.allowedStreamRoots;
  }

  function makeOrchestrator() {
    const settings = db.getSettings();
    const brandNodes = db.listBrandBrainNodes();
    return createAiOrchestrator({
      provider: settings.aiProvider,
      brandNodes,
      ...(deps.aiPromptRunner
        ? { runAgyPrompt: deps.aiPromptRunner, runGeminiPrompt: deps.aiPromptRunner }
        : {}),
    });
  }

  async function ingestVideoFile(
    filePath: string,
    title: string,
    category: MediaCategory,
    jobId: string | null = null,
  ) {
    const settings = db.getSettings();
    setJobProgress(jobId, 'ingesting', 26, 'Probing video, building 720p proxy & filmstrip...');
    const ingestInfo = await workerFetch('/ingest', {
      videoPath: filePath,
      ...(jobId ? { jobId } : {}),
    });

    setJobProgress(jobId, 'transcribing', 48, 'Transcribing word timestamps with local Whisper...');
    const txInfo = await workerFetch('/transcribe', {
      videoPath: filePath,
      modelSize: settings.whisperModel,
      ...(jobId ? { jobId } : {}),
    });

    const words = (txInfo.words as WordTimestamp[] | undefined) ?? [];
    const silences = (txInfo.silences as SilenceInterval[] | undefined) ?? [];
    const durationMs = Number(ingestInfo.durationMs ?? 30_000);

    setJobProgress(jobId, 'analyzing', 92, 'AI detecting bad takes, silences & graphic overlays...');
    const orchestrator = makeOrchestrator();
    const rough = await orchestrator.analyzeRoughCut(words);
    const cutSet = new Set(rough.cutWordIds);
    const annotatedWords: WordTimestamp[] = words.map((w) =>
      cutSet.has(w.id) ? { ...w, cut: true, reason: 'bad-take' } : w,
    );

    const asset = db.createMediaAsset({
      id: `asset-${crypto.randomUUID().slice(0, 8)}`,
      title,
      originalFilename: path.basename(filePath),
      storedPath: filePath,
      proxyPath: (ingestInfo.proxyPath as string | null) ?? null,
      thumbnailWebpPath: (ingestInfo.thumbnailWebpPath as string | null) ?? null,
      filmstripWebpPath: (ingestInfo.filmstripWebpPath as string | null) ?? null,
      category,
      durationMs,
      width: Number(ingestInfo.width ?? 1920),
      height: Number(ingestInfo.height ?? 1080),
      fps: Number(ingestInfo.fps ?? 30),
      isVfr: Boolean(ingestInfo.isVfr),
      transcriptJson: annotatedWords,
      waveformPeaks: (ingestInfo.waveformPeaks as number[] | undefined) ?? [],
    });

    const defaultLook = db.listEditingLooks()[0];
    const lookId = defaultLook?.id ?? 'look-staple';
    const edl = buildInitialEdlFromTranscript({
      words: annotatedWords,
      silences,
      sourceDurationMs: durationMs,
      aspectRatio: '9:16',
      lookId,
    });
    edl.overlays = rough.overlays;
    edl.sfxCues = scheduleRotatedSfx({
      eventTimestampsMs: rough.overlays.map((o) => o.startMs),
      intensity: defaultLook?.sfxIntensity ?? 'subtle',
      baseGainDb: settings.sfxGainDb,
    });

    const roughClip = db.saveViralClip({
      id: `clip-${crypto.randomUUID().slice(0, 8)}`,
      assetId: asset.id,
      title: `${title} — Clean Studio Cut`,
      openingHook: annotatedWords
        .filter((w) => !w.cut)
        .slice(0, 7)
        .map((w) => w.word)
        .join(' '),
      rationale: 'Gling-style automatic silence, filler, and bad-take cleanup.',
      startMs: 0,
      endMs: durationMs,
      viralityScore: 89,
      hookScore: 90,
      flowScore: 92,
      valueScore: 88,
      aspectRatio: '9:16',
      lookId,
      edl,
      exportPath: null,
      status: 'ready',
    });

    return { asset, roughClip };
  }

  return {
    async handleStudioGet(): Promise<Response> {
      const hasKey = await secrets.hasGeminiApiKey();
      const maskedKey = await secrets.getMaskedGeminiApiKey();
      let workerHealth: Record<string, unknown> = {
        status: 'offline',
        cudaAvailable: false,
        gpuName: 'Worker starting...',
        nvencAvailable: false,
      };
      try {
        workerHealth = await workerFetch('/health');
      } catch {
        // Keep offline status gracefully when worker has not been started yet
      }

      return Response.json({
        brandNodes: db.listBrandBrainNodes(),
        brandCompletionPct: db.getBrandBrainCompletionPct(),
        looks: db.listEditingLooks(),
        assets: db.listMediaAssets(),
        clips: db.listViralClips(),
        hookVariants: db.listHookVariants(),
        scripts: db.listScripts(),
        calendarItems: db.listCalendarItems(),
        performanceEntries: db.listPerformanceEntries(),
        settings: db.getSettings(hasKey),
        maskedGeminiKey: maskedKey,
        workerHealth,
      });
    },

    async handleStudioPost(req: Request): Promise<Response> {
      const originCheck = validateMutatingRequestOrigin(req);
      if (!originCheck.ok) {
        return Response.json({ error: originCheck.reason }, { status: 403 });
      }

      const body = (await req.json()) as Record<string, unknown>;
      const action = strField(body.action);

      try {
        switch (action) {
          case 'updateBrandNode': {
            const updated = db.updateBrandBrainNode(
              strField(body.id),
              Array.isArray(body.bullets) ? (body.bullets as string[]) : [],
            );
            return Response.json({
              node: updated,
              brandCompletionPct: db.getBrandBrainCompletionPct(),
            });
          }

          case 'saveLook': {
            const saved = db.saveEditingLook(body.look as EditingLook);
            return Response.json({ look: saved });
          }

          case 'ingestLocalPath': {
            const filePath = path.resolve(strField(body.filePath));
            if (!isPathUnderAllowedRoots(filePath, getAllowedRoots()) || !fs.existsSync(filePath)) {
              return Response.json(
                { error: 'Video path is missing or outside allowed media directories.' },
                { status: 400 },
              );
            }
            const defaultTitle = path.basename(filePath, path.extname(filePath));
            const title = strField(body.title, defaultTitle);
            const category = strField(body.category, 'talking-head') as MediaCategory;
            const result = await ingestVideoFile(filePath, title, category);
            return Response.json(result);
          }

          case 'ingestYoutubeUrl': {
            const cleanUrl = validateYoutubeUrl(strField(body.url));
            fs.mkdirSync(mediaRootDir, { recursive: true });
            const dl = await workerFetch('/download-url', {
              url: cleanUrl,
              destDir: mediaRootDir,
            });
            const result = await ingestVideoFile(
              strField(dl.storedPath),
              strField(dl.title, 'YouTube Import'),
              'long-form',
            );
            return Response.json(result);
          }

          case 'findViralClips': {
            const asset = db.getMediaAsset(strField(body.assetId));
            if (!asset) {
              return Response.json({ error: 'Media asset not found.' }, { status: 404 });
            }
            const count = typeof body.desiredCount === 'number' ? body.desiredCount : 6;
            const orchestrator = makeOrchestrator();
            const candidates = await orchestrator.findViralClips(asset.transcriptJson, count);
            const defaultLookId = db.listEditingLooks()[0]?.id ?? 'look-staple';

            const savedClips = [];
            for (const cand of candidates) {
              const clipWords = asset.transcriptJson
                .filter((w) => w.startMs >= cand.startMs && w.endMs <= cand.endMs)
                .map((w) => ({
                  ...w,
                  startMs: w.startMs - cand.startMs,
                  endMs: w.endMs - cand.startMs,
                }));
              const reframeRes = await workerFetch('/reframe-track', {
                videoPath: asset.storedPath,
                startMs: cand.startMs,
                endMs: cand.endMs,
              });
              const clipDur = Math.max(1000, cand.endMs - cand.startMs);
              const edl = buildInitialEdlFromTranscript({
                words: clipWords,
                silences: [],
                sourceDurationMs: clipDur,
                aspectRatio: '9:16',
                lookId: defaultLookId,
              });
              edl.reframeTrack =
                (reframeRes.keyframes as EditDecisionList['reframeTrack'] | undefined) ?? [
                  { atMs: 0, xCenterNorm: 0.5 },
                ];

              savedClips.push(
                db.saveViralClip({
                  id: `clip-${crypto.randomUUID().slice(0, 8)}`,
                  assetId: asset.id,
                  title: cand.title,
                  openingHook: cand.openingHook,
                  rationale: cand.rationale,
                  startMs: cand.startMs,
                  endMs: cand.endMs,
                  viralityScore: cand.viralityScore,
                  hookScore: cand.hookScore,
                  flowScore: cand.flowScore,
                  valueScore: cand.valueScore,
                  aspectRatio: '9:16',
                  lookId: defaultLookId,
                  edl,
                  exportPath: null,
                  status: 'ready',
                }),
              );
            }
            return Response.json({ clips: savedClips });
          }

          case 'updateClipEdl': {
            const existing = db.getViralClip(strField(body.clipId));
            if (!existing) {
              return Response.json({ error: 'Clip not found.' }, { status: 404 });
            }
            const nextEdl = body.edl as EditDecisionList;
            const updated = db.saveViralClip({
              ...existing,
              aspectRatio: nextEdl.aspectRatio,
              lookId: nextEdl.lookId,
              edl: nextEdl,
            });
            return Response.json({ clip: updated });
          }

          case 'generateHookVariants': {
            const clip = db.getViralClip(strField(body.clipId));
            if (!clip) {
              return Response.json({ error: 'Clip not found.' }, { status: 404 });
            }
            const orchestrator = makeOrchestrator();
            const generated = await orchestrator.generateHookVariants(
              clip.title,
              clip.openingHook,
            );
            const saved = generated.map((g, i) =>
              db.saveHookVariant({
                id: `hv-${clip.id}-${i + 1}`,
                clipId: clip.id,
                label: g.label,
                hookAngle: g.hookAngle,
                hookText: g.hookText,
                subText: g.subText,
                isWinner: i === 0,
                exportPath: null,
              }),
            );
            return Response.json({ variants: saved });
          }

          case 'markHookWinner': {
            const cid = strField(body.clipId);
            db.markHookVariantWinner(cid, strField(body.variantId));
            return Response.json({
              variants: db.listHookVariants(cid),
            });
          }

          case 'repairAssetProxy': {
            const asset = db.getMediaAsset(strField(body.assetId));
            if (!asset) {
              return Response.json({ error: 'Media asset not found.' }, { status: 404 });
            }
            const ingestInfo = await workerFetch('/ingest', { videoPath: asset.storedPath });
            const repaired = db.createMediaAsset({
              ...asset,
              proxyPath: (ingestInfo.proxyPath as string | null) ?? asset.proxyPath,
              thumbnailWebpPath:
                (ingestInfo.thumbnailWebpPath as string | null) ?? asset.thumbnailWebpPath,
              filmstripWebpPath:
                (ingestInfo.filmstripWebpPath as string | null) ?? asset.filmstripWebpPath ?? null,
              waveformPeaks:
                (ingestInfo.waveformPeaks as number[] | undefined) ?? asset.waveformPeaks,
            });
            return Response.json({ asset: repaired });
          }

          case 'renderClip': {
            const clip = db.getViralClip(strField(body.clipId));
            if (!clip) {
              return Response.json({ error: 'Clip not found.' }, { status: 404 });
            }
            const asset = db.getMediaAsset(clip.assetId);
            if (!asset) {
              return Response.json({ error: 'Source asset not found.' }, { status: 404 });
            }
            const settings = db.getSettings();
            const seededLooks = db.listEditingLooks();
            const look = db.getEditingLook(clip.lookId) ?? seededLooks[0];
            /* v8 ignore next 3 */
            if (!look) {
              return Response.json({ error: 'No editing look configured.' }, { status: 400 });
            }

            const variantId = strField(body.variantId);
            const variant = variantId
              ? db.listHookVariants(clip.id).find((v) => v.id === variantId)
              : undefined;

            const safeSlug = clip.title
              .replace(/[^A-Za-z0-9_-]+/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 40);
            const suffix = variant ? `-${variant.label.replace(/\s+/g, '')}` : '';
            const outputFilename = `${safeSlug || clip.id}${suffix}.mp4`;

            const burnCaptions = body.burnCaptions !== false;
            const assContent = burnCaptions ? generateAssSubtitleScript(clip.edl, look) : null;
            const sourceSegments = clip.edl.segments.map((s) => ({
              startMs: clip.startMs + s.startMs,
              endMs: clip.startMs + s.endMs,
              keep: s.keep,
            }));
            const avgX =
              clip.edl.reframeTrack.reduce((acc, k) => acc + k.xCenterNorm, 0) /
              Math.max(1, clip.edl.reframeTrack.length);

            fs.mkdirSync(settings.exportDir, { recursive: true });
            const renderOut = await workerFetch('/render-clip', {
              videoPath: asset.storedPath,
              exportDir: settings.exportDir,
              outputFilename,
              aspectRatio: clip.edl.aspectRatio,
              xCenterNorm: avgX,
              segments: sourceSegments,
              assContent,
              hookHeadline:
                burnCaptions
                  ? (variant?.hookText ?? clip.edl.overlays[0]?.headline ?? null)
                  : null,
              hookSubheadline:
                burnCaptions
                  ? (variant?.subText ?? clip.edl.overlays[0]?.subheadline ?? null)
                  : null,
              sfxCues: clip.edl.sfxEnabled ? clip.edl.sfxCues : [],
              targetLufs: settings.targetLufs,
              useNvenc: settings.useNvenc,
            });

            const exportPath = strField(renderOut.exportPath);
            const srtPath = exportPath.replace(/\.mp4$/i, '.srt');
            const fcpxmlPath = exportPath.replace(/\.mp4$/i, '.fcpxml');
            fs.writeFileSync(srtPath, exportEdlToSrt(clip.edl, look.maxWordsPerLine), 'utf8');
            fs.writeFileSync(
              fcpxmlPath,
              exportEdlToFcpxml(clip.edl, clip.title, asset.storedPath, asset.fps),
              'utf8',
            );

            if (variant) {
              db.saveHookVariant({ ...variant, exportPath });
            } else {
              db.saveViralClip({ ...clip, exportPath, status: 'exported' });
            }

            return Response.json({ exportPath, srtPath, fcpxmlPath });
          }

          case 'generateScript': {
            const idea = strField(body.idea, 'New video idea');
            const format = strField(body.format, 'reel') as StudioScript['format'];
            const orchestrator = makeOrchestrator();
            const draft = await orchestrator.generateScript(idea, format);
            const saved = db.saveScript({
              id: `scr-${crypto.randomUUID().slice(0, 8)}`,
              format,
              ...draft,
            });
            return Response.json({ script: saved });
          }

          case 'saveCalendarItem': {
            const saved = db.saveCalendarItem(body.item as CalendarItem);
            return Response.json({ item: saved });
          }

          case 'deleteCalendarItem': {
            db.deleteCalendarItem(strField(body.id));
            return Response.json({ ok: true });
          }

          case 'analyzePerformance': {
            const incoming = Array.isArray(body.entries)
              ? (body.entries as PerformanceEntry[])
              : [];
            const orchestrator = makeOrchestrator();
            const analyzed = await orchestrator.analyzePerformance(incoming);
            const saved = analyzed.map((e) => db.savePerformanceEntry(e));
            return Response.json({ entries: saved });
          }

          case 'updateSettings': {
            if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
              await secrets.setGeminiApiKey(body.geminiApiKey);
            }
            const hasKey = await secrets.hasGeminiApiKey();
            const updated = db.updateSettings(
              (body.settings as Record<string, unknown> | undefined) ?? {},
              hasKey,
            );
            const maskedKey = await secrets.getMaskedGeminiApiKey();
            return Response.json({ settings: updated, maskedKey });
          }

          case 'clearGeminiKey': {
            await secrets.clearGeminiApiKey();
            const updated = db.updateSettings({}, false);
            return Response.json({ settings: updated, maskedKey: '' });
          }

          default:
            return Response.json({ error: `Unknown studio action: ${action}` }, { status: 400 });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected studio server error';
        return Response.json({ error: message }, { status: 400 });
      }
    },

    async handleUploadStatusGet(req: Request): Promise<Response> {
      const url = new URL(req.url);
      const jobId = url.searchParams.get('jobId') ?? '';
      const job = uploadJobs.get(jobId);
      if (!job) {
        return Response.json({ error: 'Upload job not found.' }, { status: 404 });
      }
      if (job.stage === 'ingesting' || job.stage === 'transcribing') {
        try {
          const workerState = await workerFetch(`/job-progress/${encodeURIComponent(jobId)}`);
          const wPct = typeof workerState.percent === 'number' ? workerState.percent : job.percent;
          const wLabel = typeof workerState.label === 'string' ? workerState.label : job.label;
          const wStage =
            typeof workerState.stage === 'string'
              ? (workerState.stage as UploadJobState['stage'])
              : job.stage;
          const merged: UploadJobState = {
            ...job,
            stage: wStage,
            percent: Math.max(job.percent, wPct),
            label: wLabel,
          };
          uploadJobs.set(jobId, merged);
          return Response.json(merged);
        } catch {
          return Response.json(job);
        }
      }
      return Response.json(job);
    },

    async handleFileUploadPost(req: Request): Promise<Response> {
      const originCheck = validateMutatingRequestOrigin(req);
      if (!originCheck.ok) {
        return Response.json({ error: originCheck.reason }, { status: 403 });
      }

      const jobId = req.headers.get('x-upload-job-id');
      try {
        setJobProgress(jobId, 'uploading', 36, 'Saving video file to local studio library...');
        const form = await req.formData();
        const file = form.get('file');
        if (
          !file ||
          typeof file !== 'object' ||
          !('name' in file) ||
          !('arrayBuffer' in file) ||
          typeof (file as { arrayBuffer: unknown }).arrayBuffer !== 'function'
        ) {
          setJobProgress(jobId, 'error', 100, 'Missing uploaded video file.', 'Missing uploaded video file.');
          return Response.json({ error: 'Missing uploaded video file.' }, { status: 400 });
        }
        const uploadFile = file as { name: string; arrayBuffer: () => Promise<ArrayBuffer> };

        fs.mkdirSync(mediaRootDir, { recursive: true });
        const safeName = sanitizeUuidFilename(uploadFile.name);
        const destPath = path.join(mediaRootDir, safeName);
        const buf = Buffer.from(await uploadFile.arrayBuffer());
        fs.writeFileSync(destPath, buf);

        const category = (form.get('category') as MediaCategory | null) ?? 'talking-head';
        const title = path.basename(uploadFile.name, path.extname(uploadFile.name));
        const result = await ingestVideoFile(destPath, title, category, jobId);
        setJobProgress(jobId, 'done', 100, `Ready! "${title}" processed locally.`);
        return Response.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected upload error.';
        setJobProgress(jobId, 'error', 100, 'Upload failed', message);
        return Response.json({ error: message }, { status: 500 });
      }
    },

    async handleStreamGet(req: Request): Promise<Response> {
      const url = new URL(req.url);
      const filePath = url.searchParams.get('path') ?? '';
      if (!filePath || !isPathUnderAllowedRoots(filePath, getAllowedRoots())) {
        return Response.json({ error: 'Forbidden media path.' }, { status: 403 });
      }
      if (!fs.existsSync(filePath)) {
        return Response.json({ error: 'Media file not found.' }, { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === '.webp'
          ? 'image/webp'
          : ext === '.mov'
            ? 'video/quicktime'
            : 'video/mp4';

      const range = req.headers.get('range');
      if (range && range.startsWith('bytes=')) {
        const [startStr, endStr] = range.replace('bytes=', '').split('-');
        const start = Math.max(0, parseInt(startStr || '0', 10));
        const end = endStr ? Math.min(stat.size - 1, parseInt(endStr, 10)) : stat.size - 1;
        const chunkLen = end - start + 1;
        const fd = fs.openSync(filePath, 'r');
        const chunk = Buffer.alloc(chunkLen);
        fs.readSync(fd, chunk, 0, chunkLen, start);
        fs.closeSync(fd);

        return new Response(chunk, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkLen),
            'Content-Type': mime,
          },
        });
      }

      const data = fs.readFileSync(filePath);
      return new Response(data, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
          'Content-Type': mime,
        },
      });
    },
  };
}
