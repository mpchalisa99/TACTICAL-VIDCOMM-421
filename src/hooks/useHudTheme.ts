import { useCallback, useEffect, useState } from 'react';

export type HudThemeId = 'airforce-blue' | 'army-green' | 'black-tactical';

export const STORAGE_HUD_THEME_KEY = 'vidcomm421.hudTheme';

export interface HudThemeOption {
  id: HudThemeId;
  label: string;
  swatchClass: string;
  activeGlowClass: string;
  metaThemeColor: string;
}

export const HUD_THEME_OPTIONS: HudThemeOption[] = [
  {
    id: 'airforce-blue',
    label: 'Airforce Blue',
    swatchClass: 'bg-[#00B4D8]',
    activeGlowClass: 'shadow-[0_0_7px_rgba(56,189,248,0.95)]',
    metaThemeColor: '#060E1A',
  },
  {
    id: 'army-green',
    label: 'Army Green',
    swatchClass: 'bg-[#84CC16]',
    activeGlowClass: 'shadow-[0_0_7px_rgba(132,204,22,0.95)]',
    metaThemeColor: '#090E08',
  },
  {
    id: 'black-tactical',
    label: 'Black Tactical',
    swatchClass: 'bg-gradient-to-br from-[#27272A] via-[#09090B] to-[#F59E0B]',
    activeGlowClass: 'shadow-[0_0_7px_rgba(245,158,11,0.9)]',
    metaThemeColor: '#050505',
  },
];

function isValidHudTheme(value: string | null): value is HudThemeId {
  return (
    value === 'airforce-blue' ||
    value === 'army-green' ||
    value === 'black-tactical'
  );
}

export function readStoredHudTheme(): HudThemeId {
  if (typeof window === 'undefined') return 'airforce-blue';
  try {
    const saved = localStorage.getItem(STORAGE_HUD_THEME_KEY);
    if (isValidHudTheme(saved)) return saved;
  } catch {
    // ignore storage read errors
  }
  return 'airforce-blue';
}

export function applyHudThemeToDocument(themeId: HudThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', themeId);
  const opt = HUD_THEME_OPTIONS.find((t) => t.id === themeId);
  if (opt) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', opt.metaThemeColor);
    }
  }
}

// Synchronously apply stored theme as soon as module loads to prevent initial paint flash
if (typeof document !== 'undefined') {
  applyHudThemeToDocument(readStoredHudTheme());
}

export function useHudTheme() {
  const [theme, setThemeState] = useState<HudThemeId>(readStoredHudTheme);

  useEffect(() => {
    applyHudThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback((nextTheme: HudThemeId) => {
    applyHudThemeToDocument(nextTheme);
    setThemeState(nextTheme);
    try {
      localStorage.setItem(STORAGE_HUD_THEME_KEY, nextTheme);
    } catch {
      // ignore storage write errors
    }
  }, []);

  return {
    theme,
    setTheme,
  };
}
