import React, { createContext, useContext, useMemo } from 'react';
import { darkTheme, lightTheme, ThemeTokens } from './tokens';

interface ThemeContextValue {
  theme: ThemeTokens;
  isDark: boolean;
  reducedMotion: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: lightTheme,
  isDark: false,
  reducedMotion: false,
});

export function ThemeProvider({
  mode = 'light',
  reducedMotion = false,
  children,
}: {
  mode?: 'light' | 'dark';
  reducedMotion?: boolean;
  children: React.ReactNode;
}) {
  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: mode === 'dark' ? darkTheme : lightTheme,
      isDark: mode === 'dark',
      reducedMotion,
    }),
    [mode, reducedMotion],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
