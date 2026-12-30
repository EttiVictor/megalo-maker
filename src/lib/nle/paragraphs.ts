import type { EditDecisionList, SilenceInterval, WordTimestamp } from '@/types/studio';
import { buildInitialEdlFromTranscript } from './edl';

export interface ScriptParagraph {
  id: string;
  startMs: number;
  endMs: number;
  words: WordTimestamp[];
  allCut: boolean;
}

export function groupWordsIntoParagraphs(
  words: WordTimestamp[],
  pauseGapMs = 650,
): ScriptParagraph[] {
  if (words.length === 0) {
    return [];
  }

  const paragraphs: ScriptParagraph[] = [];
  let bucket: WordTimestamp[] = [];

  const flushBucket = () => {
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    /* v8 ignore next */
    if (!first || !last) return;
    paragraphs.push({
      id: `para-${paragraphs.length + 1}`,
      startMs: first.startMs,
      endMs: last.endMs,
      words: bucket,
      allCut: bucket.every((w) => Boolean(w.cut)),
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i += 1) {
    const cur = words[i];
    /* v8 ignore next */
    if (!cur) continue;
    const prev = bucket[bucket.length - 1];

    if (prev) {
      const gap = cur.startMs - prev.endMs;
      const prevEndsSentence = /[.?!]["']?$/.test(prev.word);
      if (gap >= pauseGapMs || (bucket.length >= 28 && prevEndsSentence)) {
        flushBucket();
      }
    }
    bucket.push(cur);
  }

  if (bucket.length > 0) {
    flushBucket();
  }

  return paragraphs;
}

export function toggleParagraphCutInEdl(
  edl: EditDecisionList,
  wordIds: string[],
): EditDecisionList {
  const targetSet = new Set(wordIds);
  const targets = edl.words.filter((w) => targetSet.has(w.id));
  const shouldCut = !targets.every((w) => Boolean(w.cut));

  const updatedWords: WordTimestamp[] = edl.words.map((w) =>
    targetSet.has(w.id)
      ? {
          ...w,
          cut: shouldCut,
          reason: shouldCut ? 'manual' : undefined,
        }
      : w,
  );

  const preservedSilences: SilenceInterval[] = edl.segments
    .filter((s) => !s.keep && s.reason === 'silence')
    .map((s) => ({ startMs: Math.max(0, s.startMs - 60), endMs: s.endMs + 60 }));

  const rebuilt = buildInitialEdlFromTranscript({
    words: updatedWords,
    silences: preservedSilences,
    sourceDurationMs: edl.sourceDurationMs,
    aspectRatio: edl.aspectRatio,
    lookId: edl.lookId,
  });

  return {
    ...edl,
    words: updatedWords,
    segments: rebuilt.segments,
  };
}

export function findActiveWordId(words: WordTimestamp[], currentMs: number): string | null {
  for (const w of words) {
    if (currentMs >= w.startMs && currentMs <= w.endMs) {
      return w.id;
    }
  }
  return null;
}

export function findNextKeptTimeMs(edl: EditDecisionList, currentMs: number): number | null {
  for (let i = 0; i < edl.segments.length; i += 1) {
    const seg = edl.segments[i];
    /* v8 ignore next */
    if (!seg) continue;
    if (currentMs >= seg.startMs && currentMs < seg.endMs) {
      if (seg.keep) {
        return null;
      }
      const nextKept = edl.segments.slice(i + 1).find((s) => s.keep && s.endMs > s.startMs);
      return nextKept ? nextKept.startMs : edl.sourceDurationMs;
    }
  }
  return null;
}
