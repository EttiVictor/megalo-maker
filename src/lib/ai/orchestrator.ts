import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { defaultSecretsStore } from '@/lib/secrets';
import type {
  AiProviderKind,
  BrandBrainNode,
  GraphicOverlayCard,
  HookVariant,
  PerformanceEntry,
  StudioScript,
  WordTimestamp,
} from '@/types/studio';

const execFileAsync = promisify(execFile);

const RoughCutSchema = z.object({
  cutWordIds: z.array(z.string()),
  overlays: z.array(
    z.object({
      startMs: z.number(),
      endMs: z.number(),
      headline: z.string(),
      subheadline: z.string().optional(),
      style: z.enum(['glass-pill', 'bold-banner', 'minimal-tag']).default('glass-pill'),
    }),
  ),
});

const ViralClipsSchema = z.object({
  clips: z.array(
    z.object({
      title: z.string(),
      openingHook: z.string(),
      rationale: z.string(),
      startMs: z.number(),
      endMs: z.number(),
      viralityScore: z.number().min(0).max(100),
      hookScore: z.number().min(0).max(100),
      flowScore: z.number().min(0).max(100),
      valueScore: z.number().min(0).max(100),
    }),
  ),
});

const HookVariantsSchema = z.object({
  variants: z.array(
    z.object({
      label: z.string(),
      hookAngle: z.enum(['curiosity', 'bold-claim', 'contrarian', 'story']),
      hookText: z.string(),
      subText: z.string(),
    }),
  ),
});

const ScriptSchema = z.object({
  title: z.string(),
  hook: z.string(),
  body: z.string(),
  cta: z.string(),
  estimatedDurationSec: z.number(),
});

const PerformanceRecSchema = z.object({
  recommendations: z.array(
    z.object({
      id: z.string(),
      tier: z.enum(['hit', 'redo', 'leave']),
      nextStep: z.string(),
    }),
  ),
});

const FILLER_TOKENS = new Set(['um', 'uh', 'umm', 'uhh', 'er', 'ah', 'hmm']);

export function buildBrandBrainPromptBlock(nodes: BrandBrainNode[]): string {
  const sections = nodes
    .filter((n) => n.bullets.length > 0)
    .map((n) => `### ${n.title}\n${n.bullets.map((b) => `- ${b}`).join('\n')}`);
  return `CREATOR BRAND BRAIN:\n${sections.join('\n\n')}`;
}

export function extractJsonPayload(rawText: string): unknown {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? rawText.trim();

  try {
    return JSON.parse(candidate);
  } catch {
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');

    if (arrStart !== -1 && arrEnd > arrStart && (objStart === -1 || arrStart < objStart)) {
      return JSON.parse(candidate.slice(arrStart, arrEnd + 1));
    }
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(candidate.slice(objStart, objEnd + 1));
    }
    throw new Error('Failed to parse JSON payload from AI response.');
  }
}

/* v8 ignore start -- thin external CLI & Gemini SDK transport adapters */
async function defaultRunAgyPrompt(prompt: string): Promise<string> {
  const localAppData = process.env.LOCALAPPDATA ?? '';
  const wingetLink = localAppData
    ? `${localAppData}\\Microsoft\\WinGet\\Links\\agy.exe`
    : 'agy';
  const binary = process.platform === 'win32' && localAppData ? wingetLink : 'agy';
  const { stdout } = await execFileAsync(
    binary,
    ['--disable-slash-commands', '-p', prompt],
    {
      windowsHide: true,
      timeout: 90_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  return stdout;
}

async function defaultRunGeminiPrompt(prompt: string): Promise<string> {
  const apiKey = await defaultSecretsStore.getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key not configured in local DPAPI secrets store.');
  }
  const client = new GoogleGenAI({ apiKey });
  const res = await client.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });
  return res.text ?? '{}';
}
/* v8 ignore stop */

export interface AiOrchestratorOptions {
  provider: AiProviderKind;
  brandNodes: BrandBrainNode[];
  runAgyPrompt?: (prompt: string) => Promise<string>;
  runGeminiPrompt?: (prompt: string) => Promise<string>;
}

export interface RoughCutAnalysis {
  cutWordIds: string[];
  overlays: GraphicOverlayCard[];
}

export interface ViralClipCandidate {
  title: string;
  openingHook: string;
  rationale: string;
  startMs: number;
  endMs: number;
  viralityScore: number;
  hookScore: number;
  flowScore: number;
  valueScore: number;
}

