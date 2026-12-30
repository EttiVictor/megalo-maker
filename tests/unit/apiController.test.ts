import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudioDb } from '@/lib/db';
import { createSecretsStore } from '@/lib/secrets';
import { createStudioApiHandler } from '@/lib/apiController';

function makeTestSetup(options?: { failHealth?: boolean; failDownload?: boolean }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megalo-api-'));
  const mediaDir = path.join(tmpDir, 'media');
  const exportDir = path.join(tmpDir, 'exports');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(exportDir, { recursive: true });

  const sampleVideo = path.join(mediaDir, 'sample.mp4');
  const sampleMov = path.join(mediaDir, 'sample.mov');
  const sampleWebp = path.join(mediaDir, 'thumb.webp');
  fs.writeFileSync(sampleVideo, Buffer.from('00000018667479706d703432', 'hex'));
  fs.writeFileSync(sampleMov, Buffer.from('000000186674797071742020', 'hex'));
  fs.writeFileSync(sampleWebp, Buffer.from('52494646', 'hex'));

  const db = createStudioDb(':memory:');
  db.updateSettings({ exportDir });

  const secrets = createSecretsStore({
    storageDir: path.join(tmpDir, 'secrets'),
    cipher: {
      encrypt: async (p) => Buffer.from(p, 'utf8').toString('base64'),
      decrypt: async (c) => Buffer.from(c, 'base64').toString('utf8'),
    },
  });

  const handler = createStudioApiHandler({
    db,
    secrets,
    mediaRootDir: mediaDir,
    allowedStreamRoots: [mediaDir, exportDir],
    workerFetch: async (endpoint, body) => {
      if (endpoint === '/health') {
        if (options?.failHealth) {
          throw new Error('worker offline');
        }
        return {
          status: 'ok',
          cudaAvailable: true,
          gpuName: 'Mock CUDA GPU',
          nvencAvailable: true,
        };
      }
      if (endpoint === '/ingest') {
        return {
          durationMs: 42000,
          width: 1920,
          height: 1080,
          fps: 30,
          isVfr: false,
          proxyPath: null,
          thumbnailWebpPath: null,
          waveformPeaks: [0.3, 0.9, 0.5],
        };
      }
      if (endpoint === '/transcribe') {
        return {
          words: [
            { id: 'w1', word: 'Um', startMs: 0, endMs: 280, confidence: 0.85 },
            { id: 'w2', word: 'Stop', startMs: 700, endMs: 1100, confidence: 0.99 },
            { id: 'w3', word: 'wasting', startMs: 1100, endMs: 1550, confidence: 0.99 },
            { id: 'w4', word: 'hooks', startMs: 1550, endMs: 2050, confidence: 0.99 },
            { id: 'w5', word: 'today', startMs: 2050, endMs: 2550, confidence: 0.99 },
            { id: 'w6', word: 'friends.', startMs: 2550, endMs: 3100, confidence: 0.99 },
          ],
          silences: [{ startMs: 280, endMs: 700 }],
        };
      }
      if (endpoint === '/reframe-track') {
        return { keyframes: [{ atMs: 0, xCenterNorm: 0.52 }] };
      }
      if (endpoint === '/render-clip') {
        const out = path.join(exportDir, String(body?.outputFilename ?? 'out.mp4'));
        fs.writeFileSync(out, 'mp4data');
        return { exportPath: out, bytes: 7 };
      }
      if (endpoint === '/download-url') {
        if (options?.failDownload) {
          throw new Error('yt-dlp network error');
        }
        const dl = path.join(mediaDir, 'yt-dl.mp4');
        fs.writeFileSync(dl, 'ytdata');
        return { storedPath: dl, title: 'YouTube Long Form' };
      }
      return {};
    },
    aiPromptRunner: async () => {
      throw new Error('use deterministic local engine in unit tests');
    },
  });

  return { tmpDir, mediaDir, exportDir, sampleVideo, sampleMov, sampleWebp, db, handler };
}

