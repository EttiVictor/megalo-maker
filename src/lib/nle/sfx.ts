import type { EditingLook, SfxCue } from '@/types/studio';

const SFX_POOL: Array<{ category: SfxCue['category']; file: string }> = [
  { category: 'pop', file: 'pop_1.wav' },
  { category: 'whoosh', file: 'whoosh_soft.wav' },
  { category: 'typing', file: 'type_click.wav' },
  { category: 'pop', file: 'pop_2.wav' },
  { category: 'chime', file: 'chime_soft.wav' },
  { category: 'whoosh', file: 'whoosh_fast.wav' },
];

export interface ScheduleSfxInput {
  eventTimestampsMs: number[];
  intensity: EditingLook['sfxIntensity'];
  baseGainDb: number;
}

export function scheduleRotatedSfx(input: ScheduleSfxInput): SfxCue[] {
  if (input.intensity === 'off' || input.eventTimestampsMs.length === 0) {
    return [];
  }

  // Clamp SFX gain to at most -14 dB so spoken voice always leads cleanly
  const safeGainDb = Math.min(-14, input.baseGainDb);
  const minSpacingMs = input.intensity === 'subtle' ? 4500 : 1200;

  const sorted = [...input.eventTimestampsMs]
    .map((t) => Math.max(0, Math.round(t)))
    .sort((a, b) => a - b);

  const cues: SfxCue[] = [];
  let lastPlacedMs = -Infinity;
  let poolCursor = 0;
  let lastFile = '';

  for (const atMs of sorted) {
    if (atMs - lastPlacedMs < minSpacingMs) {
      continue;
    }

    let candidate = SFX_POOL[poolCursor % SFX_POOL.length];
    /* v8 ignore next 4 */
    if (!candidate || candidate.file === lastFile) {
      poolCursor += 1;
      candidate = SFX_POOL[poolCursor % SFX_POOL.length];
    }
    /* v8 ignore next */
    if (!candidate) continue;

    cues.push({
      id: `sfx-${cues.length + 1}`,
      atMs,
      category: candidate.category,
      file: candidate.file,
      gainDb: safeGainDb,
    });

    lastFile = candidate.file;
    lastPlacedMs = atMs;
    poolCursor += 1;
  }

  return cues;
}
