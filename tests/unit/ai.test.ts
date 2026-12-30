import { describe, expect, it } from 'vitest';
import {
  buildBrandBrainPromptBlock,
  createAiOrchestrator,
  extractJsonPayload,
} from '@/lib/ai/orchestrator';
import type { BrandBrainNode, PerformanceEntry, WordTimestamp } from '@/types/studio';

const sampleNodes: BrandBrainNode[] = [
  {
    id: 'bb-1',
    slug: 'how-i-sound',
    title: 'How I sound',
    promptHint: 'Tone',
    bullets: ['Direct, warm, practical.'],
    updatedAt: '2026-12-29T00:00:00.000Z',
  },
];

const transcriptWords: WordTimestamp[] = [
  { id: 'w1', word: 'Um', startMs: 0, endMs: 250, confidence: 0.8 },
  { id: 'w2', word: 'wait', startMs: 300, endMs: 600, confidence: 0.9 },
  { id: 'w3', word: 'let', startMs: 650, endMs: 850, confidence: 0.9 },
  { id: 'w4', word: 'me', startMs: 850, endMs: 1000, confidence: 0.9 },
  { id: 'w5', word: 'restart.', startMs: 1000, endMs: 1450, confidence: 0.9 },
  { id: 'w6', word: 'Here', startMs: 2500, endMs: 2800, confidence: 0.99 },
  { id: 'w7', word: 'is', startMs: 2800, endMs: 3000, confidence: 0.99 },
  { id: 'w8', word: 'the', startMs: 3000, endMs: 3150, confidence: 0.99 },
  { id: 'w9', word: 'real', startMs: 3150, endMs: 3450, confidence: 0.99 },
  { id: 'w10', word: 'secret.', startMs: 3450, endMs: 3950, confidence: 0.99 },
];

