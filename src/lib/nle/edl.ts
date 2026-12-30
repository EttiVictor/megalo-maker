import type {
  AspectRatio,
  EditDecisionList,
  EdlSegment,
  SilenceInterval,
  WordTimestamp,
} from '@/types/studio';

export interface BuildEdlInput {
  words: WordTimestamp[];
  silences: SilenceInterval[];
  sourceDurationMs: number;
  aspectRatio: AspectRatio;
  lookId: string;
}

interface CutRange {
  startMs: number;
  endMs: number;
  reason: 'silence' | 'filler' | 'bad-take' | 'manual';
}

function rebuildSegmentsFromWordsAndSilences(
  words: WordTimestamp[],
  silences: SilenceInterval[],
  sourceDurationMs: number,
): EdlSegment[] {
  const totalMs = Math.max(
    Math.round(sourceDurationMs),
    words.reduce((acc, w) => Math.max(acc, Math.round(w.endMs)), 0),
    100,
  );

  const rawCuts: CutRange[] = [];

  for (const w of words) {
    if (w.cut) {
      rawCuts.push({
        startMs: Math.max(0, Math.round(w.startMs)),
        endMs: Math.min(totalMs, Math.round(w.endMs)),
        reason: w.reason ?? 'manual',
      });
    }
  }

  for (const s of silences) {
    const dur = s.endMs - s.startMs;
    if (dur >= 350) {
      rawCuts.push({
        startMs: Math.max(0, Math.round(s.startMs + 60)),
        endMs: Math.min(totalMs, Math.round(s.endMs - 60)),
        reason: 'silence',
      });
    }
  }

  rawCuts.sort((a, b) => a.startMs - b.startMs);

  const merged: CutRange[] = [];
  for (const cut of rawCuts) {
    if (cut.endMs <= cut.startMs) {
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev && cut.startMs <= prev.endMs + 40) {
      prev.endMs = Math.max(prev.endMs, cut.endMs);
    } else {
      merged.push({ ...cut });
    }
  }

  const segments: EdlSegment[] = [];
  let cursor = 0;
  let idx = 1;

  for (const cut of merged) {
    if (cut.startMs > cursor) {
      segments.push({
        id: `seg-${idx++}`,
        startMs: cursor,
        endMs: cut.startMs,
        keep: true,
        reason: 'keep',
      });
    }
    segments.push({
      id: `seg-${idx++}`,
      startMs: cut.startMs,
      endMs: cut.endMs,
      keep: false,
      reason: cut.reason,
    });
    cursor = cut.endMs;
  }

  if (cursor < totalMs) {
    segments.push({
      id: `seg-${idx++}`,
      startMs: cursor,
      endMs: totalMs,
      keep: true,
      reason: 'keep',
    });
  }

  return segments;
}

export function buildInitialEdlFromTranscript(input: BuildEdlInput): EditDecisionList {
  const normalizedWords = input.words.map((w) => ({
    ...w,
    startMs: Math.round(w.startMs),
    endMs: Math.round(w.endMs),
  }));

  const segments = rebuildSegmentsFromWordsAndSilences(
    normalizedWords,
    input.silences,
    input.sourceDurationMs,
  );

  return {
    version: 1,
    sourceDurationMs: Math.round(input.sourceDurationMs),
    aspectRatio: input.aspectRatio,
    lookId: input.lookId,
    loudnessTargetLufs: -14,
    sfxEnabled: true,
    segments,
    words: normalizedWords,
    overlays: [],
    sfxCues: [],
    reframeTrack: [{ atMs: 0, xCenterNorm: 0.5 }],
  };
}

export function toggleWordCutInEdl(edl: EditDecisionList, wordId: string): EditDecisionList {
  const updatedWords = edl.words.map((w) =>
    w.id === wordId
      ? {
          ...w,
          cut: !w.cut,
          reason: (!w.cut ? 'manual' : undefined) as WordTimestamp['reason'],
        }
      : w,
  );

  const preservedSilences: SilenceInterval[] = edl.segments
    .filter((s) => !s.keep && s.reason === 'silence')
    .map((s) => ({ startMs: Math.max(0, s.startMs - 60), endMs: s.endMs + 60 }));

  return {
    ...edl,
    words: updatedWords,
    segments: rebuildSegmentsFromWordsAndSilences(
      updatedWords,
      preservedSilences,
      edl.sourceDurationMs,
    ),
  };
}