describe('Studio API Controller & Byte-Range Streamer', () => {
  it('returns full studio snapshot on GET (both online & offline worker) and enforces loopback Origin on POST', async () => {
    const { tmpDir, db, handler } = makeTestSetup();
    const offline = makeTestSetup({ failHealth: true });
    try {
      const snapRes = await handler.handleStudioGet();
      expect(snapRes.status).toBe(200);
      const snap = (await snapRes.json()) as {
        brandNodes: unknown[];
        looks: unknown[];
        workerHealth: { gpuName: string };
      };
      expect(snap.brandNodes).toHaveLength(11);
      expect(snap.looks).toHaveLength(8);
      expect(snap.workerHealth.gpuName).toContain('Mock CUDA GPU');

      const offlineSnap = (await (await offline.handler.handleStudioGet()).json()) as {
        workerHealth: { status: string };
      };
      expect(offlineSnap.workerHealth.status).toBe('offline');

      const blocked = await handler.handleStudioPost(
        new Request('http://127.0.0.1:3000/api/studio', {
          method: 'POST',
          headers: { origin: 'https://evil.site', 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'updateBrandNode', id: 'bb-about', bullets: ['hi'] }),
        }),
      );
      expect(blocked.status).toBe(403);
    } finally {
      db.close();
      offline.db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.rmSync(offline.tmpDir, { recursive: true, force: true });
    }
  });

  it('executes end-to-end video ingest, Gling rough-cut, OpusClip viral scan, 4x hooks, and NVENC export', async () => {
    const { tmpDir, sampleVideo, db, handler } = makeTestSetup();
    const post = (payload: Record<string, unknown>) =>
      handler.handleStudioPost(
        new Request('http://127.0.0.1:3000/api/studio', {
          method: 'POST',
          headers: { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      );

    try {
      const ingestRes = await post({
        action: 'ingestLocalPath',
        filePath: sampleVideo,
        title: 'Raw Talking Head',
        category: 'talking-head',
      });
      expect(ingestRes.status).toBe(200);
      const { asset, roughClip } = (await ingestRes.json()) as {
        asset: { id: string };
        roughClip: { id: string };
      };

      const opusRes = await post({
        action: 'findViralClips',
        assetId: asset.id,
        desiredCount: 3,
      });
      expect(opusRes.status).toBe(200);

      const hookRes = await post({
        action: 'generateHookVariants',
        clipId: roughClip.id,
      });
      expect(hookRes.status).toBe(200);
      const { variants } = (await hookRes.json()) as { variants: Array<{ id: string }> };

      expect(
        (await post({ action: 'markHookWinner', clipId: roughClip.id, variantId: variants[0]?.id }))
          .status,
      ).toBe(200);

      const currentClip = db.getViralClip(roughClip.id);
      if (currentClip) {
        await post({
          action: 'updateClipEdl',
          clipId: roughClip.id,
          edl: { ...currentClip.edl, sfxEnabled: false },
        });
      }

      // Render both variant clip AND base clip
      expect(
        (await post({ action: 'renderClip', clipId: roughClip.id, variantId: variants[0]?.id }))
          .status,
      ).toBe(200);
      const baseRender = await post({ action: 'renderClip', clipId: roughClip.id });
      expect(baseRender.status).toBe(200);

      expect(
        (
          await post({
            action: 'ingestYoutubeUrl',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          })
        ).status,
      ).toBe(200);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates all 400/403/404 error paths, uploads, and MIME/Byte-Range streaming modes', async () => {
    const { tmpDir, mediaDir, sampleVideo, sampleMov, sampleWebp, db, handler } = makeTestSetup({
      failDownload: true,
    });
    const post = (payload: Record<string, unknown>) =>
      handler.handleStudioPost(
        new Request('http://127.0.0.1:3000/api/studio', {
          method: 'POST',
          headers: { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      );

    try {
      expect((await post({ action: 'ingestLocalPath', filePath: 'C:\\Windows\\win.ini' })).status).toBe(400);
      expect((await post({ action: 'findViralClips', assetId: 'missing' })).status).toBe(404);
      expect((await post({ action: 'updateClipEdl', clipId: 'missing', edl: {} })).status).toBe(404);
      expect((await post({ action: 'generateHookVariants', clipId: 'missing' })).status).toBe(404);
      expect((await post({ action: 'renderClip', clipId: 'missing' })).status).toBe(404);

      // Orphan clip whose assetId doesn't exist -> 404
      db.saveViralClip({
        id: 'orphan-clip',
        assetId: 'missing-asset',
        title: '!!!',
        openingHook: 'hook',
        rationale: 'r',
        startMs: 0,
        endMs: 1000,
        viralityScore: 80,
        hookScore: 80,
        flowScore: 80,
        valueScore: 80,
        aspectRatio: '9:16',
        lookId: 'look-staple',
        edl: {
          version: 1,
          sourceDurationMs: 1000,
          aspectRatio: '9:16',
          lookId: 'look-staple',
          loudnessTargetLufs: -14,
          sfxEnabled: true,
          segments: [],
          words: [],
          overlays: [],
          sfxCues: [],
          reframeTrack: [],
        },
        exportPath: null,
        status: 'ready',
      });
      expect((await post({ action: 'renderClip', clipId: 'orphan-clip' })).status).toBe(404);

      // Worker exception caught cleanly -> 400
      expect(
        (
          await post({
            action: 'ingestYoutubeUrl',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          })
        ).status,
      ).toBe(400);

      expect(
        (await post({ action: 'updateBrandNode', id: 'bb-about', bullets: ['Creator'] })).status,
      ).toBe(200);
      expect((await post({ action: 'saveLook', look: db.listEditingLooks()[0] })).status).toBe(200);
      expect(
        (await post({ action: 'generateScript', idea: 'Local Video Editing', format: 'reel' }))
          .status,
      ).toBe(200);

      expect(
        (
          await post({
            action: 'saveCalendarItem',
            item: {
              id: 'cal-99',
              dateIso: '2026-12-31',
              title: 'NYE Reel',
              itemType: 'reel',
              status: 'ready',
              linkedId: null,
            },
          })
        ).status,
      ).toBe(200);
      expect((await post({ action: 'deleteCalendarItem', id: 'cal-99' })).status).toBe(200);

      expect(
        (
          await post({
            action: 'analyzePerformance',
            entries: [
              {
                id: 'pe-1',
                title: 'Viral Reel',
                platform: 'reels',
                views: 88000,
                likes: 4100,
                saves: 1900,
                retentionPct: 79,
                tier: 'hit',
                nextStep: '',
                publishedDate: '2026-12-25',
              },
            ],
          })
        ).status,
      ).toBe(200);

      expect(
        (
          await post({
            action: 'updateSettings',
            settings: { aiProvider: 'gemini' },
            geminiApiKey: 'AIzaSyTestLocalOnlyKey123456',
          })
        ).status,
      ).toBe(200);
      expect((await post({ action: 'updateSettings', settings: { aiProvider: 'agy' } })).status).toBe(200);
      expect((await post({ action: 'clearGeminiKey' })).status).toBe(200);

      // Upload Origin guard + missing file + valid upload
      const forbiddenUpload = await handler.handleFileUploadPost(
        new Request('http://127.0.0.1:3000/api/upload', { method: 'POST' }),
      );
      expect(forbiddenUpload.status).toBe(403);

      const emptyUpload = await handler.handleFileUploadPost({
        method: 'POST',
        headers: new Headers({ origin: 'http://127.0.0.1:3000' }),
        formData: async () => ({ get: () => null }),
      } as unknown as Request);
      expect(emptyUpload.status).toBe(400);

      const validUpload = await handler.handleFileUploadPost({
        method: 'POST',
        headers: new Headers({ origin: 'http://127.0.0.1:3000', 'x-upload-job-id': 'job-qa-1' }),
        formData: async () => ({
          get: (k: string) =>
            k === 'file'
              ? { name: 'upload.mp4', arrayBuffer: async () => Buffer.from('mp4bytes').buffer }
              : null,
        }),
      } as unknown as Request);
      expect(validUpload.status).toBe(200);

      const jobStatusRes = await handler.handleUploadStatusGet(
        new Request('http://127.0.0.1:3000/api/upload?jobId=job-qa-1'),
      );
      expect(jobStatusRes.status).toBe(200);
      expect(((await jobStatusRes.json()) as { stage: string }).stage).toBe('done');

      const missingJobRes = await handler.handleUploadStatusGet(
        new Request('http://127.0.0.1:3000/api/upload?jobId=does-not-exist'),
      );
      expect(missingJobRes.status).toBe(404);

      // Live worker /job-progress/{jobId} merge & fallback while upload is ingesting/transcribing
      let releaseIngest!: () => void;
      const ingestPaused = new Promise<void>((resolve) => {
        releaseIngest = resolve;
      });
      let progressMode: 'full' | 'sparse' | 'fail' = 'full';
      const progressHandler = createStudioApiHandler({
        db,
        secrets: createSecretsStore({
          storageDir: path.join(tmpDir, 's-prog'),
          cipher: { encrypt: async (x) => x, decrypt: async (x) => x },
        }),
        mediaRootDir: mediaDir,
        allowedStreamRoots: [mediaDir],
        workerFetch: async (ep) => {
          if (ep === '/ingest') {
            await ingestPaused;
            return {
              durationMs: 12000,
              width: 1920,
              height: 1080,
              fps: 30,
              isVfr: false,
              proxyPath: sampleVideo,
              thumbnailWebpPath: sampleWebp,
              filmstripWebpPath: sampleWebp,
              waveformPeaks: [0.2, 0.8],
              reframeTrack: [{ atMs: 0, xCenterNorm: 0.5 }],
            };
          }
          if (ep.startsWith('/job-progress/')) {
            if (progressMode === 'fail') {
              throw new Error('worker-poll-timeout');
            }
            if (progressMode === 'sparse') {
              return {};
            }
            return {
              stage: 'transcribing',
              percent: 72,
              label: 'Transcribing audio (0:08 / 0:12)...',
            };
          }
          return {
            words: [
              { id: 'w1', word: 'Hello', startMs: 0, endMs: 500, confidence: 0.99 },
            ],
            language: 'en',
          };
        },
        aiPromptRunner: async () => {
          throw new Error('deterministic-unit-test');
        },
      });
      const inFlightUpload = progressHandler.handleFileUploadPost({
        method: 'POST',
        headers: new Headers({ origin: 'http://127.0.0.1:3000', 'x-upload-job-id': 'job-live-1' }),
        formData: async () => ({
          get: (k: string) =>
            k === 'file'
              ? { name: 'live.mp4', arrayBuffer: async () => Buffer.from('mp4bytes').buffer }
              : null,
        }),
      } as unknown as Request);

      // Allow handleFileUploadPost to reach /ingest
      await new Promise((r) => setTimeout(r, 25));
      const liveMerged = await progressHandler.handleUploadStatusGet(
        new Request('http://127.0.0.1:3000/api/upload?jobId=job-live-1'),
      );
      expect(liveMerged.status).toBe(200);
      const mergedJson = (await liveMerged.json()) as { percent: number; stage: string };
      expect(mergedJson.percent).toBe(72);
      expect(mergedJson.stage).toBe('transcribing');

      // Exercise sparse worker-progress payload (omitted fields keep existing job values)
      progressMode = 'sparse';
      const liveSparse = await progressHandler.handleUploadStatusGet(
        new Request('http://127.0.0.1:3000/api/upload?jobId=job-live-1'),
      );
      expect(liveSparse.status).toBe(200);
      expect(((await liveSparse.json()) as { percent: number }).percent).toBe(72);

      // Exercise worker-poll catch fallback cleanly
      progressMode = 'fail';
      const liveFallback = await progressHandler.handleUploadStatusGet(
        new Request('http://127.0.0.1:3000/api/upload?jobId=job-live-1'),
      );
      expect(liveFallback.status).toBe(200);
      expect(((await liveFallback.json()) as { percent: number }).percent).toBe(72);

      releaseIngest();
      expect((await inFlightUpload).status).toBe(200);

      const failingUpload = await handler.handleFileUploadPost({
        method: 'POST',
        headers: new Headers({ origin: 'http://127.0.0.1:3000', 'x-upload-job-id': 'job-qa-err' }),
        formData: async () => ({
          get: (k: string) =>
            k === 'file'
              ? { name: 'virus.exe', arrayBuffer: async () => Buffer.from('bad').buffer }
              : null,
        }),
      } as unknown as Request);
      expect(failingUpload.status).toBe(500);

      // Stream GET variations: mp4, mov, webp, open-ended range, missing 404, forbidden 403
      expect(
        (
          await handler.handleStreamGet(
            new Request(`http://127.0.0.1:3000/api/stream?path=${encodeURIComponent(sampleMov)}`),
          )
        ).headers.get('Content-Type'),
      ).toBe('video/quicktime');

      expect(
        (
          await handler.handleStreamGet(
            new Request(`http://127.0.0.1:3000/api/stream?path=${encodeURIComponent(sampleWebp)}`),
          )
        ).headers.get('Content-Type'),
      ).toBe('image/webp');

      const openEndedRange = await handler.handleStreamGet(
        new Request(`http://127.0.0.1:3000/api/stream?path=${encodeURIComponent(sampleVideo)}`, {
          headers: { range: 'bytes=2-' },
        }),
      );
      expect(openEndedRange.status).toBe(206);

      const missingFile = path.join(mediaDir, 'does-not-exist.mp4');
      expect(
        (
          await handler.handleStreamGet(
            new Request(`http://127.0.0.1:3000/api/stream?path=${encodeURIComponent(missingFile)}`),
          )
        ).status,
      ).toBe(404);

      expect(
        (
          await handler.handleStreamGet(
            new Request('http://127.0.0.1:3000/api/stream?path=C:\\Windows\\win.ini'),
          )
        ).status,
      ).toBe(403);

      expect((await post({ action: 'nonExistentAction' })).status).toBe(400);

      // Sparse worker & omitted optional fields branch test
      const sparseHandler = createStudioApiHandler({
        db,
        secrets: createSecretsStore({
          storageDir: path.join(tmpDir, 's2'),
          cipher: { encrypt: async (x) => x, decrypt: async (x) => x },
        }),
        mediaRootDir: mediaDir,
        allowedStreamRoots: [mediaDir],
        workerFetch: async (ep) =>
          ep === '/download-url' ? { storedPath: sampleVideo } : { exportPath: sampleVideo },
        aiPromptRunner: async () => {
          throw new Error('deterministic-unit-test');
        },
      });
      const sparsePost = (payload: Record<string, unknown>) =>
        sparseHandler.handleStudioPost(
          new Request('http://127.0.0.1:3000/api/studio', {
            method: 'POST',
            headers: { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        );
      const spIngest = await sparsePost({ action: 'ingestLocalPath', filePath: sampleVideo });
      expect(spIngest.status).toBe(200);
      const spData = (await spIngest.json()) as { asset: { id: string }; roughClip: { id: string } };
      // Repair existing asset proxy + 404 for missing asset
      expect((await sparsePost({ action: 'repairAssetProxy', assetId: spData.asset.id })).status).toBe(200);
      expect((await sparsePost({ action: 'repairAssetProxy', assetId: 'missing' })).status).toBe(404);

      // Render clip with punctuation-only title, unknown lookId, burnCaptions=false, and empty overlays
      const rc = db.getViralClip(spData.roughClip.id);
      if (rc) {
        db.saveViralClip({
          ...rc,
          title: '!!!',
          lookId: 'unknown-look',
          edl: { ...rc.edl, overlays: [], sfxEnabled: true },
        });
        expect(
          (await sparsePost({ action: 'renderClip', clipId: rc.id, burnCaptions: false })).status,
        ).toBe(200);
      }
      expect((await sparsePost({ action: 'findViralClips', assetId: spData.asset.id })).status).toBe(200);
      expect(
        (
          await sparsePost({
            action: 'ingestYoutubeUrl',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          })
        ).status,
      ).toBe(200);
      expect((await sparsePost({ action: 'generateScript' })).status).toBe(200);
      expect((await sparsePost({ action: 'analyzePerformance' })).status).toBe(200);
      expect((await sparsePost({ action: 'updateBrandNode' })).status).toBe(200);
      expect((await sparsePost({ action: 'updateSettings' })).status).toBe(200);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
