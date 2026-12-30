import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ASSET_MANIFEST, getOptimizedPictureProps } from '@/lib/assets';

describe('media asset efficiency standards', () => {
  const repoRoot = path.resolve(__dirname, '../..');

  it('keeps raw source artwork in brand-assets/ and optimized AVIF/WebP/SVG in site/assets/', () => {
    const brandDir = path.join(repoRoot, 'brand-assets');
    const siteAssetsDir = path.join(repoRoot, 'site', 'assets');
    const publicAssetsDir = path.join(repoRoot, 'public', 'assets');

    expect(fs.existsSync(brandDir)).toBe(true);
    expect(fs.existsSync(siteAssetsDir)).toBe(true);
    expect(fs.existsSync(publicAssetsDir)).toBe(true);

    for (const entry of Object.values(ASSET_MANIFEST)) {
      if (entry.kind === 'raster') {
        expect(fs.existsSync(path.join(siteAssetsDir, path.basename(entry.avif)))).toBe(true);
        expect(fs.existsSync(path.join(siteAssetsDir, path.basename(entry.webp)))).toBe(true);
      } else {
        expect(fs.existsSync(path.join(siteAssetsDir, path.basename(entry.svg)))).toBe(true);
      }
      expect(entry.width).toBeGreaterThan(0);
      expect(entry.height).toBeGreaterThan(0);
    }
  });

  it('returns explicit dimensions, LCP fetchpriority="high", or lazy loading props', () => {
    const lcpProps = getOptimizedPictureProps('heroBackdrop', { priority: true });
    expect(lcpProps.width).toBe(1600);
    expect(lcpProps.height).toBe(900);
    expect(lcpProps.fetchPriority).toBe('high');
    expect(lcpProps.loading).toBe('eager');

    const lazyProps = getOptimizedPictureProps('reelPlaceholder', { priority: false });
    expect(lazyProps.width).toBe(540);
    expect(lazyProps.height).toBe(960);
    expect(lazyProps.fetchPriority).toBeUndefined();
    expect(lazyProps.loading).toBe('lazy');
    expect(lazyProps.decoding).toBe('async');
  });
});