export function calculateKeptDurationMs(edl: EditDecisionList): number {
  return edl.segments
    .filter((s) => s.keep)
    .reduce((sum, s) => sum + Math.max(0, s.endMs - s.startMs), 0);
}

export function mapSourceMsToTimelineMs(edl: EditDecisionList, sourceMs: number): number {
  let timelineAcc = 0;
  for (const seg of edl.segments) {
    if (!seg.keep) {
      continue;
    }
    if (sourceMs <= seg.startMs) {
      return timelineAcc;
    }
    if (sourceMs <= seg.endMs) {
      return timelineAcc + (sourceMs - seg.startMs);
    }
    timelineAcc += seg.endMs - seg.startMs;
  }
  return timelineAcc;
}

function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds,
  ).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function exportEdlToSrt(edl: EditDecisionList, maxWordsPerLine = 4): string {
  const keptWords = edl.words.filter((w) => !w.cut);
  const blocks: string[] = [];
  const chunkSize = Math.max(1, maxWordsPerLine);

  let cueIndex = 1;
  for (let i = 0; i < keptWords.length; i += chunkSize) {
    const slice = keptWords.slice(i, i + chunkSize);
    const first = slice[0] ?? keptWords[0];
    const last = slice[slice.length - 1] ?? first;
    /* v8 ignore next */
    if (!first || !last) continue;
    const startTimeline = mapSourceMsToTimelineMs(edl, first.startMs);
    const endTimeline = Math.max(startTimeline + 120, mapSourceMsToTimelineMs(edl, last.endMs));
    blocks.push(
      `${cueIndex++}\n${formatSrtTimestamp(startTimeline)} --> ${formatSrtTimestamp(
        endTimeline,
      )}\n${slice.map((w) => w.word).join(' ')}`,
    );
  }

  return blocks.join('\n\n');
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportEdlToFcpxml(
  edl: EditDecisionList,
  projectName: string,
  assetPath: string,
  fps = 30,
): string {
  const safeFps = Math.max(1, Math.round(fps));
  const totalKeptMs = calculateKeptDurationMs(edl);
  const dims =
    edl.aspectRatio === '9:16'
      ? { w: 1080, h: 1920 }
      : edl.aspectRatio === '1:1'
        ? { w: 1080, h: 1080 }
        : { w: 1920, h: 1080 };

  let offsetMs = 0;
  const clipNodes = edl.segments
    .filter((s) => s.keep && s.endMs > s.startMs)
    .map((seg, i) => {
      const durMs = seg.endMs - seg.startMs;
      const node = `            <asset-clip name="Segment ${i + 1}" ref="r2" offset="${offsetMs}/1000s" start="${seg.startMs}/1000s" duration="${durMs}/1000s" />`;
      offsetMs += durMs;
      return node;
    })
    .join('\n');

  const fileUri = `file:///${assetPath.replace(/\\/g, '/').replace(/^\/+/, '')}`;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.10">',
    '  <resources>',
    `    <format id="r1" frameDuration="1/${safeFps}s" width="${dims.w}" height="${dims.h}" />`,
    `    <asset id="r2" name="${escapeXml(projectName)}" src="${escapeXml(fileUri)}" start="0s" duration="${edl.sourceDurationMs}/1000s" hasVideo="1" hasAudio="1" />`,
    '  </resources>',
    '  <library>',
    `    <event name="Megalo Maker Exports">`,
    `      <project name="${escapeXml(projectName)}">`,
    `        <sequence format="r1" duration="${totalKeptMs}/1000s">`,
    '          <spine>',
    clipNodes,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
  ].join('\n');
}
