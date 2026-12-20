import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const THEMES = ['bsocial-dark', 'bsocial-light', 'midnight', 'ember'] as const;
export type ThemeName = (typeof THEMES)[number];

/** The two platform skins, and the choice to follow the device. */
export const PLATFORMS = ['auto', 'material', 'ios'] as const;
export type PlatformChoice = (typeof PLATFORMS)[number];
export type Platform = Exclude<PlatformChoice, 'auto'>;

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

interface ThemeValue {
  theme: ThemeName;
  density: Density;
  setDensity: (density: Density) => void;
  platform: PlatformChoice;
  /** What the skins are actually drawn as: `auto` resolved against the device. */
  resolvedPlatform: Platform;
  reducedMotion: boolean;
  setTheme: (theme: ThemeName) => void;
  setPlatform: (platform: PlatformChoice) => void;
  setReducedMotion: (value: boolean) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/**
 * Which platform the device behaves like.
 *
 * An iPad reports itself as a Mac, so the touch-point count is what tells it apart
 * from a desktop; everything else that is not iOS is drawn with the Android skin,
 * which is also the right default for a desktop browser.
 */
export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'material';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios';
  return 'material';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Appearance is the account's, not the device's: the server's values arrive with
  // the session and replace these defaults, and nothing is cached on the device.
  const [theme, setThemeState] = useState<ThemeName>('bsocial-dark');
  const [platform, setPlatformState] = useState<PlatformChoice>('auto');
  const [reducedMotion, setReducedMotionState] = useState<boolean>(false);
  const [density, setDensityState] = useState<Density>('comfortable');

  const resolvedPlatform: Platform = platform === 'auto' ? detectPlatform() : platform;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'bsocial-light' ? 'light' : 'dark';
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.platform = resolvedPlatform;
  }, [resolvedPlatform]);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const setTheme = useCallback((next: ThemeName) => setThemeState(next), []);
  const setPlatform = useCallback((next: PlatformChoice) => setPlatformState(next), []);
  const setReducedMotion = useCallback((next: boolean) => setReducedMotionState(next), []);
  const setDensity = useCallback((next: Density) => setDensityState(next), []);

  const value = useMemo<ThemeValue>(
    () => ({
      theme,
      density,
      platform,
      resolvedPlatform,
      reducedMotion,
      setTheme,
      setDensity,
      setPlatform,
      setReducedMotion,
    }),
    [theme, density, platform, resolvedPlatform, reducedMotion, setTheme, setDensity, setPlatform, setReducedMotion],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
