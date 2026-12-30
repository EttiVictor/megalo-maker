import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AppSettings,
  BrandBrainNode,
  CalendarItem,
  EditDecisionList,
  EditingLook,
  HookVariant,
  MediaAsset,
  MediaCategory,
  PerformanceEntry,
  StudioScript,
  ViralClip,
  WordTimestamp,
} from '@/types/studio';

const INITIAL_BRAND_NODES: Array<Omit<BrandBrainNode, 'updatedAt'>> = [
  {
    id: 'bb-about',
    slug: 'all-about-me',
    title: 'All about me',
    promptHint: 'Your background, personality, and creator identity.',
    bullets: [
      'Creator making both high-depth long-form videos and punchy short-form vertical clips.',
      'Values practical, zero-fluff breakdowns over generic hype.',
    ],
  },
  {
    id: 'bb-channels',
    slug: 'my-channels',
    title: 'My channels',
    promptHint: 'Platforms you publish on and what performs where.',
    bullets: ['YouTube for finished long-form deep dives + Shorts, Instagram Reels, and TikTok.'],
  },
  {
    id: 'bb-headed',
    slug: 'where-im-headed',
    title: "Where I'm headed",
    promptHint: '90-day audience and revenue goals.',
    bullets: ['Scale consistent multi-platform output by turning every long-form video into 10-20 high-retention shorts.'],
  },
  {
    id: 'bb-building',
    slug: 'what-im-building',
    title: "What I'm building",
    promptHint: 'Offers, series, or flagship projects.',
    bullets: ['Signature repeatable content engine powered locally by Megalo Maker.'],
  },
  {
    id: 'bb-audience',
    slug: 'who-i-talk-to',
    title: 'Who I talk to',
    promptHint: 'Ideal viewer pain points, ambitions, and vocabulary.',
    bullets: ['Ambitious viewers who appreciate clear, honest explanations and actionable takeaways.'],
  },
  {
    id: 'bb-stories',
    slug: 'my-stories',
    title: 'My stories',
    promptHint: 'Personal wins, lessons learned, and proof points.',
    bullets: ['Real behind-the-scenes experiments and transparent results.'],
  },
  {
    id: 'bb-voice',
    slug: 'how-i-sound',
    title: 'How I sound',
    promptHint: 'Catchphrases, cadence, words you love or avoid.',
    bullets: ['Conversational, confident, clear. Avoid robotic buzzwords like "delve" or "unleash".'],
  },
  {
    id: 'bb-topics',
    slug: 'what-i-post-about',
    title: 'What I post about',
    promptHint: 'Your 3-5 core content pillars.',
    bullets: ['Deep-dive tutorials, myth-busting hooks, step-by-step case studies, and candid recaps.'],
  },
  {
    id: 'bb-winners',
    slug: 'my-best-performers',
    title: 'My best performers',
    promptHint: 'Hooks and formats that historically spiked retention.',
    bullets: ['Specific numbers or contrarian truth in the first 2.5 seconds + visual proof card.'],
  },
  {
    id: 'bb-filming',
    slug: 'how-i-film',
    title: 'How I film',
    promptHint: 'Camera setup, framing, B-roll habits.',
    bullets: ['Clean talking-head framing with screen recordings and B-roll cutaways.'],
  },
  {
    id: 'bb-look',
    slug: 'my-editing-look',
    title: 'My editing look',
    promptHint: 'Preferred pacing, caption style, and sound design.',
    bullets: ['Tight breath cuts, crisp lower-third word-highlighted captions, subtle rotated SFX under dialogue.'],
  },
];

