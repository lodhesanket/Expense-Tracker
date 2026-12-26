// src/theme/themeService.ts

export type AppThemeId =
  | 'purple'
  | 'wine'
  | 'ocean'
  | 'teal'
  | 'emerald'
  | 'amber'
  | 'coral'
  | 'indigo'
  | 'plum'
  | 'slate';

export type AppAppearance = 'light' | 'dark';

export interface AppThemeOption {
  id: AppThemeId;
  label: string;
  primary: string;
  dark: string;
  light: string;
}

export const APP_THEMES: AppThemeOption[] = [
  {
    id: 'purple',
    label: 'Royal Purple',
    primary: '#7138C5',
    dark: '#54249C',
    light: '#F1EAFE',
  },
  {
    id: 'wine',
    label: 'Rose Wine',
    primary: '#8C2F4B',
    dark: '#6B1F37',
    light: '#FBECEF',
  },
  {
    id: 'ocean',
    label: 'Ocean Blue',
    primary: '#2563EB',
    dark: '#1D4ED8',
    light: '#EFF6FF',
  },
  {
    id: 'teal',
    label: 'Teal Mint',
    primary: '#0D9488',
    dark: '#0F766E',
    light: '#CCFBF1',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    primary: '#059669',
    dark: '#047857',
    light: '#ECFDF5',
  },
  {
    id: 'amber',
    label: 'Sunset Amber',
    primary: '#D97706',
    dark: '#B45309',
    light: '#FEF3C7',
  },
  {
    id: 'coral',
    label: 'Coral Rose',
    primary: '#E11D48',
    dark: '#BE123C',
    light: '#FFE4E6',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    primary: '#4F46E5',
    dark: '#4338CA',
    light: '#EEF2FF',
  },
  {
    id: 'plum',
    label: 'Plum Berry',
    primary: '#A21CAF',
    dark: '#86198F',
    light: '#FAE8FF',
  },
  {
    id: 'slate',
    label: 'Slate Dark',
    primary: '#334155',
    dark: '#1E293B',
    light: '#F1F5F9',
  },
];

const THEME_STORAGE_KEY = 'expense_tracker_theme_v1';
const APPEARANCE_STORAGE_KEY = 'expense_tracker_appearance_v1';
const VALID_THEMES = new Set<AppThemeId>(APP_THEMES.map((t) => t.id));

// Convert a 6-digit hex color to an rgba string for dark-mode accent surfaces
function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(113, 56, 197, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getSavedTheme(): AppThemeId {
  try {
    const saved = globalThis.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && VALID_THEMES.has(saved as AppThemeId)) {
      return saved as AppThemeId;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'purple';
}

export function getSavedAppearance(): AppAppearance {
  try {
    const saved = globalThis.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}

export function applyTheme(
  themeId: AppThemeId,
  appearance: AppAppearance = getSavedAppearance()
): void {
  const chosen = APP_THEMES.find((t) => t.id === themeId) ?? APP_THEMES[0];
  const root = document.documentElement;
  root.dataset.theme = chosen.id;
  root.dataset.appearance = appearance;
  root.style.setProperty('--purple', chosen.primary);
  root.style.setProperty('--purple-dark', chosen.dark);
  root.style.setProperty(
    '--purple-light',
    appearance === 'dark' ? hexToRgba(chosen.primary, 0.22) : chosen.light
  );
}

export function setAppTheme(themeId: AppThemeId): void {
  applyTheme(themeId, getSavedAppearance());
  try {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage write errors
  }
}

export function setAppAppearance(appearance: AppAppearance): void {
  try {
    globalThis.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  } catch {
    // Ignore storage write errors
  }
  applyTheme(getSavedTheme(), appearance);
}

export function initTheme(): void {
  applyTheme(getSavedTheme(), getSavedAppearance());
}
