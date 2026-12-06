import type { ThemeId } from '../types/database';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  swatches: [string, string, string];
  isDark: boolean;
}

export const THEME_STORAGE_KEY = 'empaque_oee_theme';

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'industrial-claro',
    name: 'Industrial Claro',
    description: 'Fondo gris muy suave, tarjetas blancas limpias y acentos azul acero.',
    swatches: ['#F8FAFC', '#FFFFFF', '#2563EB'],
    isDark: false,
  },
  {
    id: 'modo-oscuro',
    name: 'Modo Oscuro Planta (Dark)',
    description: 'Fondo pizarra oscuro, tarjetas en relieve y texto claro ideal para turnos nocturnos.',
    swatches: ['#0F172A', '#1E293B', '#38BDF8'],
    isDark: true,
  },
  {
    id: 'azul-corporativo',
    name: 'Azul Corporativo',
    description: 'Barra lateral azul marino profundo y tarjetas limpias con acentos cian y azul.',
    swatches: ['#0F294A', '#FFFFFF', '#0284C7'],
    isDark: false,
  },
  {
    id: 'verde-esmeralda',
    name: 'Verde Esmeralda Ingeniería',
    description: 'Tonos neutros cálidos de ingeniería con acentos verde esmeralda de alta precisión.',
    swatches: ['#F5F5F4', '#064E3B', '#059669'],
    isDark: false,
  },
  {
    id: 'grafito-ambar',
    name: 'Grafito y Ámbar',
    description: 'Estilo maquinaria industrial en gris carbón oscuro y acentos ámbar/naranja.',
    swatches: ['#18181B', '#27272A', '#D97706'],
    isDark: true,
  },
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return (
    val === 'industrial-claro' ||
    val === 'modo-oscuro' ||
    val === 'azul-corporativo' ||
    val === 'verde-esmeralda' ||
    val === 'grafito-ambar'
  );
}

export function readStoredTheme(userId?: string | number | null): ThemeId {
  try {
    const userKey = userId !== undefined && userId !== null ? `${THEME_STORAGE_KEY}_${userId}` : null;
    const raw =
      (userKey ? window.localStorage.getItem(userKey) : null) ||
      window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'industrial-claro';
}

export function applyAndPersistTheme(
  themeId: ThemeId,
  userId?: string | number | null
) {
  document.documentElement.setAttribute('data-theme', themeId);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    if (userId !== undefined && userId !== null) {
      window.localStorage.setItem(`${THEME_STORAGE_KEY}_${userId}`, themeId);
    }
  } catch {
    // ignore storage errors
  }
}