const INITIAL_LOOKS: EditingLook[] = [
  {
    id: 'look-staple',
    name: 'STAPLE',
    category: 'Talking head',
    description: 'Everyday signature look: crisp white words, warm gold active word highlight, soft transitions & subtle pops.',
    fontFamily: 'Inter',
    fontSizePx: 62,
    primaryTextHex: '#FFFFFF',
    highlightTextHex: '#FACC15',
    strokeHex: '#0F172A',
    backgroundPillHex: '#0F172A99',
    captionPosition: 'lower-third',
    maxWordsPerLine: 4,
    pacingTightness: 'tight',
    sfxIntensity: 'subtle',
  },
  {
    id: 'look-hormozi',
    name: 'PUNCHY BOLD',
    category: 'High retention',
    description: 'High-impact uppercase 3-word lines with electric green active highlight and dynamic whooshes.',
    fontFamily: 'Montserrat',
    fontSizePx: 70,
    primaryTextHex: '#FFFFFF',
    highlightTextHex: '#4ADE80',
    strokeHex: '#000000',
    backgroundPillHex: '#000000B3',
    captionPosition: 'center',
    maxWordsPerLine: 3,
    pacingTightness: 'tight',
    sfxIntensity: 'dynamic',
  },
  {
    id: 'look-dreamy',
    name: 'DREAMY EDITORIAL',
    category: 'Aesthetic',
    description: 'Soft serif glass pill captions with pastel lavender word glow and gentle chimes.',
    fontFamily: 'Georgia',
    fontSizePx: 58,
    primaryTextHex: '#F8FAFC',
    highlightTextHex: '#F9A8D4',
    strokeHex: '#1E1B4B',
    backgroundPillHex: '#1E1B4B99',
    captionPosition: 'lower-third',
    maxWordsPerLine: 5,
    pacingTightness: 'balanced',
    sfxIntensity: 'subtle',
  },
  {
    id: 'look-minimal',
    name: 'MINIMAL CLEAN',
    category: 'Long-form clip',
    description: 'Distraction-free cinema subtitle line with sky-blue keyword emphasis and zero SFX.',
    fontFamily: 'Inter',
    fontSizePx: 54,
    primaryTextHex: '#F1F5F9',
    highlightTextHex: '#38BDF8',
    strokeHex: '#020617',
    backgroundPillHex: '#02061780',
    captionPosition: 'lower-third',
    maxWordsPerLine: 6,
    pacingTightness: 'balanced',
    sfxIntensity: 'off',
  },
  {
    id: 'look-greenscreen',
    name: 'GREEN SCREEN BREAKDOWN',
    category: 'Commentary',
    description: 'Upper-third captions keeping the lower screen clear for background articles and charts.',
    fontFamily: 'Inter',
    fontSizePx: 58,
    primaryTextHex: '#FFFFFF',
    highlightTextHex: '#FB7185',
    strokeHex: '#0F172A',
    backgroundPillHex: '#0F172ACC',
    captionPosition: 'upper-third',
    maxWordsPerLine: 4,
    pacingTightness: 'tight',
    sfxIntensity: 'subtle',
  },
  {
    id: 'look-broll',
    name: 'B-ROLL STORY',
    category: 'Storytelling',
    description: 'Relaxed breathing room between sentences with warm amber accents.',
    fontFamily: 'Georgia',
    fontSizePx: 60,
    primaryTextHex: '#FFFBEB',
    highlightTextHex: '#FBBF24',
    strokeHex: '#1C1917',
    backgroundPillHex: '#1C191799',
    captionPosition: 'lower-third',
    maxWordsPerLine: 5,
    pacingTightness: 'relaxed',
    sfxIntensity: 'subtle',
  },
  {
    id: 'look-podcast',
    name: 'PODCAST PRO',
    category: 'Deep dive',
    description: 'Balanced conversational cuts optimized for clipped long-form interviews and monologues.',
    fontFamily: 'Inter',
    fontSizePx: 60,
    primaryTextHex: '#FFFFFF',
    highlightTextHex: '#A78BFA',
    strokeHex: '#09090B',
    backgroundPillHex: '#09090BB3',
    captionPosition: 'lower-third',
    maxWordsPerLine: 4,
    pacingTightness: 'balanced',
    sfxIntensity: 'off',
  },
  {
    id: 'look-launch',
    name: 'RAPID HOOK',
    category: 'Hook test',
    description: 'Ultra-tight jump cuts with 2-word kinetic bursts for A/B hook testing.',
    fontFamily: 'Montserrat',
    fontSizePx: 72,
    primaryTextHex: '#FFFFFF',
    highlightTextHex: '#22D3EE',
    strokeHex: '#020617',
    backgroundPillHex: '#020617CC',
    captionPosition: 'center',
    maxWordsPerLine: 2,
    pacingTightness: 'tight',
    sfxIntensity: 'dynamic',
  },
];