export function createAiOrchestrator(options: AiOrchestratorOptions) {
  const runAgy = options.runAgyPrompt ?? defaultRunAgyPrompt;
  const runGemini = options.runGeminiPrompt ?? defaultRunGeminiPrompt;
  const brandBlock = buildBrandBrainPromptBlock(options.brandNodes);

  async function executePrompt(taskPrompt: string): Promise<unknown> {
    const fullPrompt = `${brandBlock}\n\n${taskPrompt}\n\nRespond ONLY with valid JSON.`;
    const raw =
      options.provider === 'gemini' ? await runGemini(fullPrompt) : await runAgy(fullPrompt);
    return extractJsonPayload(raw);
  }

  return {
    async analyzeRoughCut(words: WordTimestamp[]): Promise<RoughCutAnalysis> {
      try {
        const compact = words.map((w) => ({
          id: w.id,
          w: w.word,
          s: w.startMs,
          e: w.endMs,
        }));
        const rawJson = await executePrompt(
          `TASK: ROUGH_CUT\nIdentify filler words, stumbles, and aborted retakes to cut from this word transcript, plus 1-3 key pop-up graphic overlay cards.\nWORDS: ${JSON.stringify(
            compact,
          )}\nSCHEMA: {"cutWordIds":["id"],"overlays":[{"startMs":0,"endMs":2500,"headline":"TEXT","subheadline":"SUB","style":"glass-pill"}]}`,
        );
        const parsed = RoughCutSchema.parse(rawJson);
        return {
          cutWordIds: parsed.cutWordIds,
          overlays: parsed.overlays.map((o, idx) => ({
            id: `ov-${idx + 1}`,
            ...o,
          })),
        };
      } catch {
        // Deterministic local Gling-style heuristic fallback (filler + repeated bigram detection)
        const cutWordIds: string[] = [];
        for (let i = 0; i < words.length; i += 1) {
          const cur = words[i];
          if (!cur) continue;
          const norm = cur.word.toLowerCase().replace(/[^a-z]/g, '');
          if (FILLER_TOKENS.has(norm)) {
            cutWordIds.push(cur.id);
            continue;
          }
          const next = words[i + 1];
          if (next && next.word.toLowerCase().replace(/[^a-z]/g, '') === norm && norm.length > 2) {
            cutWordIds.push(cur.id);
          }
        }
        const firstKept = words.find((w) => !cutWordIds.includes(w.id)) ?? words[0];
        const headline = words
          .filter((w) => !cutWordIds.includes(w.id))
          .slice(0, 4)
          .map((w) => w.word)
          .join(' ')
          .toUpperCase();

        return {
          cutWordIds,
          overlays: firstKept
            ? [
                {
                  id: 'ov-1',
                  startMs: firstKept.startMs,
                  endMs: firstKept.startMs + 2800,
                  headline: headline || 'KEY TAKEAWAY',
                  subheadline: 'Megalo Studio Cut',
                  style: 'glass-pill',
                },
              ]
            : [],
        };
      }
    },

    async findViralClips(words: WordTimestamp[], desiredCount = 6): Promise<ViralClipCandidate[]> {
      try {
        const compact = words.map((w) => `[${w.startMs}-${w.endMs}] ${w.word}`).join(' ');
        const rawJson = await executePrompt(
          `TASK: OPUS_VIRAL_CLIPS\nExtract up to ${desiredCount} high-retention 25-60s standalone vertical clips from this long-form transcript.\nTRANSCRIPT: ${compact}\nSCHEMA: {"clips":[{"title":"","openingHook":"","rationale":"","startMs":0,"endMs":40000,"viralityScore":92,"hookScore":95,"flowScore":90,"valueScore":91}]}`,
        );
        return ViralClipsSchema.parse(rawJson).clips;
      } catch {
        const totalEndMs = words[words.length - 1]?.endMs ?? 45_000;
        const windowMs = 40_000;
        const stepMs = Math.max(25_000, Math.floor(totalEndMs / Math.max(1, desiredCount)));
        const candidates: ViralClipCandidate[] = [];

        for (let start = 0; start < totalEndMs && candidates.length < desiredCount; start += stepMs) {
          const end = Math.min(totalEndMs, start + windowMs);
          const sliceWords = words.filter((w) => w.startMs >= start && w.endMs <= end);
          if (sliceWords.length < 5) {
            continue;
          }
          const hookText = sliceWords
            .slice(0, 8)
            .map((w) => w.word)
            .join(' ');
          const score = Math.max(74, 94 - candidates.length * 3);
          candidates.push({
            title: `Highlight #${candidates.length + 1}: ${sliceWords
              .slice(0, 4)
              .map((w) => w.word)
              .join(' ')}`,
            openingHook: hookText,
            rationale: 'High speech density and self-contained story arc.',
            startMs: sliceWords[0]?.startMs ?? start,
            endMs: sliceWords[sliceWords.length - 1]?.endMs ?? end,
            viralityScore: score,
            hookScore: Math.min(99, score + 2),
            flowScore: score - 1,
            valueScore: score,
          });
        }
        return candidates;
      }
    },

    async generateHookVariants(
      clipTitle: string,
      originalHook: string,
    ): Promise<Array<Pick<HookVariant, 'label' | 'hookAngle' | 'hookText' | 'subText'>>> {
      try {
        const rawJson = await executePrompt(
          `TASK: HOOK_VARIANTS\nGenerate 3 distinct A/B test opening hook overlays for clip "${clipTitle}" (original hook: "${originalHook}").\nSCHEMA: {"variants":[{"label":"Variant A","hookAngle":"bold-claim","hookText":"","subText":""}]}`,
        );
        return HookVariantsSchema.parse(rawJson).variants;
      } catch {
        return [
          {
            label: 'Variant A',
            hookAngle: 'bold-claim',
            hookText: clipTitle.toUpperCase(),
            subText: 'Watch until the end',
          },
          {
            label: 'Variant B',
            hookAngle: 'contrarian',
            hookText: `Stop ignoring this: ${clipTitle}`,
            subText: 'The exact fix',
          },
          {
            label: 'Variant C',
            hookAngle: 'curiosity',
            hookText: '90% of people miss this step',
            subText: originalHook.slice(0, 36),
          },
        ];
      }
    },

    async generateScript(
      idea: string,
      format: StudioScript['format'],
    ): Promise<Omit<StudioScript, 'id' | 'format' | 'createdAt'>> {
      try {
        const rawJson = await executePrompt(
          `TASK: WRITE_SCRIPT\nWrite a ${format} script in my exact Brand Brain voice about: "${idea}".\nSCHEMA: {"title":"","hook":"","body":"","cta":"","estimatedDurationSec":45}`,
        );
        return ScriptSchema.parse(rawJson);
      } catch {
        return {
          title: `${idea} (${format.toUpperCase()})`,
          hook: `Here is the truth about ${idea} nobody tells you upfront.`,
          body: `1. Start with the core problem viewers feel right now.\n2. Walk through the exact system step by step.\n3. Show the before-and-after proof clearly.`,
          cta: 'Save this and drop a comment if you want Part 2.',
          estimatedDurationSec: format === 'long-form' ? 480 : 45,
        };
      }
    },

    async analyzePerformance(entries: PerformanceEntry[]): Promise<PerformanceEntry[]> {
      try {
        const rawJson = await executePrompt(
          `TASK: PERFORMANCE_PLAN\nCategorize each post into hit, redo, or leave and give a concrete nextStep.\nENTRIES: ${JSON.stringify(
            entries,
          )}\nSCHEMA: {"recommendations":[{"id":"","tier":"hit","nextStep":""}]}`,
        );
        const recs = PerformanceRecSchema.parse(rawJson).recommendations;
        const byId = new Map(recs.map((r) => [r.id, r]));
        return entries.map((e) => {
          const match = byId.get(e.id);
          return match ? { ...e, tier: match.tier, nextStep: match.nextStep } : e;
        });
      } catch {
        return entries.map((e) => {
          const tier: PerformanceEntry['tier'] =
            e.views >= 25_000 ? 'hit' : e.retentionPct >= 55 ? 'redo' : 'leave';
          const nextStep =
            tier === 'hit'
              ? 'Film a Part 2 doubling down on this exact hook format.'
              : tier === 'redo'
                ? 'Strong retention — re-shoot the first 3 seconds with a sharper visual hook.'
                : 'Leave it there and shift energy toward your top-performing pillar.';
          return { ...e, tier, nextStep };
        });
      }
    },
  };
}
