import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudioDb } from '@/lib/db';
import type { EditDecisionList } from '@/types/studio';

const sampleEdl: EditDecisionList = {
  version: 1,
  sourceDurationMs: 45000,
  aspectRatio: '9:16',
  lookId: 'look-staple',
  loudnessTargetLufs: -14,
  sfxEnabled: true,
  segments: [{ id: 'seg-1', startMs: 0, endMs: 45000, keep: true, reason: 'keep' }],
  words: [{ id: 'w-1', word: 'Welcome', startMs: 0, endMs: 420, confidence: 0.99 }],
  overlays: [],
  sfxCues: [],
  reframeTrack: [{ atMs: 0, xCenterNorm: 0.5 }],
};

describe('SQLite studio database & repositories', () => {
  it('seeds 11 Brand Brain nodes, reopens existing file cleanly, and computes completion percentage', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'megalo-db-'));
    const dbFile = path.join(tmpDir, 'studio.db');
    const db = createStudioDb(dbFile);
    try {
      const nodes = db.listBrandBrainNodes();
      expect(nodes).toHaveLength(11);
      expect(db.getBrandBrainCompletionPct()).toBeGreaterThan(0);

      const first = nodes[0];
      if (!first) {
        throw new Error('Expected seeded brand brain node');
      }
      const updated = db.updateBrandBrainNode(first.id, [
        'I make long-form breakdowns and short-form vertical hooks.',
        'Direct, warm, zero-fluff teaching voice.',
      ]);
      expect(updated?.bullets).toHaveLength(2);
      expect(db.updateBrandBrainNode('non-existent', ['x'])).toBeNull();
    } finally {
      db.close();
    }

    // Reopen existing DB file to exercise already-seeded branches
    const reopened = createStudioDb(dbFile);
    try {
      expect(reopened.listBrandBrainNodes()).toHaveLength(11);
      expect(reopened.listEditingLooks()).toHaveLength(8);
    } finally {
      reopened.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('seeds 8 My Looks presets and supports creating & updating custom looks', () => {
    const db = createStudioDb(':memory:');
    try {
      const looks = db.listEditingLooks();
      expect(looks).toHaveLength(8);
      expect(looks.some((l) => l.name === 'STAPLE')).toBe(true);

      const custom = db.saveEditingLook({
        id: 'look-custom-neon',
        name: 'NEON HOOK',
        category: 'Short-form',
        description: 'Punchy electric cyan word highlights.',
        fontFamily: 'Inter',
        fontSizePx: 64,
        primaryTextHex: '#FFFFFF',
        highlightTextHex: '#38BDF8',
        strokeHex: '#0F172A',
        backgroundPillHex: '#0F172ACC',
        captionPosition: 'lower-third',
        maxWordsPerLine: 3,
        pacingTightness: 'tight',
        sfxIntensity: 'dynamic',
      });
      expect(custom.id).toBe('look-custom-neon');
      expect(db.listEditingLooks()).toHaveLength(9);
      expect(db.getEditingLook('look-custom-neon')?.highlightTextHex).toBe('#38BDF8');
      expect(db.getEditingLook('missing')).toBeNull();
    } finally {
      db.close();
    }
  });

  it('persists media assets, viral clips, and 4x hook variants with both null and populated paths', () => {
    const db = createStudioDb(':memory:');
    try {
      const asset = db.createMediaAsset({
        id: 'asset-1',
        title: 'Episode 12 Full Edit',
        originalFilename: 'ep12.mp4',
        storedPath: '/workspace/media/ep12.mp4',
        proxyPath: '/workspace/proxies/ep12-proxy.mp4',
        thumbnailWebpPath: '/workspace/proxies/ep12.webp',
        category: 'long-form',
        durationMs: 1800000,
        width: 1920,
        height: 1080,
        fps: 30,
        isVfr: true,
        transcriptJson: sampleEdl.words,
        waveformPeaks: [0.2, 0.8, 0.5],
      });
      expect(asset.isVfr).toBe(true);

      const assetNulls = db.createMediaAsset({
        id: 'asset-2',
        title: 'Raw Clip',
        originalFilename: 'raw.mov',
        storedPath: '/workspace/media/raw.mov',
        proxyPath: null,
        thumbnailWebpPath: null,
        category: 'talking-head',
        durationMs: 45000,
        width: 1080,
        height: 1920,
        fps: 60,
        isVfr: false,
        transcriptJson: [],
        waveformPeaks: [],
        createdAt: '2026-12-29T10:00:00.000Z',
      });
      expect(assetNulls.proxyPath).toBeNull();

      expect(db.listMediaAssets('long-form')).toHaveLength(1);
      expect(db.listMediaAssets()).toHaveLength(2);
      expect(db.getMediaAsset('asset-1')?.proxyPath).toContain('ep12-proxy.mp4');
      expect(db.getMediaAsset('asset-2')?.thumbnailWebpPath).toBeNull();
      expect(db.getMediaAsset('missing')).toBeNull();

      const clip = db.saveViralClip({
        id: 'clip-1',
        assetId: 'asset-1',
        title: 'Why 90% of hooks fail in 2 seconds',
        openingHook: 'Stop opening your videos with hey guys.',
        rationale: 'High contrast contrarian opening + concrete fix.',
        startMs: 120000,
        endMs: 165000,
        viralityScore: 94,
        hookScore: 96,
        flowScore: 91,
        valueScore: 95,
        aspectRatio: '9:16',
        lookId: 'look-staple',
        edl: sampleEdl,
        exportPath: '/workspace/exports/clip-1.mp4',
        status: 'exported',
        createdAt: '2026-12-29T10:05:00.000Z',
      });
      expect(clip.viralityScore).toBe(94);

      db.saveViralClip({
        id: 'clip-2',
        assetId: 'asset-1',
        title: 'Draft Clip',
        openingHook: 'Hook 2',
        rationale: 'Good story',
        startMs: 200000,
        endMs: 240000,
        viralityScore: 85,
        hookScore: 84,
        flowScore: 86,
        valueScore: 85,
        aspectRatio: '9:16',
        lookId: 'look-staple',
        edl: sampleEdl,
        exportPath: null,
        status: 'ready',
      });

      expect(db.listViralClips('asset-1')).toHaveLength(2);
      expect(db.listViralClips()).toHaveLength(2);
      expect(db.getViralClip('clip-1')?.exportPath).toContain('clip-1.mp4');
      expect(db.getViralClip('clip-2')?.exportPath).toBeNull();
      expect(db.getViralClip('missing')).toBeNull();

      db.saveHookVariant({
        id: 'hv-1',
        clipId: 'clip-1',
        label: 'Variant A',
        hookAngle: 'bold-claim',
        hookText: '$5,000 saved in 3 weeks',
        subText: 'Exact breakdown',
        isWinner: true,
        exportPath: '/workspace/exports/hv-1.mp4',
        createdAt: '2026-12-29T10:10:00.000Z',
      });
      db.saveHookVariant({
        id: 'hv-2',
        clipId: 'clip-1',
        label: 'Variant B',
        hookAngle: 'contrarian',
        hookText: 'Do NOT use this framework',
        subText: 'Do this instead',
        isWinner: false,
        exportPath: null,
      });

      db.markHookVariantWinner('clip-1', 'hv-2');
      const variants = db.listHookVariants('clip-1');
      expect(variants.find((v) => v.id === 'hv-2')?.isWinner).toBe(true);
      expect(variants.find((v) => v.id === 'hv-1')?.exportPath).toContain('hv-1.mp4');
      expect(db.listHookVariants()).toHaveLength(2);
    } finally {
      db.close();
    }
  });

  it('manages scripts, monthly calendar items, performance entries, and settings safely', () => {
    const db = createStudioDb(':memory:');
    try {
      const script = db.saveScript({
        id: 'scr-1',
        title: 'How Megalo Maker cuts my videos in 90 seconds',
        format: 'reel',
        hook: 'I stopped paying $50/mo for two AI video editors.',
        body: 'First it transcribes locally with faster-whisper...',
        cta: 'Comment STUDIO if you want the breakdown.',
        estimatedDurationSec: 45,
      });
      db.saveScript({
        id: 'scr-2',
        title: 'Explicit date script',
        format: 'carousel',
        hook: 'Slide 1',
        body: 'Slide 2',
        cta: 'Save this',
        estimatedDurationSec: 30,
        createdAt: '2026-12-29T12:00:00.000Z',
      });
      expect(db.listScripts('reel')).toHaveLength(1);
      expect(db.listScripts()).toHaveLength(2);

      db.saveCalendarItem({
        id: 'cal-1',
        dateIso: '2026-12-29',
        title: script.title,
        itemType: 'script',
        status: 'ready',
        linkedId: script.id,
      });
      db.saveCalendarItem({
        id: 'cal-2',
        dateIso: '2026-12-30',
        title: 'Unlinked Idea',
        itemType: 'reel',
        status: 'idea',
        linkedId: null,
      });
      expect(db.listCalendarItems('2026-12')).toHaveLength(2);
      expect(db.listCalendarItems()).toHaveLength(2);
      db.deleteCalendarItem('cal-1');
      expect(db.listCalendarItems('2026-12')).toHaveLength(1);

      const perf = db.savePerformanceEntry({
        id: 'perf-1',
        title: '3 editing mistakes killing retention',
        platform: 'reels',
        views: 118000,
        likes: 6400,
        saves: 2900,
        retentionPct: 74,
        tier: 'hit',
        nextStep: 'Film a Part 2 showing your caption preset.',
        publishedDate: '2026-12-20',
      });
      expect(perf.tier).toBe('hit');
      expect(db.listPerformanceEntries()).toHaveLength(1);

      const defaults = db.getSettings();
      expect(defaults.aiProvider).toBe('agy');
      expect(defaults.useNvenc).toBe(true);

      const updated = db.updateSettings(
        {
          aiProvider: 'gemini',
          whisperModel: 'medium',
          useNvenc: false,
        },
        true,
      );
      expect(updated.aiProvider).toBe('gemini');
      expect(updated.useNvenc).toBe(false);
      expect(updated.hasGeminiKey).toBe(true);
    } finally {
      db.close();
    }
  });
});
