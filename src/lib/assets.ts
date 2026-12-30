export type AssetEntry =
  | {
      kind: 'raster';
      avif: string;
      webp: string;
      width: number;
      height: number;
      alt: string;
    }
  | {
      kind: 'vector';
      svg: string;
      width: number;
      height: number;
      alt: string;
    };

export const ASSET_MANIFEST = {
  logo: {
    kind: 'vector',
    svg: '/assets/megalo-logo.svg',
    width: 64,
    height: 64,
    alt: 'Megalo Maker crest',
  },
  heroBackdrop: {
    kind: 'raster',
    avif: '/assets/hero-backdrop.avif',
    webp: '/assets/hero-backdrop.webp',
    width: 1600,
    height: 900,
    alt: 'Soft pastel studio sky backdrop',
  },
  reelPlaceholder: {
    kind: 'raster',
    avif: '/assets/reel-placeholder.avif',
    webp: '/assets/reel-placeholder.webp',
    width: 540,
    height: 960,
    alt: 'Vertical video preview frame',
  },
} as const satisfies Record<string, AssetEntry>;

export type AssetKey = keyof typeof ASSET_MANIFEST;

export interface OptimizedImageProps {
  width: number;
  height: number;
  alt: string;
  loading: 'eager' | 'lazy';
  decoding: 'sync' | 'async';
  fetchPriority?: 'high';
}

export function getOptimizedPictureProps(
  key: AssetKey,
  options: { priority?: boolean } = {},
): OptimizedImageProps {
  const asset = ASSET_MANIFEST[key];
  if (options.priority) {
    return {
      width: asset.width,
      height: asset.height,
      alt: asset.alt,
      loading: 'eager',
      decoding: 'sync',
      fetchPriority: 'high',
    };
  }
  return {
    width: asset.width,
    height: asset.height,
    alt: asset.alt,
    loading: 'lazy',
    decoding: 'async',
  };
}
