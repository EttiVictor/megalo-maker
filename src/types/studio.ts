export type StudioTheme = 'dreamy' | 'dark';

export type AiProviderKind = 'agy' | 'gemini';

export type AspectRatio = '9:16' | '1:1' | '16:9';

export type SocialPlatform = 'tiktok' | 'reels' | 'shorts';

export type MediaCategory =
  | 'talking-head'
  | 'long-form'
  | 'b-roll'
  | 'green-screen'
  | 'screen-capture'
  | 'export';

export interface WordTimestamp {
  id: string;
  word: string;
  startMs: number;
  endMs: number;
  confidence: number;
  cut?: boolean;
  reason?: 'silence' | 'filler' | 'bad-take' | 'manual';
}

export interface SilenceInterval {
  startMs: number;
  endMs: number;
}

export interface EdlSegment {
  id: string;
  startMs: number;
  endMs: number;
  keep: boolean;
  label?: string;
  reason?: 'keep' | 'silence' | 'filler' | 'bad-take' | 'manual';
}

export interface GraphicOverlayCard {
  id: string;
  startMs: number;
  endMs: number;
  headline: string;
  subheadline?: string;
  style: 'glass-pill' | 'bold-banner' | 'minimal-tag';
}

export interface SfxCue {
  id: string;
  atMs: number;
  category: 'pop' | 'whoosh' | 'typing' | 'chime';
  file: string;
  gainDb: number;
}

export interface ReframeKeyframe {
  atMs: number;
  xCenterNorm: number; // 0.0 to 1.0 across source width
}

export interface EditDecisionList {
  version: 1;
  sourceDurationMs: number;
  aspectRatio: AspectRatio;
  lookId: string;
  loudnessTargetLufs: number;
  sfxEnabled: boolean;
  segments: EdlSegment[];
  words: WordTimestamp[];
  overlays: GraphicOverlayCard[];
  sfxCues: SfxCue[];
  reframeTrack: ReframeKeyframe[];
}

export interface EditingLook {
  id: string;
  name: string;
  category: string;
  description: string;
  fontFamily: string;
  fontSizePx: number;
  primaryTextHex: string;
  highlightTextHex: string;
  strokeHex: string;
  backgroundPillHex: string;
  captionPosition: 'lower-third' | 'center' | 'upper-third';
  maxWordsPerLine: number;
  pacingTightness: 'relaxed' | 'balanced' | 'tight';
  sfxIntensity: 'off' | 'subtle' | 'dynamic';
}

export interface BrandBrainNode {
  id: string;
  slug: string;
  title: string;
  promptHint: string;
  bullets: string[];
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  title: string;
  originalFilename: string;
  storedPath: string;
  proxyPath: string | null;
  thumbnailWebpPath: string | null;
  filmstripWebpPath?: string | null;
  category: MediaCategory;
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  isVfr: boolean;
  transcriptJson: WordTimestamp[];
  waveformPeaks: number[];
  createdAt: string;
}

export interface ViralClip {
  id: string;
  assetId: string;
  title: string;
  openingHook: string;
  rationale: string;
  startMs: number;
  endMs: number;
  viralityScore: number;
  hookScore: number;
  flowScore: number;
  valueScore: number;
  aspectRatio: AspectRatio;
  lookId: string;
  edl: EditDecisionList;
  exportPath: string | null;
  status: 'draft' | 'ready' | 'rendering' | 'exported';
  createdAt: string;
}

export interface HookVariant {
  id: string;
  clipId: string;
  label: string;
  hookAngle: 'curiosity' | 'bold-claim' | 'contrarian' | 'story' | 'original';
  hookText: string;
  subText: string;
  isWinner: boolean;
  exportPath: string | null;
  createdAt: string;
}

export interface StudioScript {
  id: string;
  title: string;
  format: 'reel' | 'long-form' | 'carousel';
  hook: string;
  body: string;
  cta: string;
  estimatedDurationSec: number;
  createdAt: string;
}

export interface CalendarItem {
  id: string;
  dateIso: string; // YYYY-MM-DD
  title: string;
  itemType: 'reel' | 'long-form' | 'script' | 'hook-test' | 'carousel';
  status: 'idea' | 'draft' | 'ready' | 'published';
  linkedId: string | null;
}

export interface PerformanceEntry {
  id: string;
  title: string;
  platform: SocialPlatform | 'youtube';
  views: number;
  likes: number;
  saves: number;
  retentionPct: number;
  tier: 'hit' | 'redo' | 'leave';
  nextStep: string;
  publishedDate: string;
}

export interface AppSettings {
  aiProvider: AiProviderKind;
  hasGeminiKey: boolean;
  exportDir: string;
  whisperModel: 'base' | 'small' | 'medium' | 'large-v3-turbo';
  useNvenc: boolean;
  targetLufs: number;
  sfxGainDb: number;
}