/* v8 ignore next 2 */
const DEFAULT_EXPORT_DIR =
  process.env.MEGALO_EXPORT_DIR ?? path.join(os.homedir(), 'Videos', 'Megalo Maker Exports');

export function createStudioDb(dbPath?: string) {
  const resolvedPath =
    dbPath ?? path.resolve(process.cwd(), 'data', 'megalo-maker.db');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(resolvedPath);
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS brand_brain_nodes (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      prompt_hint TEXT NOT NULL,
      bullets_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS editing_looks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      config_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      proxy_path TEXT,
      thumbnail_webp_path TEXT,
      filmstrip_webp_path TEXT,
      category TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      fps REAL NOT NULL,
      is_vfr INTEGER NOT NULL,
      transcript_json TEXT NOT NULL,
      waveform_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS viral_clips (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      title TEXT NOT NULL,
      opening_hook TEXT NOT NULL,
      rationale TEXT NOT NULL,
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      virality_score INTEGER NOT NULL,
      hook_score INTEGER NOT NULL,
      flow_score INTEGER NOT NULL,
      value_score INTEGER NOT NULL,
      aspect_ratio TEXT NOT NULL,
      look_id TEXT NOT NULL,
      edl_json TEXT NOT NULL,
      export_path TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hook_variants (
      id TEXT PRIMARY KEY,
      clip_id TEXT NOT NULL,
      label TEXT NOT NULL,
      hook_angle TEXT NOT NULL,
      hook_text TEXT NOT NULL,
      sub_text TEXT NOT NULL,
      is_winner INTEGER NOT NULL DEFAULT 0,
      export_path TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scripts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      format TEXT NOT NULL,
      hook TEXT NOT NULL,
      body TEXT NOT NULL,
      cta TEXT NOT NULL,
      estimated_duration_sec INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_items (
      id TEXT PRIMARY KEY,
      date_iso TEXT NOT NULL,
      title TEXT NOT NULL,
      item_type TEXT NOT NULL,
      status TEXT NOT NULL,
      linked_id TEXT
    );

    CREATE TABLE IF NOT EXISTS performance_entries (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      platform TEXT NOT NULL,
      views INTEGER NOT NULL,
      likes INTEGER NOT NULL,
      saves INTEGER NOT NULL,
      retention_pct REAL NOT NULL,
      tier TEXT NOT NULL,
      next_step TEXT NOT NULL,
      published_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      ai_provider TEXT NOT NULL,
      export_dir TEXT NOT NULL,
      whisper_model TEXT NOT NULL,
      use_nvenc INTEGER NOT NULL,
      target_lufs REAL NOT NULL,
      sfx_gain_db REAL NOT NULL
    );
  `);

  // Non-destructive column migration for existing local databases
  try {
    sqlite.exec('ALTER TABLE media_assets ADD COLUMN filmstrip_webp_path TEXT;');
  } catch {
    // Column already exists
  }

  // Seed initial Brand Brain nodes if empty
  const brandCountRow = sqlite
    .prepare('SELECT COUNT(*) as c FROM brand_brain_nodes')
    .get() as { c: number };
  if (brandCountRow.c === 0) {
    const now = new Date().toISOString();
    const insertNode = sqlite.prepare(`
      INSERT INTO brand_brain_nodes (id, slug, title, prompt_hint, bullets_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const node of INITIAL_BRAND_NODES) {
      insertNode.run(
        node.id,
        node.slug,
        node.title,
        node.promptHint,
        JSON.stringify(node.bullets),
        now,
      );
    }
  }

  // Seed initial 8 My Looks if empty
  const looksCountRow = sqlite
    .prepare('SELECT COUNT(*) as c FROM editing_looks')
    .get() as { c: number };
  if (looksCountRow.c === 0) {
    const insertLook = sqlite.prepare(`
      INSERT INTO editing_looks (id, name, category, description, config_json)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const look of INITIAL_LOOKS) {
      insertLook.run(look.id, look.name, look.category, look.description, JSON.stringify(look));
    }
  }

  // Seed default settings row if absent
  const settingsRow = sqlite.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (!settingsRow) {
    sqlite
      .prepare(
        `INSERT INTO app_settings (id, ai_provider, export_dir, whisper_model, use_nvenc, target_lufs, sfx_gain_db)
         VALUES (1, 'agy', ?, 'large-v3-turbo', 1, -14.0, -16.0)`,
      )
      .run(process.env.MEGALO_EXPORT_DIR ?? DEFAULT_EXPORT_DIR);
  }

  return {
    listBrandBrainNodes(): BrandBrainNode[] {
      const rows = sqlite
        .prepare('SELECT * FROM brand_brain_nodes ORDER BY rowid ASC')
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        slug: String(r.slug),
        title: String(r.title),
        promptHint: String(r.prompt_hint),
        bullets: JSON.parse(String(r.bullets_json)) as string[],
        updatedAt: String(r.updated_at),
      }));
    },

    getBrandBrainCompletionPct(): number {
      const nodes = this.listBrandBrainNodes();
      const populated = nodes.filter((n) => n.bullets.some((b) => b.trim().length > 0)).length;
      return Math.round((populated / nodes.length) * 100);
    },

    updateBrandBrainNode(id: string, bullets: string[]): BrandBrainNode | null {
      const clean = bullets.map((b) => b.trim()).filter(Boolean);
      const now = new Date().toISOString();
      const res = sqlite
        .prepare('UPDATE brand_brain_nodes SET bullets_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(clean), now, id);
      if (res.changes === 0) {
        return null;
      }
      return this.listBrandBrainNodes().find((n) => n.id === id) ?? null;
    },

    listEditingLooks(): EditingLook[] {
      const rows = sqlite
        .prepare('SELECT config_json FROM editing_looks ORDER BY rowid ASC')
        .all() as Array<{ config_json: string }>;
      return rows.map((r) => JSON.parse(r.config_json) as EditingLook);
    },

    getEditingLook(id: string): EditingLook | null {
      const row = sqlite
        .prepare('SELECT config_json FROM editing_looks WHERE id = ?')
        .get(id) as { config_json: string } | undefined;
      return row ? (JSON.parse(row.config_json) as EditingLook) : null;
    },

    saveEditingLook(look: EditingLook): EditingLook {
      sqlite
        .prepare(
          `INSERT INTO editing_looks (id, name, category, description, config_json)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             category = excluded.category,
             description = excluded.description,
             config_json = excluded.config_json`,
        )
        .run(look.id, look.name, look.category, look.description, JSON.stringify(look));
      return look;
    },

    createMediaAsset(input: Omit<MediaAsset, 'createdAt'> & { createdAt?: string }): MediaAsset {
      const createdAt = input.createdAt ?? new Date().toISOString();
      const full: MediaAsset = { ...input, createdAt };
      sqlite
        .prepare(
          `INSERT INTO media_assets (
            id, title, original_filename, stored_path, proxy_path, thumbnail_webp_path, filmstrip_webp_path,
            category, duration_ms, width, height, fps, is_vfr, transcript_json, waveform_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            proxy_path = excluded.proxy_path,
            thumbnail_webp_path = excluded.thumbnail_webp_path,
            filmstrip_webp_path = excluded.filmstrip_webp_path,
            category = excluded.category,
            duration_ms = excluded.duration_ms,
            transcript_json = excluded.transcript_json,
            waveform_json = excluded.waveform_json`,
        )
        .run(
          full.id,
          full.title,
          full.originalFilename,
          full.storedPath,
          full.proxyPath,
          full.thumbnailWebpPath,
          full.filmstripWebpPath ?? null,
          full.category,
          full.durationMs,
          full.width,
          full.height,
          full.fps,
          full.isVfr ? 1 : 0,
          JSON.stringify(full.transcriptJson),
          JSON.stringify(full.waveformPeaks),
          full.createdAt,
        );
      return full;
    },

    getMediaAsset(id: string): MediaAsset | null {
      const row = sqlite
        .prepare('SELECT * FROM media_assets WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      return row ? mapMediaRow(row) : null;
    },

    listMediaAssets(category?: MediaCategory): MediaAsset[] {
      const rows = (
        category
          ? sqlite
              .prepare('SELECT * FROM media_assets WHERE category = ? ORDER BY created_at DESC')
              .all(category)
          : sqlite.prepare('SELECT * FROM media_assets ORDER BY created_at DESC').all()
      ) as Array<Record<string, unknown>>;
      return rows.map(mapMediaRow);
    },

    saveViralClip(input: Omit<ViralClip, 'createdAt'> & { createdAt?: string }): ViralClip {
      const createdAt = input.createdAt ?? new Date().toISOString();
      const clip: ViralClip = { ...input, createdAt };
      sqlite
        .prepare(
          `INSERT INTO viral_clips (
            id, asset_id, title, opening_hook, rationale, start_ms, end_ms,
            virality_score, hook_score, flow_score, value_score,
            aspect_ratio, look_id, edl_json, export_path, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            opening_hook = excluded.opening_hook,
            aspect_ratio = excluded.aspect_ratio,
            look_id = excluded.look_id,
            edl_json = excluded.edl_json,
            export_path = excluded.export_path,
            status = excluded.status`,
        )
        .run(
          clip.id,
          clip.assetId,
          clip.title,
          clip.openingHook,
          clip.rationale,
          clip.startMs,
          clip.endMs,
          clip.viralityScore,
          clip.hookScore,
          clip.flowScore,
          clip.valueScore,
          clip.aspectRatio,
          clip.lookId,
          JSON.stringify(clip.edl),
          clip.exportPath,
          clip.status,
          clip.createdAt,
        );
      return clip;
    },

    getViralClip(id: string): ViralClip | null {
      const row = sqlite
        .prepare('SELECT * FROM viral_clips WHERE id = ?')
        .get(id) as Record<string, unknown> | undefined;
      return row ? mapClipRow(row) : null;
    },

    listViralClips(assetId?: string): ViralClip[] {
      const rows = (
        assetId
          ? sqlite
              .prepare(
                'SELECT * FROM viral_clips WHERE asset_id = ? ORDER BY virality_score DESC, created_at DESC',
              )
              .all(assetId)
          : sqlite
              .prepare('SELECT * FROM viral_clips ORDER BY virality_score DESC, created_at DESC')
              .all()
      ) as Array<Record<string, unknown>>;
      return rows.map(mapClipRow);
    },

    saveHookVariant(input: Omit<HookVariant, 'createdAt'> & { createdAt?: string }): HookVariant {
      const createdAt = input.createdAt ?? new Date().toISOString();
      const variant: HookVariant = { ...input, createdAt };
      sqlite
        .prepare(
          `INSERT INTO hook_variants (
            id, clip_id, label, hook_angle, hook_text, sub_text, is_winner, export_path, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            hook_text = excluded.hook_text,
            sub_text = excluded.sub_text,
            is_winner = excluded.is_winner,
            export_path = excluded.export_path`,
        )
        .run(
          variant.id,
          variant.clipId,
          variant.label,
          variant.hookAngle,
          variant.hookText,
          variant.subText,
          variant.isWinner ? 1 : 0,
          variant.exportPath,
          variant.createdAt,
        );
      return variant;
    },

    listHookVariants(clipId?: string): HookVariant[] {
      const rows = (
        clipId
          ? sqlite
              .prepare('SELECT * FROM hook_variants WHERE clip_id = ? ORDER BY created_at ASC')
              .all(clipId)
          : sqlite.prepare('SELECT * FROM hook_variants ORDER BY created_at DESC').all()
      ) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        clipId: String(r.clip_id),
        label: String(r.label),
        hookAngle: r.hook_angle as HookVariant['hookAngle'],
        hookText: String(r.hook_text),
        subText: String(r.sub_text),
        isWinner: Number(r.is_winner) === 1,
        exportPath: r.export_path ? String(r.export_path) : null,
        createdAt: String(r.created_at),
      }));
    },

    markHookVariantWinner(clipId: string, variantId: string): void {
      sqlite.prepare('UPDATE hook_variants SET is_winner = 0 WHERE clip_id = ?').run(clipId);
      sqlite
        .prepare('UPDATE hook_variants SET is_winner = 1 WHERE clip_id = ? AND id = ?')
        .run(clipId, variantId);
    },

    saveScript(input: Omit<StudioScript, 'createdAt'> & { createdAt?: string }): StudioScript {
      const createdAt = input.createdAt ?? new Date().toISOString();
      const script: StudioScript = { ...input, createdAt };
      sqlite
        .prepare(
          `INSERT INTO scripts (id, title, format, hook, body, cta, estimated_duration_sec, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             format = excluded.format,
             hook = excluded.hook,
             body = excluded.body,
             cta = excluded.cta,
             estimated_duration_sec = excluded.estimated_duration_sec`,
        )
        .run(
          script.id,
          script.title,
          script.format,
          script.hook,
          script.body,
          script.cta,
          script.estimatedDurationSec,
          script.createdAt,
        );
      return script;
    },

    listScripts(format?: StudioScript['format']): StudioScript[] {
      const rows = (
        format
          ? sqlite
              .prepare('SELECT * FROM scripts WHERE format = ? ORDER BY created_at DESC')
              .all(format)
          : sqlite.prepare('SELECT * FROM scripts ORDER BY created_at DESC').all()
      ) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        format: r.format as StudioScript['format'],
        hook: String(r.hook),
        body: String(r.body),
        cta: String(r.cta),
        estimatedDurationSec: Number(r.estimated_duration_sec),
        createdAt: String(r.created_at),
      }));
    },

    saveCalendarItem(item: CalendarItem): CalendarItem {
      sqlite
        .prepare(
          `INSERT INTO calendar_items (id, date_iso, title, item_type, status, linked_id)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             date_iso = excluded.date_iso,
             title = excluded.title,
             item_type = excluded.item_type,
             status = excluded.status,
             linked_id = excluded.linked_id`,
        )
        .run(item.id, item.dateIso, item.title, item.itemType, item.status, item.linkedId);
      return item;
    },

    listCalendarItems(yearMonthPrefix?: string): CalendarItem[] {
      const rows = (
        yearMonthPrefix
          ? sqlite
              .prepare('SELECT * FROM calendar_items WHERE date_iso LIKE ? ORDER BY date_iso ASC')
              .all(`${yearMonthPrefix}%`)
          : sqlite.prepare('SELECT * FROM calendar_items ORDER BY date_iso ASC').all()
      ) as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        dateIso: String(r.date_iso),
        title: String(r.title),
        itemType: r.item_type as CalendarItem['itemType'],
        status: r.status as CalendarItem['status'],
        linkedId: r.linked_id ? String(r.linked_id) : null,
      }));
    },

    deleteCalendarItem(id: string): void {
      sqlite.prepare('DELETE FROM calendar_items WHERE id = ?').run(id);
    },

    savePerformanceEntry(entry: PerformanceEntry): PerformanceEntry {
      sqlite
        .prepare(
          `INSERT INTO performance_entries (
            id, title, platform, views, likes, saves, retention_pct, tier, next_step, published_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            views = excluded.views,
            likes = excluded.likes,
            saves = excluded.saves,
            retention_pct = excluded.retention_pct,
            tier = excluded.tier,
            next_step = excluded.next_step`,
        )
        .run(
          entry.id,
          entry.title,
          entry.platform,
          entry.views,
          entry.likes,
          entry.saves,
          entry.retentionPct,
          entry.tier,
          entry.nextStep,
          entry.publishedDate,
        );
      return entry;
    },

    listPerformanceEntries(): PerformanceEntry[] {
      const rows = sqlite
        .prepare('SELECT * FROM performance_entries ORDER BY views DESC')
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        platform: r.platform as PerformanceEntry['platform'],
        views: Number(r.views),
        likes: Number(r.likes),
        saves: Number(r.saves),
        retentionPct: Number(r.retention_pct),
        tier: r.tier as PerformanceEntry['tier'],
        nextStep: String(r.next_step),
        publishedDate: String(r.published_date),
      }));
    },

    getSettings(hasGeminiKey = false): AppSettings {
      const r = sqlite
        .prepare('SELECT * FROM app_settings WHERE id = 1')
        .get() as Record<string, unknown>;
      return {
        aiProvider: r.ai_provider as AppSettings['aiProvider'],
        hasGeminiKey,
        exportDir: String(r.export_dir),
        whisperModel: r.whisper_model as AppSettings['whisperModel'],
        useNvenc: Number(r.use_nvenc) === 1,
        targetLufs: Number(r.target_lufs),
        sfxGainDb: Number(r.sfx_gain_db),
      };
    },

    updateSettings(patch: Partial<Omit<AppSettings, 'hasGeminiKey'>>, hasGeminiKey = false): AppSettings {
      const current = this.getSettings(hasGeminiKey);
      const next: AppSettings = { ...current, ...patch, hasGeminiKey };
      sqlite
        .prepare(
          `UPDATE app_settings
           SET ai_provider = ?, export_dir = ?, whisper_model = ?, use_nvenc = ?, target_lufs = ?, sfx_gain_db = ?
           WHERE id = 1`,
        )
        .run(
          next.aiProvider,
          next.exportDir,
          next.whisperModel,
          next.useNvenc ? 1 : 0,
          next.targetLufs,
          next.sfxGainDb,
        );
      return next;
    },

    close(): void {
      sqlite.close();
    },
  };
}

function mapMediaRow(r: Record<string, unknown>): MediaAsset {
  return {
    id: String(r.id),
    title: String(r.title),
    originalFilename: String(r.original_filename),
    storedPath: String(r.stored_path),
    proxyPath: r.proxy_path ? String(r.proxy_path) : null,
    thumbnailWebpPath: r.thumbnail_webp_path ? String(r.thumbnail_webp_path) : null,
    filmstripWebpPath: r.filmstrip_webp_path ? String(r.filmstrip_webp_path) : null,
    category: r.category as MediaCategory,
    durationMs: Number(r.duration_ms),
    width: Number(r.width),
    height: Number(r.height),
    fps: Number(r.fps),
    isVfr: Number(r.is_vfr) === 1,
    transcriptJson: JSON.parse(String(r.transcript_json)) as WordTimestamp[],
    waveformPeaks: JSON.parse(String(r.waveform_json)) as number[],
    createdAt: String(r.created_at),
  };
}

function mapClipRow(r: Record<string, unknown>): ViralClip {
  return {
    id: String(r.id),
    assetId: String(r.asset_id),
    title: String(r.title),
    openingHook: String(r.opening_hook),
    rationale: String(r.rationale),
    startMs: Number(r.start_ms),
    endMs: Number(r.end_ms),
    viralityScore: Number(r.virality_score),
    hookScore: Number(r.hook_score),
    flowScore: Number(r.flow_score),
    valueScore: Number(r.value_score),
    aspectRatio: r.aspect_ratio as ViralClip['aspectRatio'],
    lookId: String(r.look_id),
    edl: JSON.parse(String(r.edl_json)) as EditDecisionList,
    exportPath: r.export_path ? String(r.export_path) : null,
    status: r.status as ViralClip['status'],
    createdAt: String(r.created_at),
  };
}

export type StudioDatabase = ReturnType<typeof createStudioDb>;

/* v8 ignore start -- process singleton accessor */
let singletonDb: StudioDatabase | null = null;
export function getStudioDb(): StudioDatabase {
  if (!singletonDb) {
    singletonDb = createStudioDb();
  }
  return singletonDb;
}
/* v8 ignore stop */
