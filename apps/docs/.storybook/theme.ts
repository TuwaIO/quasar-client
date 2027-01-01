/**
 * @file Theme helpers, 7 × 6 system badge pixel geometry, storage helpers, and reactive controller shared by the
 * Storybook manager (`.storybook/manager.jsx`, `.storybook/ThemeSwitcher.tsx`) and preview (`.storybook/preview.tsx`).
 *
 * Synced 1-to-1 with `@tuwaio/docs-ui@1.0.0-feat-payments-alpha.9.90813e3` (`packages/docs-ui/src/theme.ts` in
 * TuwaIO/docs), which Storybook cannot import directly because it is not a dependency here. Pure TypeScript without
 * React or Storybook imports so manager, preview, and Node unit tests can all import it safely.
 */

import type { ThemeStateLabels } from '../i18n/labels';

/**
 * Session Storage key of the theme preference chosen in the Storybook toolbar. Written only when the visitor switches
 * to an explicit light or dark theme and cleared on returning to `'system'` (Cookie Policy).
 */
export const THEME_STORAGE_KEY = 'tuwa-storybook-theme';

/** Channel event the manager emits with the resolved theme (`'dark' | 'light'`) and preference. */
export const SET_THEME_EVENT = 'tuwa/set-theme';

/** Channel event the preview emits on mount to request the active theme from the manager. */
export const REQUEST_THEME_EVENT = 'tuwa/request-theme';

/** Media query detecting dark OS preference. */
export const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

/** A resolved visual theme rendered on screen. */
export type ResolvedTheme = 'light' | 'dark';

/** A stored or active theme preference (`'system'` follows the operating system). */
export type ThemePreference = ResolvedTheme | 'system';

/** Default English state labels for the theme switch. */
export const DEFAULT_THEME_LABELS: Readonly<ThemeStateLabels> = {
  systemDark: 'Theme: follows system (dark)',
  systemLight: 'Theme: follows system (light)',
  dark: 'Theme: dark',
  light: 'Theme: light',
};

/**
 * 7 × 6 pixel bitmap of the desktop monitor badge rendered on the bottom-right corner of the theme knob while
 * following the system theme (`#` = lit pixel, `.` = empty; 22 lit pixels).
 */
export const SYSTEM_BADGE_ROWS = ['#######', '#.....#', '#.....#', '#######', '...#...', '..###..'] as const;

/** A single coordinate on the 7 × 6 system badge pixel grid. */
export type BadgePixel = readonly [x: number, y: number];

/**
 * The 22 lit pixels of the monitor badge, ordered by angle around the grid centre `(3, 2.5)` so each pixel travels
 * along a short, consistent stagger path when switching into system mode.
 */
export const SYSTEM_BADGE_PIXELS: readonly BadgePixel[] = SYSTEM_BADGE_ROWS.flatMap((row, y) =>
  [...row].flatMap((cell, x) => (cell === '#' ? ([[x, y]] as const) : [])),
).sort(([ax, ay], [bx, by]) => Math.atan2(ay - 2.5, ax - 3) - Math.atan2(by - 2.5, bx - 3));

/**
 * Computes the next theme preference when the two-state theme switch is toggled.
 *
 * Clicking toward the side that matches the current operating-system theme returns to `'system'` instead of adding a
 * third slider stop or a separate storage key; clicking toward the opposite side pins that explicit theme.
 */
export function nextThemeValue(resolvedTheme: string | undefined, systemTheme?: string | undefined): ThemePreference {
  const next: ResolvedTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
  return systemTheme && next === systemTheme ? 'system' : next;
}

/**
 * Builds the accessible `aria-label` and tooltip text describing the current theme switch state.
 */
export function themeSwitchLabel(
  resolvedTheme: string,
  system = false,
  labels: ThemeStateLabels = DEFAULT_THEME_LABELS,
): string {
  const isDark = resolvedTheme === 'dark';
  if (system) return isDark ? labels.systemDark : labels.systemLight;
  return isDark ? labels.dark : labels.light;
}

/** Normalizes any stored value to a valid {@link ThemePreference}, defaulting to `'system'`. */
export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === 'dark') return 'dark';
  if (value === 'light') return 'light';
  return 'system';
}

function defaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Reads the stored theme preference from Session Storage without writing anything. Empty, `'system'`, unknown, or
 * inaccessible storage resolves to `'system'`, while legacy `'light'`/`'dark'` values remain honored.
 */
export function readStoredThemePreference(storage?: Pick<Storage, 'getItem'> | null): ThemePreference {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return 'system';
  try {
    return normalizeThemePreference(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

/**
 * Persists a manual preference to Session Storage, or clears the key when returning to `'system'` so no unnecessary
 * storage entry remains once the visitor follows the OS theme again.
 */
export function writeStoredThemePreference(
  preference: ThemePreference,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
): void {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return;
  try {
    if (preference === 'system') {
      target.removeItem(THEME_STORAGE_KEY);
    } else {
      target.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Storage blocked (strict private mode): preference stays in memory for this session
  }
}

/** Reads the operating system's current color scheme from `matchMedia`. */
export function getSystemTheme(matchMediaFn?: Window['matchMedia']): ResolvedTheme {
  const mm = matchMediaFn ?? (typeof window !== 'undefined' ? window.matchMedia?.bind(window) : undefined);
  try {
    return mm?.(DARK_MEDIA_QUERY)?.matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Resolves a {@link ThemePreference} against the current OS theme. */
export function resolveTheme(preference: ThemePreference, systemTheme: ResolvedTheme): ResolvedTheme {
  return preference === 'system' ? systemTheme : preference;
}

/** Immutable snapshot of the Storybook manager theme state. */
export interface StorybookThemeSnapshot {
  preference: ThemePreference;
  systemTheme: ResolvedTheme;
  resolvedTheme: ResolvedTheme;
  isSystem: boolean;
}

/** Options for {@link createStorybookThemeController}. */
export interface StorybookThemeControllerOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  matchMedia?: Window['matchMedia'];
  onThemeChange?: (resolvedTheme: ResolvedTheme, preference: ThemePreference) => void;
}

/** Reactive manager theme store supporting `useSyncExternalStore`, toggles, and live OS theme tracking. */
export interface StorybookThemeController {
  getSnapshot: () => StorybookThemeSnapshot;
  subscribe: (listener: () => void) => () => void;
  toggle: () => StorybookThemeSnapshot;
  destroy: () => void;
}

function makeSnapshot(preference: ThemePreference, systemTheme: ResolvedTheme): StorybookThemeSnapshot {
  return {
    preference,
    systemTheme,
    resolvedTheme: resolveTheme(preference, systemTheme),
    isSystem: preference === 'system',
  };
}

/**
 * Creates a single source of truth for the Storybook manager theme so toolbar UI state, Storybook config, brand logo,
 * and preview iframe stay synchronized across clicks and live OS `prefers-color-scheme` changes.
 */
export function createStorybookThemeController(
  options: StorybookThemeControllerOptions = {},
): StorybookThemeController {
  const storage = options.storage;
  const matchMediaFn =
    options.matchMedia ?? (typeof window !== 'undefined' ? window.matchMedia?.bind(window) : undefined);

  let snapshot = makeSnapshot(readStoredThemePreference(storage), getSystemTheme(matchMediaFn));
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  let mediaQuery: MediaQueryList | null = null;
  const handleMediaChange = (event: { matches: boolean }) => {
    const nextSystemTheme: ResolvedTheme = event.matches ? 'dark' : 'light';
    if (nextSystemTheme === snapshot.systemTheme) return;

    const prevResolved = snapshot.resolvedTheme;
    snapshot = makeSnapshot(snapshot.preference, nextSystemTheme);
    notify();

    // Only update active manager/preview theme when following the OS; manual pins remain untouched
    if (snapshot.isSystem && snapshot.resolvedTheme !== prevResolved) {
      options.onThemeChange?.(snapshot.resolvedTheme, snapshot.preference);
    }
  };

  if (matchMediaFn) {
    try {
      mediaQuery = matchMediaFn(DARK_MEDIA_QUERY);
      mediaQuery?.addEventListener?.('change', handleMediaChange);
    } catch {
      mediaQuery = null;
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    toggle: () => {
      const currentSystem = getSystemTheme(matchMediaFn);
      const nextPreference = nextThemeValue(snapshot.resolvedTheme, currentSystem);
      writeStoredThemePreference(nextPreference, storage);
      snapshot = makeSnapshot(nextPreference, currentSystem);
      notify();
      options.onThemeChange?.(snapshot.resolvedTheme, snapshot.preference);
      return snapshot;
    },
    destroy: () => {
      mediaQuery?.removeEventListener?.('change', handleMediaChange);
      listeners.clear();
    },
  };
}

/** Animation phase for the 7 × 6 system monitor badge. */
export type BadgePhase = 'idle' | 'entering' | 'leaving';

/**
 * Computes the next monitor badge animation phase when `system` toggles.
 * Returns `null` when `system` did not change.
 */
export function nextBadgePhase(prevSystem: boolean, system: boolean, reducedMotion: boolean): BadgePhase | null {
  if (prevSystem === system) return null;
  if (system) return 'entering';
  return reducedMotion ? 'idle' : 'leaving';
}

/** Interactive state for the WCAG 1.4.13 hoverable, dismissible portal tooltip. */
export interface TooltipState {
  buttonHovered: boolean;
  tooltipHovered: boolean;
  focusVisible: boolean;
  dismissed: boolean;
}

/** Actions handled by {@link reduceTooltipState}. */
export type TooltipAction =
  | { type: 'buttonEnter' }
  | { type: 'buttonLeave' }
  | { type: 'tooltipEnter' }
  | { type: 'tooltipLeave' }
  | { type: 'focusVisible' }
  | { type: 'blur' }
  | { type: 'escape' };

/** Initial idle tooltip state. */
export const INITIAL_TOOLTIP_STATE: Readonly<TooltipState> = {
  buttonHovered: false,
  tooltipHovered: false,
  focusVisible: false,
  dismissed: false,
};

/**
 * Pure reducer enforcing WCAG 1.4.13 tooltip behavior: hoverable across button and tooltip, visible on keyboard
 * focus-visible, dismissible via Escape, and re-armed once pointer leaves both elements and focus blurs.
 */
export function reduceTooltipState(state: TooltipState, action: TooltipAction): TooltipState {
  switch (action.type) {
    case 'buttonEnter':
      return { ...state, buttonHovered: true };
    case 'buttonLeave': {
      const next = { ...state, buttonHovered: false };
      return !next.tooltipHovered && !next.focusVisible ? { ...next, dismissed: false } : next;
    }
    case 'tooltipEnter':
      return { ...state, tooltipHovered: true };
    case 'tooltipLeave': {
      const next = { ...state, tooltipHovered: false };
      return !next.buttonHovered && !next.focusVisible ? { ...next, dismissed: false } : next;
    }
    case 'focusVisible':
      return { ...state, focusVisible: true };
    case 'blur': {
      const next = { ...state, focusVisible: false };
      return !next.buttonHovered && !next.tooltipHovered ? { ...next, dismissed: false } : next;
    }
    case 'escape':
      return isTooltipVisible(state) ? { ...state, dismissed: true } : state;
  }
}

/** Whether the tooltip is currently shown. */
export function isTooltipVisible(state: TooltipState): boolean {
  return !state.dismissed && (state.buttonHovered || state.tooltipHovered || state.focusVisible);
}

/**
 * Clamps fixed-position coordinates for the portaled toolbar tooltip so Storybook's `overflow-y: hidden` top bar
 * never clips it and it remains fully inside the viewport on narrow and wide screens alike.
 */
export function computeTooltipPosition(
  buttonRect: Pick<DOMRect, 'left' | 'right' | 'bottom'>,
  tooltipWidth: number,
  viewportWidth: number,
  margin = 8,
  gap = 8,
): { top: number; left: number } {
  const top = buttonRect.bottom + gap;
  if (tooltipWidth <= 0 || viewportWidth <= margin * 2) {
    return { top, left: Math.max(margin, buttonRect.left) };
  }
  const maxLeft = Math.max(margin, viewportWidth - tooltipWidth - margin);
  const preferredLeft =
    buttonRect.left + tooltipWidth <= viewportWidth - margin ? buttonRect.left : buttonRect.right - tooltipWidth;
  const left = Math.max(margin, Math.min(preferredLeft, maxLeft));
  return { top, left };
}
