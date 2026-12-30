import type { Metadata } from 'next';
import React from 'react';
import '@/styles/studio.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import { SkipLink } from '@/components/SkipLink';
import { Sidebar } from '@/components/Sidebar';
import { ASSET_MANIFEST, getOptimizedPictureProps } from '@/lib/assets';

export const metadata: Metadata = {
  title: 'Megalo Maker — Local AI Creator Studio',
  description:
    'Local hardware-accelerated AI video studio combining Gling rough-cut script editing, OpusClip viral clipping, and A/B hook testing.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const skyProps = getOptimizedPictureProps('heroBackdrop', { priority: true });

  return (
    <html lang="en" data-theme="dreamy" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <div className="sky-backdrop" aria-hidden="true">
            <picture>
              <source srcSet={ASSET_MANIFEST.heroBackdrop.avif} type="image/avif" />
              <img
                src={ASSET_MANIFEST.heroBackdrop.webp}
                width={skyProps.width}
                height={skyProps.height}
                alt=""
                loading={skyProps.loading}
                decoding={skyProps.decoding}
                fetchPriority={skyProps.fetchPriority}
                className="sky-backdrop-img"
              />
            </picture>
            <div className="sky-atmospheric-veil" />
          </div>

          <SkipLink />
          <div className="app-shell">
            <Sidebar />
            <main id="main-content" className="studio-main" tabIndex={-1}>
              {children}
            </main>
          </div>
        </ThemeProvider>
      </body>
    </html>
  );
}