describe('AI Brain Orchestrator (agy CLI + Gemini API + deterministic heuristic fallback)', () => {
  it('compiles Brand Brain prompt context and parses fenced or raw JSON safely', () => {
    const block = buildBrandBrainPromptBlock(sampleNodes);
    expect(block).toContain('How I sound');
    expect(block).toContain('Direct, warm, practical.');

    expect(extractJsonPayload('```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(extractJsonPayload('Here is your result: {"score": 94} Thanks!')).toEqual({ score: 94 });
    expect(extractJsonPayload('Result array: [{"a":1}] end')).toEqual([{ a: 1 }]);
    expect(() => extractJsonPayload('no json anywhere')).toThrow(/Failed to parse JSON/);
  });

  it('analyzes Gling rough-cuts using agy provider and flags bad takes, fillers, and overlays', async () => {
    const orchestrator = createAiOrchestrator({
      provider: 'agy',
      brandNodes: sampleNodes,
      runAgyPrompt: async () =>
        JSON.stringify({
          cutWordIds: ['w1', 'w2', 'w3', 'w4', 'w5'],
          overlays: [
            {
              startMs: 2500,
              endMs: 3950,
              headline: 'THE REAL SECRET',
              subheadline: 'Step 1',
              style: 'glass-pill',
            },
          ],
        }),
    });

    const result = await orchestrator.analyzeRoughCut(transcriptWords);
    expect(result.cutWordIds).toContain('w1');
    expect(result.cutWordIds).toContain('w5');
    expect(result.overlays[0]?.headline).toBe('THE REAL SECRET');
  });

  it('falls back cleanly to smart local heuristic rough-cut when CLI/API is offline', async () => {
    const orchestrator = createAiOrchestrator({
      provider: 'agy',
      brandNodes: sampleNodes,
      runAgyPrompt: async () => {
        throw new Error('agy not signed in yet');
      },
    });

    const result = await orchestrator.analyzeRoughCut(transcriptWords);
    expect(result.cutWordIds).toContain('w1'); // 'Um' detected deterministically
    expect(result.overlays.length).toBeGreaterThanOrEqual(1);
  });

  it('finds ranked OpusClip viral clips from long-form transcripts via Gemini provider or fallback', async () => {
    const longWords: WordTimestamp[] = Array.from({ length: 120 }, (_, idx) => ({
      id: `lw-${idx}`,
      word: idx % 15 === 0 ? 'Secret' : `word${idx}`,
      startMs: idx * 1000,
      endMs: idx * 1000 + 850,
      confidence: 0.98,
    }));

    const orchestrator = createAiOrchestrator({
      provider: 'gemini',
      brandNodes: sampleNodes,
      runGeminiPrompt: async () =>
        JSON.stringify({
          clips: [
            {
              title: 'The 3-Second Retention Rule',
              openingHook: 'Secret word0 word1',
              rationale: 'Strong curiosity gap right out of the gate.',
              startMs: 0,
              endMs: 38000,
              viralityScore: 95,
              hookScore: 97,
              flowScore: 92,
              valueScore: 96,
            },
          ],
        }),
    });

    const clips = await orchestrator.findViralClips(longWords, 3);
    expect(clips).toHaveLength(1);
    expect(clips[0]?.viralityScore).toBe(95);

    const offlineOrchestrator = createAiOrchestrator({
      provider: 'gemini',
      brandNodes: sampleNodes,
      runGeminiPrompt: async () => {
        throw new Error('Missing key');
      },
    });
    const fallbackClips = await offlineOrchestrator.findViralClips(longWords, 2);
    expect(fallbackClips.length).toBeGreaterThanOrEqual(1);
    expect(fallbackClips[0]?.viralityScore).toBeGreaterThan(70);
  });

  it('generates 3 extra hook variants, full Brand-Brain scripts, and Hits/Redos/Flops recommendations', async () => {
    const orchestrator = createAiOrchestrator({
      provider: 'agy',
      brandNodes: sampleNodes,
      runAgyPrompt: async (prompt) => {
        if (prompt.includes('HOOK_VARIANTS')) {
          return JSON.stringify({
            variants: [
              {
                label: 'Variant A',
                hookAngle: 'bold-claim',
                hookText: '$5,000 saved in 30 days',
                subText: 'No SaaS subscriptions',
              },
              {
                label: 'Variant B',
                hookAngle: 'contrarian',
                hookText: 'Stop paying for AI video editors',
                subText: 'Run this locally instead',
              },
              {
                label: 'Variant C',
                hookAngle: 'curiosity',
                hookText: 'The local workflow creators miss',
                subText: '90-second workflow',
              },
            ],
          });
        }
        if (prompt.includes('WRITE_SCRIPT')) {
          return JSON.stringify({
            title: 'My $0 Local AI Studio',
            hook: 'I replaced two monthly video subscriptions in one weekend.',
            body: 'Here is how local GPU acceleration handles transcription and exports...',
            cta: 'Save this for your next edit.',
            estimatedDurationSec: 45,
          });
        }
        return JSON.stringify({
          recommendations: [{ id: 'p1', tier: 'hit', nextStep: 'Film Part 2 immediately.' }],
        });
      },
    });

    const variants = await orchestrator.generateHookVariants(
      'Why 90% of hooks fail',
      'Stop opening with hey guys',
    );
    expect(variants).toHaveLength(3);

    const script = await orchestrator.generateScript('Replacing OpusClip locally', 'reel');
    expect(script.title).toBe('My $0 Local AI Studio');

    const entries: PerformanceEntry[] = [
      {
        id: 'p1',
        title: 'Hit Reel',
        platform: 'reels',
        views: 95000,
        likes: 5000,
        saves: 2100,
        retentionPct: 78,
        tier: 'hit',
        nextStep: '',
        publishedDate: '2026-12-20',
      },
    ];
    const analyzed = await orchestrator.analyzePerformance(entries);
    expect(analyzed[0]?.nextStep).toContain('Film Part 2');

    // Verify deterministic fallbacks for all 3 methods + repeated bigram & performance tiers
    const fallbackOrch = createAiOrchestrator({
      provider: 'agy',
      brandNodes: sampleNodes,
      runAgyPrompt: async () => {
        throw new Error('offline');
      },
    });
    const stutterRough = await fallbackOrch.analyzeRoughCut([
      { id: 's1', word: 'really', startMs: 0, endMs: 200, confidence: 0.9 },
      { id: 's2', word: 'really', startMs: 210, endMs: 420, confidence: 0.9 },
      { id: 's3', word: 'good', startMs: 430, endMs: 700, confidence: 0.9 },
    ]);
    expect(stutterRough.cutWordIds).toContain('s1');
    expect((await fallbackOrch.analyzeRoughCut([])).overlays).toEqual([]);

    expect((await fallbackOrch.generateHookVariants('Title', 'Hook')).length).toBe(3);
    expect((await fallbackOrch.generateScript('My Topic', 'carousel')).title).toContain('My Topic');
    expect((await fallbackOrch.generateScript('Long Video', 'long-form')).estimatedDurationSec).toBe(480);

    const multiTierEntries: PerformanceEntry[] = [
      ...entries,
      {
        id: 'p2',
        title: 'High retention low reach',
        platform: 'tiktok',
        views: 4200,
        likes: 300,
        saves: 90,
        retentionPct: 62,
        tier: 'redo',
        nextStep: '',
        publishedDate: '2026-12-21',
      },
      {
        id: 'p3',
        title: 'Low retention flop',
        platform: 'shorts',
        views: 800,
        likes: 12,
        saves: 1,
        retentionPct: 24,
        tier: 'leave',
        nextStep: '',
        publishedDate: '2026-12-22',
      },
    ];
    const fallbackPerf = await fallbackOrch.analyzePerformance(multiTierEntries);
    expect(fallbackPerf.map((p) => p.tier)).toEqual(['hit', 'redo', 'leave']);
  });
});
