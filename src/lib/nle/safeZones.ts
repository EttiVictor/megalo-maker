import type { SocialPlatform } from '@/types/studio';

export interface SafeZoneSpec {
  platform: SocialPlatform;
  label: string;
  topHeaderPct: number;
  bottomCaptionPct: number;
  rightSidebarPct: number;
  leftMarginPct: number;
}

const SAFE_ZONES: Record<SocialPlatform, SafeZoneSpec> = {
  tiktok: {
    platform: 'tiktok',
    label: 'TikTok UI Safe Zone',
    topHeaderPct: 11,
    bottomCaptionPct: 24,
    rightSidebarPct: 16,
    leftMarginPct: 5,
  },
  reels: {
    platform: 'reels',
    label: 'Instagram Reels Safe Zone',
    topHeaderPct: 10,
    bottomCaptionPct: 22,
    rightSidebarPct: 15,
    leftMarginPct: 5,
  },
  shorts: {
    platform: 'shorts',
    label: 'YouTube Shorts Safe Zone',
    topHeaderPct: 9,
    bottomCaptionPct: 23,
    rightSidebarPct: 15,
    leftMarginPct: 5,
  },
};

export function getSafeZoneGeometry(platform: SocialPlatform): SafeZoneSpec {
  return SAFE_ZONES[platform];
}
