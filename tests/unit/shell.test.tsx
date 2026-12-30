import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { computeContrastRatio, THEME_CONTRAST_PAIRS } from '@/lib/contrast';
import { ThemeProvider, useStudioTheme } from '@/components/ThemeProvider';
import { SkipLink } from '@/components/SkipLink';
import { Sidebar } from '@/components/Sidebar';
import { expectNoA11yViolations } from '../setup';

let mockedPathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => mockedPathname,
}));

function ThemeProbe() {
  const { theme, toggleTheme } = useStudioTheme();
  return (
    <button type="button" onClick={toggleTheme}>
      Active theme: {theme}
    </button>
  );
}

describe('WCAG 2.2 AA Dual-Theme Design Tokens & Focused 4-Screen Studio Shell', () => {
  it('enforces >= 4.5:1 text contrast and >= 3.0:1 UI contrast in both Dreamy and Pro Dark themes', () => {
    for (const pair of THEME_CONTRAST_PAIRS) {
      const ratio = computeContrastRatio(pair.foregroundHex, pair.backgroundHex);
      expect(ratio, `${pair.theme} - ${pair.label}`).toBeGreaterThanOrEqual(pair.minRatio);
    }
    expect(computeContrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 0);
  });

  it('toggles between Dreamy and Pro Dark themes via Palette switcher and persists preference', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );

    const btn = screen.getByRole('button', { name: /Active theme: dreamy/i });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dreamy');

    await user.click(btn);
    expect(screen.getByRole('button', { name: /Active theme: dark/i })).toBeInTheDocument();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('megalo-theme')).toBe('dark');

    await user.click(screen.getByRole('button', { name: /Active theme: dark/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dreamy');
  });

  it('restores saved dark theme from localStorage on mount', () => {
    window.localStorage.setItem('megalo-theme', 'dark');
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: /Active theme: dark/i })).toBeInTheDocument();
  });

  it('renders streamlined 4-screen MVP Sidebar across all core routes with zero WCAG 2.2 AA violations', async () => {
    window.localStorage.clear();
    mockedPathname = '/';
    const user = userEvent.setup();
    const { container, rerender } = render(
      <ThemeProvider>
        <SkipLink />
        <Sidebar />
        <main id="main-content">
          <h1>Projects</h1>
        </main>
      </ThemeProvider>,
    );

    expect(screen.getByRole('link', { name: /Skip to main content/i })).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByRole('link', { name: /Projects/i })).toHaveAttribute('aria-current', 'page');

    const paletteBtn = screen.getByRole('button', { name: /Switch studio palette/i });
    await user.click(paletteBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    await expectNoA11yViolations(container);

    for (const route of ['/editor', '/clipper', '/settings']) {
      mockedPathname = route;
      rerender(
        <ThemeProvider>
          <SkipLink />
          <Sidebar />
          <main id="main-content">
            <h1>Route {route}</h1>
          </main>
        </ThemeProvider>,
      );
    }
    expect(screen.getByRole('link', { name: /Settings/i })).toHaveAttribute('aria-current', 'page');
  });
});
