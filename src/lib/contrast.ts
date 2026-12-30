export interface ContrastAuditPair {
  theme: 'dreamy' | 'dark';
  label: string;
  foregroundHex: string;
  backgroundHex: string;
  minRatio: number;
}

function srgbChannelToLinear(channel8Bit: number): number {
  const c = channel8Bit / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function computeRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '').slice(0, 6);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const l1 = computeRelativeLuminance(hexA);
  const l2 = computeRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export const THEME_CONTRAST_PAIRS: ContrastAuditPair[] = [
  // Dreamy Cloud Liquid Glass (WCAG 2.2 AA verified against composite sapphire glass #1E3A6E)
  {
    theme: 'dreamy',
    label: 'Primary white text on translucent liquid glass panel',
    foregroundHex: '#FFFFFF',
    backgroundHex: '#1E3A6E',
    minRatio: 4.5,
  },
  {
    theme: 'dreamy',
    label: 'Secondary luminous text on translucent liquid glass panel',
    foregroundHex: '#E2E8F0',
    backgroundHex: '#1E3A6E',
    minRatio: 4.5,
  },
  {
    theme: 'dreamy',
    label: 'Muted metadata text on translucent liquid glass panel',
    foregroundHex: '#CBD5E1',
    backgroundHex: '#1E3A6E',
    minRatio: 4.5,
  },
  {
    theme: 'dreamy',
    label: 'Deep cobalt ink on frosted white primary CTA pill',
    foregroundHex: '#1E3A8A',
    backgroundHex: '#FFFFFF',
    minRatio: 4.5,
  },
  {
    theme: 'dreamy',
    label: 'Luminous focus ring & glass rim contrast (>= 3:1)',
    foregroundHex: '#FEF08A',
    backgroundHex: '#1E3A6E',
    minRatio: 3.0,
  },
  // Pro Dark Twilight Liquid Glass (WCAG 2.2 AA verified against obsidian surface #111827)
  {
    theme: 'dark',
    label: 'Primary text on dark liquid glass card',
    foregroundHex: '#F8FAFC',
    backgroundHex: '#111827',
    minRatio: 4.5,
  },
  {
    theme: 'dark',
    label: 'Secondary text on dark liquid glass card',
    foregroundHex: '#CBD5E1',
    backgroundHex: '#111827',
    minRatio: 4.5,
  },
  {
    theme: 'dark',
    label: 'Muted metadata text on dark liquid glass card',
    foregroundHex: '#94A3B8',
    backgroundHex: '#111827',
    minRatio: 4.5,
  },
  {
    theme: 'dark',
    label: 'White CTA label on indigo primary button',
    foregroundHex: '#FFFFFF',
    backgroundHex: '#4F46E5',
    minRatio: 4.5,
  },
  {
    theme: 'dark',
    label: 'Interactive control border & focus ring on dark card (>= 3:1)',
    foregroundHex: '#60A5FA',
    backgroundHex: '#111827',
    minRatio: 3.0,
  },
];
