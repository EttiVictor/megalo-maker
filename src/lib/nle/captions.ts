import type { EditDecisionList, EditingLook, WordTimestamp } from '@/types/studio';
import { mapSourceMsToTimelineMs } from './edl';

export interface CaptionLine {
  startMs: number;
  endMs: number;
  words: WordTimestamp[];
}

export function buildCaptionLines(words: WordTimestamp[], maxWordsPerLine: number): CaptionLine[] {
  const kept = words.filter((w) => !w.cut);
  const size = Math.max(1, maxWordsPerLine);
  const lines: CaptionLine[] = [];

  for (let i = 0; i < kept.length; i += size) {
    const group = kept.slice(i, i + size);
    const first = group[0];
    const last = group[group.length - 1];
    /* v8 ignore next */
    if (!first || !last) continue;
    lines.push({
      startMs: first.startMs,
      endMs: last.endMs,
      words: group,
    });
  }

  return lines;
}

function hexToAssBgr(hex: string): string {
  const clean = hex.replace('#', '').slice(0, 6).padEnd(6, '0');
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function formatAssTime(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3_600_000);
  const m = Math.floor((clamped % 3_600_000) / 60_000);
  const s = Math.floor((clamped % 60_000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(
    2,
    '0',
  )}`;
}

export function generateAssSubtitleScript(edl: EditDecisionList, look: EditingLook): string {
  const res =
    edl.aspectRatio === '9:16'
      ? { x: 1080, y: 1920 }
      : edl.aspectRatio === '1:1'
        ? { x: 1080, y: 1080 }
        : { x: 1920, y: 1080 };

  // ASS Alignment: 2 = bottom-center, 5 = middle-center, 8 = top-center
  const alignment =
    look.captionPosition === 'center' ? 5 : look.captionPosition === 'upper-third' ? 8 : 2;
  const marginV = look.captionPosition === 'center' ? 40 : 320;

  const primaryColor = hexToAssBgr(look.primaryTextHex);
  const highlightColor = hexToAssBgr(look.highlightTextHex);
  const outlineColor = hexToAssBgr(look.strokeHex);

  const lines = buildCaptionLines(edl.words, look.maxWordsPerLine);
  const dialogues: string[] = [];

  for (const line of lines) {
    for (let activeIdx = 0; activeIdx < line.words.length; activeIdx += 1) {
      const activeWord = line.words[activeIdx];
      /* v8 ignore next */
      if (!activeWord) continue;
      const nextWord = line.words[activeIdx + 1];
      const segStart = mapSourceMsToTimelineMs(edl, activeWord.startMs);
      const rawEnd = nextWord ? nextWord.startMs : activeWord.endMs;
      const segEnd = Math.max(segStart + 80, mapSourceMsToTimelineMs(edl, rawEnd));

      const renderedText = line.words
        .map((w, idx) =>
          idx === activeIdx
            ? `{\\c${highlightColor}\\fscx108\\fscy108}${w.word}{\\c${primaryColor}\\fscx100\\fscy100}`
            : w.word,
        )
        .join(' ');

      dialogues.push(
        `Dialogue: 0,${formatAssTime(segStart)},${formatAssTime(segEnd)},Default,,0,0,0,,${renderedText}`,
      );
    }
  }

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${res.x}`,
    `PlayResY: ${res.y}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${look.fontFamily},${look.fontSizePx},${primaryColor},${highlightColor},${outlineColor},&H64000000,-1,0,0,0,100,100,0,0,1,4,2,${alignment},80,80,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...dialogues,
  ].join('\n');
}
