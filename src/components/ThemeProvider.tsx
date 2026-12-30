'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import type { StudioTheme } from '@/types/studio';

interface ThemeContextValue {
  theme: StudioTheme;
  setTheme: (next: StudioTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dreamy',
  /* v8 ignore next 2 */
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<StudioTheme>('dreamy');

  useEffect(() => {
    const saved = window.localStorage.getItem('megalo-theme');
    const initial: StudioTheme = saved === 'dark' ? 'dark' : 'dreamy';
    setThemeState(initial);
    document.documentElement.setAttribute('data-theme', initial);
  }, []);

  const setTheme = (next: StudioTheme) => {
    setThemeState(next);
    window.localStorage.setItem('megalo-theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };

  const toggleTheme = () => {
    setTheme(theme === 'dreamy' ? 'dark' : 'dreamy');
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useStudioTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
