import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import { expect } from 'vitest';

const memoryStorage = new Map<string, string>();
const storageShim: Storage = {
  get length() {
    return memoryStorage.size;
  },
  clear() {
    memoryStorage.clear();
  },
  getItem(key: string) {
    return memoryStorage.get(key) ?? null;
  },
  key(index: number) {
    return Array.from(memoryStorage.keys())[index] ?? null;
  },
  removeItem(key: string) {
    memoryStorage.delete(key);
  },
  setItem(key: string, value: string) {
    memoryStorage.set(key, String(value));
  },
};

Object.defineProperty(window, 'localStorage', {
  value: storageShim,
  writable: true,
});

HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
HTMLMediaElement.prototype.play = async () => undefined;
HTMLMediaElement.prototype.pause = () => undefined;

export async function expectNoA11yViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    },
    rules: {
      'color-contrast': { enabled: false }, // jsdom lacks real computed backdrop rendering; contrast tokens verified algebraically in contrast.ts
      'video-caption': { enabled: false }, // <track kind="captions" /> enforced by jsx-a11y/media-has-caption; jsdom hangs loading <video> metadata
    },
  });

  const formatted = results.violations.map(
    (v) => `[${v.id}] (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`,
  );
  expect(formatted).toEqual([]);
}
