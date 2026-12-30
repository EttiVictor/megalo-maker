import { describe, expect, it } from 'vitest';
import {
  buildInitialEdlFromTranscript,
  calculateKeptDurationMs,
  exportEdlToFcpxml,
  exportEdlToSrt,
  mapSourceMsToTimelineMs,
  toggleWordCutInEdl,
} from '@/lib/nle/edl';
import {
  createCommandHistory,
  createToggleWordCommand,
  createApplyLookCommand,
  createSetAspectRatioCommand,
} from '@/lib/nle/history';
import { buildCaptionLines, generateAssSubtitleScript } from '@/lib/nle/captions';
import { scheduleRotatedSfx } from '@/lib/nle/sfx';
import { getSafeZoneGeometry } from '@/lib/nle/safeZones';
import type { EditingLook, WordTimestamp } from '@/types/studio';

const sampleWords: WordTimestamp[] = [
  { id: 'w1', word: 'Um', startMs: 0, endMs: 300, confidence: 0.9, cut: true, reason: 'filler' },
  { id: 'w2', word: 'stop', startMs: 1200, endMs: 1500, confidence: 0.99 },
  { id: 'w3', word: 'wasting', startMs: 1500, endMs: 1900, confidence: 0.98 },
  { id: 'w4', word: 'your', startMs: 1900, endMs: 2150, confidence: 0.99 },
  { id: 'w5', word: 'best', startMs: 2150, endMs: 2450, confidence: 0.99 },
  { id: 'w6', word: 'hooks.', startMs: 2450, endMs: 2950, confidence: 0.99 },
];

const sampleLook: EditingLook = {
  id: 'look-staple',
  name: 'STAPLE',
  category: 'Talking head',
  description: 'Signature look',
  fontFamily: 'Inter',
  fontSizePx: 62,
  primaryTextHex: '#FFFFFF',
  highlightTextHex: '#FACC15',
  strokeHex: '#0F172A',
  backgroundPillHex: '#0F172A99',
  captionPosition: 'lower-third',
  maxWordsPerLine: 3,
  pacingTightness: 'tight',
  sfxIntensity: 'subtle',
};

