import { describe, expect, it } from 'vitest';
import {
  findActiveWordId,
  findNextKeptTimeMs,
  groupWordsIntoParagraphs,
  toggleParagraphCutInEdl,
} from '@/lib/nle/paragraphs';
import { buildInitialEdlFromTranscript } from '@/lib/nle/edl';
import type { WordTimestamp } from '@/types/studio';

const words: WordTimestamp[] = [
  { id: 'w1', word: 'Do', startMs: 0, endMs: 180, confidence: 0.99 },
  { id: 'w2', word: 'you', startMs: 190, endMs: 360, confidence: 0.99 },
  { id: 'w3', word: 'agree?', startMs: 370, endMs: 700, confidence: 0.99 },
  // 900ms pause starts a new paragraph
  { id: 'w4', word: 'Um', startMs: 1600, endMs: 1850, confidence: 0.88, cut: true, reason: 'filler' },
  { id: 'w5', word: 'here', startMs: 1900, endMs: 2200, confidence: 0.99 },
  { id: 'w6', word: 'is', startMs: 2220, endMs: 2400, confidence: 0.99 },
  { id: 'w7', word: 'why.', startMs: 2420, endMs: 2800, confidence: 0.99 },
];

describe('Gling-style paragraph grouping & skip-cuts playback logic', () => {
  it('groups transcript words into readable prose paragraphs split on natural pauses', () => {
    const paragraphs = groupWordsIntoParagraphs(words, 650);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]?.words.map((w) => w.word)).toEqual(['Do', 'you', 'agree?']);
    expect(paragraphs[1]?.words.map((w) => w.word)).toEqual(['Um', 'here', 'is', 'why.']);
    expect(paragraphs[0]?.allCut).toBe(false);
    expect(groupWordsIntoParagraphs([])).toEqual([]);
  });

  it('toggles cutting and restoring an entire paragraph in one action', () => {
    const edl = buildInitialEdlFromTranscript({
      words,
      silences: [{ startMs: 700, endMs: 1600 }],
      sourceDurationMs: 3000,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    const p1Ids = ['w1', 'w2', 'w3'];
    const cutP1 = toggleParagraphCutInEdl(edl, p1Ids);
    expect(cutP1.words.filter((w) => p1Ids.includes(w.id)).every((w) => w.cut)).toBe(true);

    // Calling again restores the entire paragraph
    const restoredP1 = toggleParagraphCutInEdl(cutP1, p1Ids);
    expect(restoredP1.words.filter((w) => p1Ids.includes(w.id)).every((w) => !w.cut)).toBe(true);
  });

  it('computes active spoken word and real-time skip-cuts jump targets cleanly', () => {
    const edl = buildInitialEdlFromTranscript({
      words,
      silences: [{ startMs: 700, endMs: 1600 }],
      sourceDurationMs: 3000,
      aspectRatio: '9:16',
      lookId: 'look-staple',
    });

    expect(findActiveWordId(words, 250)).toBe('w2');
    expect(findActiveWordId(words, 1100)).toBeNull();

    // Inside kept segment (0..700ms) -> no jump needed
    expect(findNextKeptTimeMs(edl, 250)).toBeNull();
    // Inside cut silence (760..1540ms) -> jumps forward to kept segment start after cut
    const jumpMs = findNextKeptTimeMs(edl, 1000);
    expect(jumpMs).not.toBeNull();
    expect(jumpMs).toBeGreaterThanOrEqual(1500);
    // Past end of timeline -> null
    expect(findNextKeptTimeMs(edl, 4000)).toBeNull();
  });
});