describe('NLE non-destructive engine', () => {
  it('builds non-destructive EDL cutting filler words and silences and computes exact kept ms', () => {
    const edl = buildInitialEdlFromTranscript({
      words: sampleWords,
      silences: [{ startMs: 300, endMs: 1200 }],
      sourceDurationMs: 3200,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    expect(edl.segments.some((s) => !s.keep)).toBe(true);
    const keptMs = calculateKeptDurationMs(edl);
    expect(keptMs).toBeLessThan(3200);
    expect(keptMs).toBeGreaterThan(1500);

    const toggled = toggleWordCutInEdl(edl, 'w1');
    expect(toggled.words.find((w) => w.id === 'w1')?.cut).toBe(false);
    expect(calculateKeptDurationMs(toggled)).toBeGreaterThan(keptMs);

    const toggledBack = toggleWordCutInEdl(toggled, 'w1');
    expect(toggledBack.words.find((w) => w.id === 'w1')?.cut).toBe(true);
    expect(mapSourceMsToTimelineMs(edl, 99999)).toBe(keptMs);
    expect(mapSourceMsToTimelineMs(edl, 0)).toBe(0);
  });

  it('exports valid SRT captions and FCPXML timelines for DaVinci Resolve / Premiere handoff', () => {
    const edl = buildInitialEdlFromTranscript({
      words: sampleWords,
      silences: [],
      sourceDurationMs: 3200,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    const srt = exportEdlToSrt(edl, 3);
    expect(srt).toContain('1\n00:00:00,900 --> 00:00:01,850');
    expect(srt).toContain('stop wasting your');
    expect(srt).not.toContain('Um');

    const xml = exportEdlToFcpxml(edl, 'My Clip & <Friends>', 'C:\\media\\raw.mp4', 30);
    expect(xml).toContain('<!DOCTYPE fcpxml>');
    expect(xml).toContain('My Clip &amp; &lt;Friends&gt;');
    expect(xml).toContain('<asset-clip');

    const xmlSquare = exportEdlToFcpxml({ ...edl, aspectRatio: '1:1' }, 'Square', 'C:\\raw.mp4');
    const xmlWide = exportEdlToFcpxml({ ...edl, aspectRatio: '16:9' }, 'Wide', 'C:\\raw.mp4');
    expect(xmlSquare).toContain('width="1080" height="1080"');
    expect(xmlWide).toContain('width="1920" height="1080"');
  });

  it('executes undo and redo commands deterministically via Command Pattern history stack', () => {
    const initial = buildInitialEdlFromTranscript({
      words: sampleWords,
      silences: [],
      sourceDurationMs: 3200,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    const history = createCommandHistory(initial);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toEqual(initial);
    expect(history.redo()).toEqual(initial);

    history.execute(createToggleWordCommand('w2'));
    expect(history.getState().words.find((w) => w.id === 'w2')?.cut).toBe(true);
    expect(history.canUndo()).toBe(true);

    history.execute(createApplyLookCommand('look-hormozi'));
    expect(history.getState().lookId).toBe('look-hormozi');

    history.undo();
    expect(history.getState().lookId).toBe('look-staple');
    expect(history.canRedo()).toBe(true);

    history.redo();
    expect(history.getState().lookId).toBe('look-hormozi');

    history.execute(createSetAspectRatioCommand('16:9'));
    expect(history.getState().aspectRatio).toBe('16:9');
  });

  it('generates word-highlighted ASS karaoke subtitle scripts respecting Look position and colors', () => {
    const edl = buildInitialEdlFromTranscript({
      words: sampleWords,
      silences: [],
      sourceDurationMs: 3200,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    const lines = buildCaptionLines(edl.words, 3);
    expect(lines).toHaveLength(2);

    const assLower = generateAssSubtitleScript(edl, sampleLook);
    expect(assLower).toContain('[Script Info]');
    expect(assLower).toContain('PlayResX: 1080');
    expect(assLower).toContain('PlayResY: 1920');
    expect(assLower).toContain('Dialogue:');

    const assCenter = generateAssSubtitleScript(
      { ...edl, aspectRatio: '1:1' },
      { ...sampleLook, captionPosition: 'center' },
    );
    const assUpper = generateAssSubtitleScript(
      { ...edl, aspectRatio: '16:9' },
      { ...sampleLook, captionPosition: 'upper-third' },
    );
    expect(assCenter).toContain('PlayResY: 1080');
    expect(assUpper).toContain('PlayResX: 1920');
  });

  it('schedules rotated SFX cues without repeating the same sound file twice in a row', () => {
    const cues = scheduleRotatedSfx({
      eventTimestampsMs: [0, 1800, 4200, 7500, 11000],
      intensity: 'dynamic',
      baseGainDb: -16,
    });

    expect(cues).toHaveLength(5);
    for (let i = 1; i < cues.length; i += 1) {
      expect(cues[i]?.file).not.toBe(cues[i - 1]?.file);
    }
    expect(cues.every((c) => c.gainDb <= -14)).toBe(true);

    expect(
      scheduleRotatedSfx({ eventTimestampsMs: [0, 1000], intensity: 'off', baseGainDb: -16 }),
    ).toEqual([]);

    const subtleCues = scheduleRotatedSfx({
      eventTimestampsMs: [0, 1000, 6000],
      intensity: 'subtle',
      baseGainDb: -8,
    });
    expect(subtleCues).toHaveLength(2);
    expect(subtleCues[0]?.gainDb).toBe(-14);
  });

  it('returns accurate safe-zone overlay coordinates for TikTok, Instagram Reels, and YouTube Shorts', () => {
    const tiktok = getSafeZoneGeometry('tiktok');
    const reels = getSafeZoneGeometry('reels');
    const shorts = getSafeZoneGeometry('shorts');

    expect(tiktok.rightSidebarPct).toBeGreaterThan(10);
    expect(reels.bottomCaptionPct).toBeGreaterThan(15);
    expect(shorts.topHeaderPct).toBeGreaterThan(5);
  });
});
